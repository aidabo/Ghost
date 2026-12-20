const crypto = require('crypto');
const errors = require('@tryghost/errors');
const logging = require('@tryghost/logging');
const models = require('../../models');
const {getIntegrationId} = require('./utils/integration-context');
const albumJobs = require('./utils/photo-album-jobs');
const albumZoom = require('./utils/album-zoom');
const {loadChartPeople} = require('./utils/chart-people');

// 思い出アルバムの PDF のジョブの worker の口（front docs/planning/memory-album-plan.md §7 のやり方 B・PR 4）。
// ジョブを作る・状態を見るのはアルバムの口（social-photo-albums.js の pdfJob・pdf）。
// - worker（custom integration の鍵）だけ: claim / progress / complete / fail。
//   claim は queued か、lease が切れた running を取り直す（3 回目で失敗にする）。progress などは
//   claim_worker_id が一致するときだけ通す（取り直された古い worker は 409）。progress のたびに lease を延ばす。
// - 印刷用のページの鍵: claim のときに作る（作るときではない。待っている間に期限が切れないように）。
//   そのジョブ 1 つ・読むだけ・15 分。行にはハッシュだけを持ち、鍵そのものは claim の答えに 1 回だけ載せる。
//   取り直すと新しい鍵になり、前の鍵は使えない。終わる・失敗すると消す。
// - content: host（印刷用のページ）が integration の鍵＋ジョブの鍵で読む。返すのはそのアルバムと、
//   ジョブが固めた Post のうち今も見られるものだけ（鍵を盗まれても、ほかのアルバム・ほかの Post は読めない）。
// - プロジェクトのアルバム（PR 6c）: 写真の元はプロジェクトに入れた記事と、プロジェクトのギャラリーの画像
//   （content の postId が `gallery:<asset id>`）。content の答えの gallery に、見られる画像の名前（表示名）と日付を返す。
// - action=cleanup はアルバムを消した後の片付け（worker が S3 の albums/<album_id>/ を消す）。
// - PDF ができたら（complete）、携帯で拡大して見る DZI のジョブを自動で作る（§13・utils/album-zoom.js。前の DZI は removing）。

const TABLE = albumJobs.JOBS_TABLE;
const CLAIM_TTL_SECONDS = 300;
const ACCESS_KEY_TTL_SECONDS = 15 * 60;
const MAX_ATTEMPTS = 3;
const ERROR_KINDS = new Set(['render', 'timeout', 'upload', 'too_large', 'storage', 'unknown']);

const message = {
    workerRequired: 'Only the album worker can do this.',
    notFound: 'Album job not found.',
    heldByOther: 'This job is held by another worker.',
    notRunning: 'This job is not running.',
    workerIdInvalid: 'worker_id is required.',
    progressInvalid: 'progress must be an integer from 0 to 100.',
    pdfKeyInvalid: 'pdf_key must be albums/<album id>/<job id>.pdf (an optional prefix is allowed).',
    pageCountInvalid: 'page_count must be a positive integer.',
    errorInvalid: 'error must be render, timeout, upload, too_large, storage or unknown.',
    albumGone: 'The album was deleted.'
};

const knex = () => models.Base.knex;
const nowSql = albumJobs.nowSql;
const plusSecondsSql = seconds => new Date(Date.now() + seconds * 1000).toISOString().slice(0, 19).replace('T', ' ');
const isId = albumJobs.isId;
const hashKey = key => crypto.createHash('sha256').update(String(key)).digest('hex');

const getPayload = (frame) => {
    const wrapped = frame.data?.socialaialbumjobs?.[0];
    return wrapped && typeof wrapped === 'object' ? wrapped : (frame.data || {});
};
const getJobId = frame => frame.options?.id || frame.data?.id || null;

// worker 専用: custom integration の鍵（integration id が入る）だけ。Staff Access Token は通さない。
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

// worker に見せる欄（鍵のハッシュは出さない）
const serializeJob = row => ({
    id: row.id,
    job_id: row.id,
    album_id: row.album_id,
    user_id: row.user_id || null,
    action: row.action,
    status: row.status,
    paper: row.paper || null,
    locale: row.locale || null,
    progress: Number(row.progress) || 0,
    pdf_key: row.pdf_key || null,
    page_count: row.page_count === null || row.page_count === undefined ? null : Number(row.page_count),
    error: row.error || null,
    attempts: Number(row.attempts) || 0,
    claim_worker_id: row.claim_worker_id || null,
    claim_expires_at: row.claim_expires_at || null,
    access_key_expires_at: row.access_key_expires_at || null,
    started_at: row.started_at || null,
    finished_at: row.finished_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at
});

const assertHeld = (row, workerId) => {
    if (row.status !== 'running') {
        throw new errors.ConflictError({message: message.notRunning});
    }
    if (row.claim_worker_id !== workerId) {
        throw new errors.ConflictError({message: message.heldByOther});
    }
};

// claim で拾える行: queued、または running で lease が切れたもの。
const claimable = function claimable() {
    const now = nowSql();
    this.where('status', 'queued').orWhere(function staleRunning() {
        this.where('status', 'running').andWhere('claim_expires_at', '<', now);
    });
};

/** 失敗で終わったとき、アルバムの状態を戻す（前の PDF があれば ready、無ければ draft）。 */
const restoreAlbumStatus = async (trx, albumId) => {
    const album = await trx(albumJobs.ALBUMS_TABLE).where({id: albumId}).first('id', 'pdf_key', 'status');
    if (album && album.status === 'rendering') {
        await trx(albumJobs.ALBUMS_TABLE).where({id: albumId}).update({status: album.pdf_key ? 'ready' : 'draft', updated_at: nowSql()});
    }
};

// 前に付く prefix（テナントの置き場所）は許す。`.`・`..` の段は許さない
const pdfKeyPattern = row => new RegExp(`^(?:(?!\\.\\.?/)[A-Za-z0-9._-]+/)*albums/${row.album_id}/${row.id}\\.pdf$`);

/** @type {import('@tryghost/api-framework').Controller} */
const controller = {
    docName: 'socialaialbumjobs',

    claim: {
        headers: {cacheInvalidate: false},
        options: [],
        permissions: false,
        async query(frame) {
            requireWorker(frame);
            const workerId = workerIdOf(getPayload(frame));

            // 同時の 2 本でも 1 行しか取らないよう、条件付き更新で取れたときだけ返す
            for (let attempt = 0; attempt < 5; attempt += 1) {
                const row = await knex()(TABLE)
                    .where(claimable)
                    .orderBy('created_at', 'asc')
                    .orderBy('id', 'asc')
                    .first();
                if (!row) {
                    return [];
                }
                const now = nowSql();
                const attempts = (Number(row.attempts) || 0) + 1;
                if (attempts > MAX_ATTEMPTS) {
                    // 何度取り直しても終わらない（worker が落ち続ける）。失敗にして次を見る
                    await knex().transaction(async (trx) => {
                        const changed = await trx(TABLE).where({id: row.id}).where(claimable).update({
                            status: 'failed',
                            error: 'timeout',
                            finished_at: now,
                            claim_worker_id: null,
                            claim_expires_at: null,
                            access_key_hash: null,
                            access_key_expires_at: null,
                            updated_at: now
                        });
                        if (changed && row.action === 'render') {
                            await restoreAlbumStatus(trx, row.album_id);
                        }
                    });
                    continue;
                }
                const key = row.action === 'render' ? crypto.randomBytes(32).toString('hex') : null;
                const updated = await knex()(TABLE)
                    .where({id: row.id})
                    .where(claimable)
                    .update({
                        status: 'running',
                        attempts,
                        claim_worker_id: workerId,
                        claim_expires_at: plusSecondsSql(CLAIM_TTL_SECONDS),
                        access_key_hash: key ? hashKey(key) : null,
                        access_key_expires_at: key ? plusSecondsSql(ACCESS_KEY_TTL_SECONDS) : null,
                        started_at: row.started_at || now,
                        updated_at: now
                    });
                if (updated) {
                    // 消さずに残す PDF（終わっていない印刷の依頼のもの。cleanup で albums/<id>/ を消すとき）
                    const claimed = {
                        ...serializeJob(await loadRowOrThrow(row.id)),
                        keep_pdf_keys: await albumJobs.openOrderPdfKeys(knex(), row.album_id)
                    };
                    // 鍵はこの答えにだけ載る（行にはハッシュだけ）。worker はログに出さない
                    return key ? {...claimed, access_key: key} : claimed;
                }
            }
            return [];
        }
    },

    progress: {
        headers: {cacheInvalidate: false},
        options: ['id'],
        permissions: false,
        async query(frame) {
            requireWorker(frame);
            const payload = getPayload(frame);
            const workerId = workerIdOf(payload);
            const row = await loadRowOrThrow(getJobId(frame));
            assertHeld(row, workerId);
            let progress = Number(row.progress) || 0;
            if (payload.progress !== undefined) {
                progress = Number(payload.progress);
                if (!Number.isInteger(progress) || progress < 0 || progress > 100) {
                    throw new errors.ValidationError({message: message.progressInvalid});
                }
            }
            const changed = await knex()(TABLE)
                .where({id: row.id, claim_worker_id: workerId, status: 'running'})
                .update({
                    progress,
                    // 長い冊子（100 枚）は 5 分を超えうるので、進みのたびに lease を延ばす（playbook §2）。
                    // 印刷用のページの鍵も、途中で読めなくならないよう延ばす（鍵の無い cleanup はそのまま）
                    claim_expires_at: plusSecondsSql(CLAIM_TTL_SECONDS),
                    ...(row.access_key_hash ? {access_key_expires_at: plusSecondsSql(ACCESS_KEY_TTL_SECONDS)} : {}),
                    updated_at: nowSql()
                });
            if (!changed) {
                throw new errors.ConflictError({message: message.heldByOther});
            }
            return serializeJob(await loadRowOrThrow(row.id));
        }
    },

    complete: {
        headers: {cacheInvalidate: false},
        options: ['id'],
        permissions: false,
        async query(frame) {
            requireWorker(frame);
            const payload = getPayload(frame);
            const workerId = workerIdOf(payload);
            const row = await loadRowOrThrow(getJobId(frame));
            assertHeld(row, workerId);
            const now = nowSql();
            const done = {
                status: 'completed',
                progress: 100,
                finished_at: now,
                claim_worker_id: null,
                claim_expires_at: null,
                access_key_hash: null,
                access_key_expires_at: null,
                updated_at: now
            };

            if (row.action === 'cleanup') {
                const changed = await knex()(TABLE).where({id: row.id, claim_worker_id: workerId, status: 'running'}).update(done);
                if (!changed) {
                    throw new errors.ConflictError({message: message.heldByOther});
                }
                return serializeJob(await loadRowOrThrow(row.id));
            }

            const pdfKey = String(payload.pdf_key || '');
            if (pdfKey.length > 500 || !pdfKeyPattern(row).test(pdfKey)) {
                throw new errors.ValidationError({message: message.pdfKeyInvalid});
            }
            const pageCount = Number(payload.page_count);
            if (!Number.isInteger(pageCount) || pageCount < 1) {
                throw new errors.ValidationError({message: message.pageCountInvalid});
            }
            let previousPdfKey = null;
            let madeAlbum = null;
            await knex().transaction(async (trx) => {
                const album = await trx(albumJobs.ALBUMS_TABLE).where({id: row.album_id}).first('id', 'pdf_key', 'title', 'owner_id');
                if (!album) {
                    // 作っている間にアルバムが消された。worker は上げた PDF を消す
                    throw new errors.NotFoundError({message: message.albumGone});
                }
                const changed = await trx(TABLE).where({id: row.id, claim_worker_id: workerId, status: 'running'})
                    .update({...done, pdf_key: pdfKey, page_count: pageCount});
                if (!changed) {
                    throw new errors.ConflictError({message: message.heldByOther});
                }
                await trx(albumJobs.ALBUMS_TABLE).where({id: row.album_id}).update({pdf_key: pdfKey, status: 'ready', updated_at: now});
                previousPdfKey = album.pdf_key && album.pdf_key !== pdfKey ? album.pdf_key : null;
                madeAlbum = album;
            });
            // 携帯で拡大して見る（§13）: 今の PDF の DZI を作り、前の DZI は removing にする。
            // 作れなくても PDF はできているので complete は失敗にしない（PDF を作り直すと、もう一度作る）
            try {
                await albumZoom.queueAlbumZoom(knex(), {album: madeAlbum, pdfKey, requesterId: row.user_id});
            } catch (err) {
                logging.warn(`[social-ai-album-jobs] zoom job was not queued for album ${row.album_id}: ${err?.message || err}`);
            }
            // 前の PDF の key（worker が消す。worker は albums/<id>/ の今の PDF 以外も消す）。
            // ただし終わっていない印刷の依頼の PDF（keep_pdf_keys）は残す。transaction の後に読むので、
            // アルバムの行を押さえて頼んだ依頼（social-album-print-orders.js の add）は必ず入る
            const keepPdfKeys = await albumJobs.openOrderPdfKeys(knex(), row.album_id);
            return {
                ...serializeJob(await loadRowOrThrow(row.id)),
                previous_pdf_key: previousPdfKey && !keepPdfKeys.includes(previousPdfKey) ? previousPdfKey : null,
                keep_pdf_keys: keepPdfKeys
            };
        }
    },

    fail: {
        headers: {cacheInvalidate: false},
        options: ['id'],
        permissions: false,
        async query(frame) {
            requireWorker(frame);
            const payload = getPayload(frame);
            const workerId = workerIdOf(payload);
            const row = await loadRowOrThrow(getJobId(frame));
            assertHeld(row, workerId);
            let error = 'unknown';
            if (payload.error !== undefined && payload.error !== null && payload.error !== '') {
                error = String(payload.error);
                if (!ERROR_KINDS.has(error)) {
                    throw new errors.ValidationError({message: message.errorInvalid});
                }
            }
            const now = nowSql();
            await knex().transaction(async (trx) => {
                const changed = await trx(TABLE).where({id: row.id, claim_worker_id: workerId, status: 'running'}).update({
                    status: 'failed',
                    error,
                    finished_at: now,
                    claim_worker_id: null,
                    claim_expires_at: null,
                    access_key_hash: null,
                    access_key_expires_at: null,
                    updated_at: now
                });
                if (!changed) {
                    throw new errors.ConflictError({message: message.heldByOther});
                }
                if (row.action === 'render') {
                    await restoreAlbumStatus(trx, row.album_id);
                }
            });
            return serializeJob(await loadRowOrThrow(row.id));
        }
    },

    // 印刷用のページが読む中身（host の server が integration の鍵＋ジョブの鍵で呼ぶ。鍵は本文で受け、URL に載せない）。
    // 鍵が無い・違う・期限切れ・別のアルバムのもの・ジョブが動いていない、はどれも同じ 404。
    content: {
        headers: {cacheInvalidate: false},
        options: [],
        permissions: false,
        async query(frame) {
            requireWorker(frame);
            const payload = getPayload(frame);
            const albumId = String(payload.album_id || '');
            const key = String(payload.access_key || '');
            if (!isId(albumId) || !/^[0-9a-f]{64}$/.test(key)) {
                throw new errors.NotFoundError({message: message.notFound});
            }
            // 期限は SQL で比べる（MySQL は日時を Date で返すので、文字で比べない）
            const row = await knex()(TABLE)
                .where({access_key_hash: hashKey(key), album_id: albumId, action: 'render', status: 'running'})
                .where('access_key_expires_at', '>', nowSql())
                .first();
            if (!row) {
                throw new errors.NotFoundError({message: message.notFound});
            }
            const album = await knex()(albumJobs.ALBUMS_TABLE).where({id: albumId}).first();
            if (!album) {
                throw new errors.NotFoundError({message: message.notFound});
            }
            const frozen = albumJobs.parseSourceIds(row.post_ids);
            const viewable = await albumJobs.viewableSourceIds(knex(), album, frozen);
            const sources = frozen.filter(id => viewable.has(id));
            const ids = sources.filter(albumJobs.isId);
            const galleryIds = sources.map(albumJobs.galleryIdOf).filter(Boolean);
            const posts = ids.length ? await knex()('posts')
                .leftJoin('posts_meta', 'posts_meta.post_id', 'posts.id')
                .whereIn('posts.id', ids)
                .select('posts.id', 'posts.slug', 'posts.title', 'posts.lexical', 'posts.feature_image', 'posts.custom_excerpt',
                    'posts.published_at', 'posts.group_id', 'posts_meta.feature_image_alt', 'posts_meta.feature_image_caption') : [];
            const authors = ids.length ? await knex()('posts_authors')
                .join('users', 'users.id', 'posts_authors.author_id')
                .whereIn('posts_authors.post_id', ids)
                .orderBy('posts_authors.sort_order', 'asc')
                .select('posts_authors.post_id', 'users.name') : [];
            const authorsOf = new Map();
            for (const author of authors) {
                if (!authorsOf.has(author.post_id)) {
                    authorsOf.set(author.post_id, []);
                }
                authorsOf.get(author.post_id).push({name: author.name});
            }
            // ギャラリーだけの画像（Post が無い）: 写真の説明に使う名前（表示名、無ければ元のファイル名）と日付だけ
            const gallery = galleryIds.length ? await knex()('social_media_assets')
                .whereIn('id', galleryIds)
                .select('id', 'display_name', 'original_filename', 'created_at', 'chart_job_id') : [];
            // chart の人物の画像は人物の名前と説明も（名札。前に保存したアルバムの content に名前が無くても PDF に出す）
            const people = await loadChartPeople(knex(), gallery);
            return {
                album: {
                    id: album.id,
                    group_id: album.group_id || null,
                    title: album.title,
                    kind: album.kind,
                    template: album.template,
                    paper: album.paper,
                    // 見られる写真だけに絞る（外した Post の id・写真の URL を鍵の持ち主に渡さない）
                    content: albumJobs.filterContentForPosts(album.content, sources),
                    created_at: album.created_at
                },
                posts: posts.map(post => ({...post, authors: authorsOf.get(post.id) || []})),
                gallery: gallery.map(asset => ({
                    id: asset.id,
                    name: String(asset.display_name || asset.original_filename || ''),
                    created_at: asset.created_at,
                    ...(people.has(String(asset.id)) ? {person_name: people.get(String(asset.id)).name, person_note: people.get(String(asset.id)).note} : {})
                }))
            };
        }
    }
};

module.exports = controller;
