const errors = require('@tryghost/errors');
const models = require('../../models');
const {isEditorOrAbove} = require('./utils/staff-scope');
const {getIntegrationId} = require('./utils/integration-context');

// 領収書のまとめ読み（ジョブ）の口。計画: receipts-common-plan 10.14（段階 2）。
// - ブラウザ（staff、Editor 以上）: 自分が作ったジョブの一覧・作成・状態・取り消し。
//   領収書はテナントの staff 全員が見られる（計画 10.5）ので、会計の領収書を読むのは意図どおり。
//   ただし**他の人のジョブ**は見せない（読む経路を増やさない）。
// - worker（custom integration の鍵）: claim / progress / complete / fail。
//   claim は queued か、lease が切れた running を取り直す。progress などは
//   claim_worker_id が一致するときだけ通す（fencing。取り直した古い worker は 409）。
// 表: social_ai_receipt_jobs（receipt_ids は 20 枚まで）。

const TABLE = 'social_ai_receipt_jobs';
const MAX_IDS = 20;
const CLAIM_TTL_SECONDS = 300;
const ACTIVE_STATUSES = ['queued', 'running'];
const ERROR_KINDS = new Set(['vision', 'timeout', 'fetch', 'unknown']);

const message = {
    userRequired: 'No login user authentication.',
    editorRequired: 'You are not allowed to use receipts (Editor or above).',
    workerRequired: 'Only the receipt worker can do this.',
    notFound: 'Receipt job not found.',
    invalidIds: `receipt_ids must be 1 to ${MAX_IDS} receipt ids.`,
    missingReceipts: 'Some receipts do not exist.',
    overlapping: 'Some receipts are already being read.',
    heldByOther: 'This job is held by another worker.',
    notRunning: 'This job is not running.',
    progressInvalid: 'Progress must be cumulative non-negative numbers up to total.',
    notCancellable: 'Only a queued job can be cancelled.',
    workerIdInvalid: 'worker_id is required.',
    errorInvalid: 'error must be vision, timeout, fetch or unknown.'
};

const knex = () => models.Base.knex;
const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const plusSecondsSql = (seconds) => new Date(Date.now() + seconds * 1000).toISOString().slice(0, 19).replace('T', ' ');
const isId = value => /^[0-9a-f]{24}$/i.test(String(value || ''));

const getPayload = (frame) => {
    const wrapped = frame.data?.socialaireceiptjobs?.[0];
    return wrapped && typeof wrapped === 'object' ? wrapped : (frame.data || {});
};
const currentUserId = frame => frame.options?.context?.user || null;
const getJobId = frame => frame.options?.id || frame.data?.id || null;

const requireEditor = async (frame) => {
    const userId = currentUserId(frame);
    if (!userId) {
        throw new errors.NoPermissionError({message: message.userRequired});
    }
    if (!(await isEditorOrAbove(userId))) {
        throw new errors.NoPermissionError({message: message.editorRequired});
    }
    return userId;
};

// worker 専用: custom integration の鍵（integration id が入る）だけ。
// Staff Access Token は integration.id が null なので通さない（CLAUDE.md の auth の決まり）。
const requireWorker = (frame) => {
    if (!getIntegrationId(frame)) {
        throw new errors.NoPermissionError({message: message.workerRequired});
    }
};

const workerIdOf = (payload) => {
    const workerId = String(payload.worker_id || '').trim();
    if (!workerId || workerId.length > 100) {
        throw new errors.ValidationError({message: message.workerIdInvalid});
    }
    return workerId;
};

const loadRowOrThrow = async (id) => {
    if (!isId(id)) {
        throw new errors.NotFoundError({message: message.notFound});
    }
    const row = await knex()(TABLE).where({id}).first();
    if (!row) {
        throw new errors.NotFoundError({message: message.notFound});
    }
    return row;
};

const parseJson = (value, fallback) => {
    if (!value) {
        return fallback;
    }
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
};

const receiptIdsOf = row => {
    const ids = parseJson(row.receipt_ids, []);
    return Array.isArray(ids) ? ids.map(String) : [];
};

const resultOf = row => {
    const result = parseJson(row.result, []);
    return Array.isArray(result) ? result : [];
};

const skippedOf = (result) => result.filter(item => item && item.skipped).length;

const serializeJob = (row) => ({
    id: row.id,
    job_id: row.id,
    user_id: row.user_id || null,
    status: row.status,
    receipt_ids: receiptIdsOf(row),
    total: Number(row.total) || 0,
    done: Number(row.done) || 0,
    needs_review: Number(row.needs_review) || 0,
    failed: Number(row.failed) || 0,
    error: row.error || null,
    result: resultOf(row),
    claim_worker_id: row.claim_worker_id || null,
    claim_expires_at: row.claim_expires_at || null,
    started_at: row.started_at || null,
    finished_at: row.finished_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at
});

const assertOwnJob = (frame, row) => {
    if (row.user_id !== currentUserId(frame)) {
        // 他の人のジョブは「無い」と同じ返し（存在を漏らさない）
        throw new errors.NotFoundError({message: message.notFound});
    }
};

const countOf = (value, rowValue, field) => {
    if (value === undefined || value === null || value === '') {
        return Number(rowValue) || 0;
    }
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 0) {
        throw new errors.ValidationError({message: `${field} must be a non-negative integer.`});
    }
    return parsed;
};

// claim で拾える行: queued、または running で lease が切れたもの。
const claimable = function claimable() {
    const now = nowSql();
    this.where('status', 'queued').orWhere(function staleRunning() {
        this.where('status', 'running').andWhere('claim_expires_at', '<', now);
    });
};

/** @type {import('@tryghost/api-framework').Controller} */
const controller = {
    docName: 'socialaireceiptjobs',

    browse: {
        headers: {cacheInvalidate: false},
        options: ['status', 'limit', 'order'],
        permissions: false,
        async query(frame) {
            const userId = await requireEditor(frame);
            const query = knex()(TABLE).where({user_id: userId});
            const status = String(frame.options?.status || '').trim();
            if (status && status !== 'all') {
                const values = status.split(',').map(value => value.trim()).filter(Boolean).slice(0, 10);
                if (values.length > 0) {
                    query.whereIn('status', values);
                }
            }
            const parsedLimit = Number.parseInt(frame.options?.limit, 10);
            const limit = Number.isNaN(parsedLimit) || parsedLimit <= 0 ? 20 : Math.min(parsedLimit, 50);
            const order = String(frame.options?.order || '').trim().toLowerCase();
            const ascending = order === 'created_at asc';
            const rows = await query
                .orderBy('created_at', ascending ? 'asc' : 'desc')
                .limit(limit);
            return {
                data: rows.map(serializeJob),
                meta: {count: rows.length}
            };
        }
    },

    read: {
        headers: {cacheInvalidate: false},
        options: ['id'],
        permissions: false,
        async query(frame) {
            await requireEditor(frame);
            const row = await loadRowOrThrow(getJobId(frame));
            assertOwnJob(frame, row);
            return serializeJob(row);
        }
    },

    add: {
        statusCode: 201,
        headers: {cacheInvalidate: false},
        options: [],
        permissions: false,
        async query(frame) {
            const userId = await requireEditor(frame);
            const payload = getPayload(frame);
            const rawIds = payload.receipt_ids;
            if (!Array.isArray(rawIds)) {
                throw new errors.ValidationError({message: message.invalidIds});
            }
            // 重複は畳む（同じ id を 2 回送っても 1 枚として数える）
            const ids = [...new Set(rawIds.map(value => String(value || '').trim()))];
            if (ids.length === 0 || ids.length > MAX_IDS || !ids.every(isId)) {
                throw new errors.ValidationError({message: message.invalidIds});
            }
            // 同じ領収書を同時に 2 本のジョブにしない。領収書の行をロックして直列化する
            // （同時の POST でも、重なりを見てから作るまでが 1 つのトランザクション）。
            const outcome = await knex().transaction(async (trx) => {
                // 形だけでなく、実在する領収書かも確かめる（任意の id をジョブに詰めない）
                const found = await trx('social_receipts').select('id').whereIn('id', ids).forUpdate();
                if (found.length !== ids.length) {
                    throw new errors.ValidationError({message: message.missingReceipts});
                }

                // 領収書はテナントの staff 全員が見られる（計画 10.5）ので、重なりは**全ユーザー**で見る。
                // 同じ集合の queued/running があれば、自分ならそれを返し、他人なら 409（id は伏せる）。
                const wanted = [...ids].sort().join(',');
                const active = await trx(TABLE).whereIn('status', ACTIVE_STATUSES).orderBy('created_at', 'desc');
                const same = active.find(job => receiptIdsOf(job).slice().sort().join(',') === wanted);
                if (same) {
                    if (same.user_id === userId) {
                        return {row: same, created: false};
                    }
                    throw new errors.ConflictError({message: message.overlapping, context: {job_ids: []}});
                }
                // 一部だけ重なるなら、どちらの結果か分からなくなるので作らない。
                // 他人のジョブの id は返さない（存在を漏らさない）。
                const mine = active.filter(job => job.user_id === userId && receiptIdsOf(job).some(id => ids.includes(id)));
                const others = active.filter(job => job.user_id !== userId && receiptIdsOf(job).some(id => ids.includes(id)));
                if (mine.length > 0) {
                    throw new errors.ConflictError({
                        message: message.overlapping,
                        context: {job_ids: mine.map(job => job.id)}
                    });
                }
                if (others.length > 0) {
                    throw new errors.ConflictError({message: message.overlapping, context: {job_ids: []}});
                }

                // id・日時は Ghost の base が作る（同じトランザクションの中で Model.add）
                const createdAt = nowSql();
                const added = await models.SocialAiReceiptJob.add({
                    status: 'queued',
                    receipt_ids: JSON.stringify(ids),
                    total: ids.length,
                    done: 0,
                    needs_review: 0,
                    failed: 0,
                    error: null,
                    result: null,
                    user_id: userId,
                    // 日時はこの表のほかの書き込み（claim・progress などの nowSql＝UTC）とそろえる（本番は TZ=Asia/Tokyo）。id は base が作る
                    created_at: createdAt,
                    updated_at: createdAt,
                    updated_by: userId
                }, {context: {user: userId}, transacting: trx});
                const id = added.id;
                return {row: await trx(TABLE).where({id}).first(), created: true};
            });
            return {...serializeJob(outcome.row), created: outcome.created};
        }
    },

    claim: {
        permissions: false,
        async query(frame) {
            requireWorker(frame);
            const payload = getPayload(frame);
            const workerId = workerIdOf(payload);
            const now = nowSql();
            const claimExpiresAt = plusSecondsSql(CLAIM_TTL_SECONDS);

            // 同時の 2 本でも 1 行しか取らないよう、条件付き更新で取れたときだけ返す
            for (let attempt = 0; attempt < 3; attempt += 1) {
                const row = await knex()(TABLE)
                    .where(claimable)
                    .orderBy('updated_at', 'asc')
                    .first();
                if (!row) {
                    return [];
                }
                const updated = await knex()(TABLE)
                    .where({id: row.id})
                    .where(claimable)
                    .update({
                        status: 'running',
                        claim_worker_id: workerId,
                        claim_expires_at: claimExpiresAt,
                        started_at: row.started_at || now,
                        updated_at: now,
                        updated_by: row.updated_by || row.user_id
                    });
                if (updated) {
                    return serializeJob(await loadRowOrThrow(row.id));
                }
            }
            return [];
        }
    },

    progress: {
        // PUT は本文があるので、URL の :id は options で受ける
        options: ['id'],
        permissions: false,
        async query(frame) {
            requireWorker(frame);
            const payload = getPayload(frame);
            const workerId = workerIdOf(payload);
            const row = await loadRowOrThrow(getJobId(frame));
            if (row.status !== 'running') {
                throw new errors.ConflictError({message: message.notRunning});
            }
            if (row.claim_worker_id !== workerId) {
                throw new errors.ConflictError({message: message.heldByOther});
            }

            const done = countOf(payload.done, row.done, 'done');
            const needsReview = countOf(payload.needs_review, row.needs_review, 'needs_review');
            const failed = countOf(payload.failed, row.failed, 'failed');
            const result = payload.result === undefined ? resultOf(row) : payload.result;
            if (!Array.isArray(result)) {
                throw new errors.ValidationError({message: message.progressInvalid});
            }
            // worker が何でも書ける状態にしない（描く枚の形だけを通す）
            const receiptIds = receiptIdsOf(row);
            for (const item of result) {
                if (!item || typeof item !== 'object' || !receiptIds.includes(String(item.id || ''))) {
                    throw new errors.ValidationError({message: message.progressInvalid});
                }
                if (item.status !== undefined && typeof item.status !== 'string') {
                    throw new errors.ValidationError({message: message.progressInvalid});
                }
                if (item.error !== undefined && !ERROR_KINDS.has(String(item.error))) {
                    throw new errors.ValidationError({message: message.progressInvalid});
                }
                if (item.skipped !== undefined && typeof item.skipped !== 'string') {
                    throw new errors.ValidationError({message: message.progressInvalid});
                }
            }
            const total = Number(row.total) || 0;
            // 累計で上書き。合計が total を超える report は受け付けない
            if (done + needsReview + failed + skippedOf(result) > total) {
                throw new errors.ValidationError({message: message.progressInvalid});
            }
            let error = row.error || null;
            if ('error' in payload) {
                error = payload.error === null || payload.error === '' ? null : String(payload.error);
                if (error !== null && !ERROR_KINDS.has(error)) {
                    throw new errors.ValidationError({message: message.errorInvalid});
                }
            }

            const now = nowSql();
            const changed = await knex()(TABLE)
                .where({id: row.id})
                .where({claim_worker_id: workerId})
                .update({
                    done,
                    needs_review: needsReview,
                    failed,
                    result: JSON.stringify(result),
                    error,
                    claim_expires_at: plusSecondsSql(CLAIM_TTL_SECONDS),
                    updated_at: now,
                    updated_by: row.updated_by || row.user_id
                });
            if (!changed) {
                // 読み込みから更新までの間に lease が切れて、別の worker が取り直した
                throw new errors.ConflictError({message: message.heldByOther});
            }
            return serializeJob(await loadRowOrThrow(row.id));
        }
    },

    complete: {
        options: ['id'],
        permissions: false,
        async query(frame) {
            requireWorker(frame);
            const payload = getPayload(frame);
            const workerId = workerIdOf(payload);
            const row = await loadRowOrThrow(getJobId(frame));
            if (row.status !== 'running' || row.claim_worker_id !== workerId) {
                throw new errors.ConflictError({message: message.heldByOther});
            }
            const total = Number(row.total) || 0;
            const counted = (Number(row.done) || 0) + (Number(row.needs_review) || 0) + (Number(row.failed) || 0) + skippedOf(resultOf(row));
            if (counted !== total) {
                throw new errors.ValidationError({message: message.progressInvalid});
            }
            const now = nowSql();
            const changed = await knex()(TABLE)
                .where({id: row.id, claim_worker_id: workerId})
                .update({
                    status: 'completed',
                    finished_at: now,
                    claim_worker_id: null,
                    claim_expires_at: null,
                    updated_at: now,
                    updated_by: row.updated_by || row.user_id
                });
            if (!changed) {
                throw new errors.ConflictError({message: message.heldByOther});
            }
            return serializeJob(await loadRowOrThrow(row.id));
        }
    },

    fail: {
        options: ['id'],
        permissions: false,
        async query(frame) {
            requireWorker(frame);
            const payload = getPayload(frame);
            const workerId = workerIdOf(payload);
            const row = await loadRowOrThrow(getJobId(frame));
            if (row.status !== 'running' || row.claim_worker_id !== workerId) {
                throw new errors.ConflictError({message: message.heldByOther});
            }
            let error = 'unknown';
            if (payload.error !== undefined && payload.error !== null && payload.error !== '') {
                error = String(payload.error);
                if (!ERROR_KINDS.has(error)) {
                    throw new errors.ValidationError({message: message.errorInvalid});
                }
            }
            const now = nowSql();
            const changed = await knex()(TABLE)
                .where({id: row.id, claim_worker_id: workerId})
                .update({
                    status: 'failed',
                    error,
                    finished_at: now,
                    claim_worker_id: null,
                    claim_expires_at: null,
                    updated_at: now,
                    updated_by: row.updated_by || row.user_id
                });
            if (!changed) {
                throw new errors.ConflictError({message: message.heldByOther});
            }
            return serializeJob(await loadRowOrThrow(row.id));
        }
    },

    destroy: {
        options: ['id'],
        permissions: false,
        async query(frame) {
            await requireEditor(frame);
            const row = await loadRowOrThrow(getJobId(frame));
            assertOwnJob(frame, row);
            if (row.status !== 'queued') {
                throw new errors.ConflictError({message: message.notCancellable});
            }
            const now = nowSql();
            const changed = await knex()(TABLE)
                .where({id: row.id, status: 'queued'})
                .update({
                    status: 'cancelled',
                    finished_at: now,
                    updated_at: now,
                    updated_by: row.updated_by || row.user_id
                });
            if (!changed) {
                // 読んだ後に worker が取り始めた
                throw new errors.ConflictError({message: message.notCancellable});
            }
            return serializeJob(await loadRowOrThrow(row.id));
        }
    }
};

module.exports = controller;
