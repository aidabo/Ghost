const errors = require('@tryghost/errors');
const models = require('../../models');
const {isEditorOrAbove} = require('./utils/staff-scope');

// 領収書（システム共通）の口。plan: receipts-common-plan（1 行 = 1 件。写真は asset_id、写真の中の何件目かは item_index。要確認 → 確定）。
// - staff（Editor 以上）のセッションだけ。会員・ゲストは触れない。
//   host はブラウザの staff セッションをそのまま渡す（context.user）。
//   Staff Access Token（api_keys.user_id）でも context.user が入るので、agent/MCP の道も同じ口。
// - 画像は gallery（social_media_assets）の行。(asset_id, item_index) は一意で、送り直しは既存の行を返す
//   （1 枚の写真に何枚も写っていれば、item_index 0, 1, 2 … の行にする。1 枚だけなら 0）
// - 直せるのは確定前だけ。確定した行は上書きしない（訂正は reversal の行で行う）
// - 画像を結んでよいかの条件は host と同じ（自分が上げた・group の行でない）。plan 10.5 の
//   canLinkReceiptAsset をここに書き下したもの（共通パッケージができたら 1 つに寄せる）

const CONFIRMABLE = new Set(['uploaded', 'extracted', 'needs_review', 'draft']);
const EDITABLE_STATUS = new Set(['uploaded', 'extracted', 'needs_review', 'draft']);
// 更新後の状態として許すもの（捨てたも含む。確定は編集では作れない）
const POST_EDIT_STATUS = new Set([...EDITABLE_STATUS, 'discarded']);
// 画面から変えてよい状態（捨てるを含む）。確定は専用の口だけ。
const EDIT_STATUS_VALUES = new Set(['extracted', 'needs_review', 'draft', 'discarded']);
const SOURCES = new Set(['ai', 'manual']);
const TAX_KINDS = new Set(['10', '8']);
// 出金（既定）か入金か。出納帳に渡すときの kind になる。
const DIRECTIONS = new Set(['expense', 'income']);
const EXTRACT_ERRORS = new Set(['vision', 'timeout', 'fetch']);

const TABLE = 'social_receipts';
// 1 枚の写真から作れる行の数の上限（帳面の 1 ページ。item_index は 0〜49）
const MAX_ITEM_INDEX = 49;

const message = {
    userRequired: 'No login user authentication.',
    editorRequired: 'You are not allowed to use receipts (Editor or above).',
    notFound: 'Receipt not found.',
    assetNotFound: 'Receipt image (asset) not found.',
    assetNotOwned: 'You can only use images you uploaded.',
    confirmedImmutable: 'A confirmed receipt cannot be changed. Add a reversal row instead.',
    statusNotEditable: 'This receipt status cannot be changed here.',
    amountRequired: 'amount is required to confirm.',
    confirmChanged: 'The receipt changed while confirming. Reload and try again.',
    samePhoto: '同じ写真はもう送っています。'
};

const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

const currentUserId = frame => frame.options?.context?.user || null;

/** staff（Editor 以上）だけ。開いていない役割は 403。 */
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

const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
const isId = value => /^[0-9a-f]{24}$/i.test(String(value || ''));
// 写真の中身の SHA-256（64 桁の 16 進・小文字にそろえる）。jichitai-donations と同じ形。
const PHOTO_SHA_RE = /^[0-9a-f]{64}$/;

const textOrNull = (value, max, field) => {
    if (value === null || value === undefined) {
        return null;
    }
    const text = String(value).trim();
    if (text.length > max) {
        throw new errors.ValidationError({message: `${field} is too long.`});
    }
    return text || null;
};

const intOrNull = (value, field) => {
    if (value === null || value === undefined || value === '') {
        return null;
    }
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1000000000) {
        throw new errors.ValidationError({message: `${field} must be a non-negative integer.`});
    }
    return parsed;
};

const formatReceipt = row => ({
    id: row.id,
    asset_id: row.asset_id,
    item_index: Number(row.item_index) || 0,
    project_id: row.project_id || null,
    direction: row.direction === 'income' ? 'income' : 'expense',
    photo_sha256: row.photo_sha256 || null,
    status: row.status,
    doc_date: row.doc_date || null,
    payee: row.payee || null,
    amount: row.amount === null || row.amount === undefined ? null : Number(row.amount),
    tax_amount: row.tax_amount === null || row.tax_amount === undefined ? null : Number(row.tax_amount),
    tax_kind: row.tax_kind || null,
    tax_inclusive: row.tax_inclusive === null || row.tax_inclusive === undefined ? null : Boolean(row.tax_inclusive),
    category: row.category || null,
    memo: row.memo || null,
    confidence: row.confidence === null || row.confidence === undefined ? null : Number(row.confidence),
    extract_error: row.extract_error || null,
    source: row.source,
    created_by_user_id: row.created_by_user_id,
    confirmed_by_kind: row.confirmed_by_kind || null,
    confirmed_by_id: row.confirmed_by_id || null,
    confirmed_at: row.confirmed_at || null,
    reversal_of: row.reversal_of || null,
    reversed_at: row.reversed_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at
});

const findReceipt = async (id) => {
    const knex = models.Base.knex;
    if (!isId(id)) {
        return null;
    }
    return knex(TABLE).where({id}).first();
};

/** 写真の情報（URL・元のファイル名）。画面の写真と CSV のファイル名に使う。 */
const assetFieldsOf = (asset) => ({
    asset_url: asset ? (asset.storage_url || null) : null,
    asset_thumbnail_url: asset ? (asset.thumbnail_url || null) : null,
    asset_filename: asset ? (asset.original_filename || null) : null
});

const loadAsset = async (assetId) => {
    if (!isId(assetId)) {
        return null;
    }
    return models.Base.knex('social_media_assets')
        .select('id', 'storage_url', 'thumbnail_url', 'original_filename')
        .where({id: assetId})
        .first();
};

/** 1 枚の行 + 写真の情報。 */
const formatWithAsset = (row, asset) => ({...formatReceipt(row), ...assetFieldsOf(asset)});

/** 一覧の行に、写真の情報を 1 回の問い合わせで足す。 */
const withAssets = async (rows) => {
    const ids = [...new Set(rows.map(row => row.asset_id).filter(Boolean))];
    const assets = ids.length
        ? await models.Base.knex('social_media_assets')
            .select('id', 'storage_url', 'thumbnail_url', 'original_filename')
            .whereIn('id', ids)
        : [];
    const byId = new Map(assets.map(asset => [asset.id, asset]));
    return rows.map(row => formatWithAsset(row, byId.get(row.asset_id)));
};

/** 編集できる欄だけを取り、形を確かめる（payload に無い欄は触らない）。 */
const editableFields = (payload) => {
    const update = {};
    if ('doc_date' in payload) {
        const value = payload.doc_date;
        if (value !== null && value !== '' && !isDay(value)) {
            throw new errors.ValidationError({message: 'doc_date must be YYYY-MM-DD.'});
        }
        update.doc_date = value === null || value === '' ? null : String(value);
    }
    if ('payee' in payload) {
        update.payee = textOrNull(payload.payee, 500, 'payee');
    }
    if ('amount' in payload) {
        update.amount = intOrNull(payload.amount, 'amount');
    }
    if ('tax_amount' in payload) {
        update.tax_amount = intOrNull(payload.tax_amount, 'tax_amount');
    }
    if ('tax_kind' in payload) {
        const value = payload.tax_kind === null || payload.tax_kind === '' ? null : String(payload.tax_kind);
        if (value !== null && !TAX_KINDS.has(value)) {
            throw new errors.ValidationError({message: 'tax_kind must be 10 or 8.'});
        }
        update.tax_kind = value;
    }
    if ('tax_inclusive' in payload) {
        const value = payload.tax_inclusive;
        if (value !== null && typeof value !== 'boolean') {
            throw new errors.ValidationError({message: 'tax_inclusive must be true, false or null.'});
        }
        update.tax_inclusive = value;
    }
    if ('direction' in payload) {
        const value = String(payload.direction || '');
        if (!DIRECTIONS.has(value)) {
            throw new errors.ValidationError({message: 'direction must be expense or income.'});
        }
        update.direction = value;
    }
    if ('category' in payload) {
        update.category = textOrNull(payload.category, 24, 'category');
    }
    if ('memo' in payload) {
        update.memo = textOrNull(payload.memo, 1000, 'memo');
    }
    if ('confidence' in payload) {
        const value = payload.confidence;
        if (value === null || value === '' || value === undefined) {
            update.confidence = null;
        } else {
            const parsed = Number(value);
            if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
                throw new errors.ValidationError({message: 'confidence must be 0..1.'});
            }
            update.confidence = parsed;
        }
    }
    if ('raw_json' in payload) {
        if (payload.raw_json === null) {
            update.raw_json = null;
        } else {
            const raw = typeof payload.raw_json === 'string' ? payload.raw_json : JSON.stringify(payload.raw_json);
            if (raw.length > 1000000) {
                throw new errors.ValidationError({message: 'raw_json is too long.'});
            }
            update.raw_json = raw;
        }
    }
    if ('extract_error' in payload) {
        const value = payload.extract_error === null || payload.extract_error === '' ? null : String(payload.extract_error);
        if (value !== null && !EXTRACT_ERRORS.has(value)) {
            throw new errors.ValidationError({message: 'extract_error must be vision, timeout or fetch.'});
        }
        update.extract_error = value;
    }
    if ('status' in payload) {
        const status = String(payload.status || '');
        if (!EDIT_STATUS_VALUES.has(status)) {
            throw new errors.ValidationError({message: message.statusNotEditable});
        }
        update.status = status;
    }
    return update;
};

/** @type {import('@tryghost/api-framework').Controller} */
const controller = {
    docName: 'socialreceipts',

    browse: {
        headers: {cacheInvalidate: false},
        // 旧名（from/to）も移行の間は受ける（古い front が期間を黙って無視されないように）。
        options: ['status', 'q', 'date_from', 'date_to', 'from', 'to', 'category', 'asset_id', 'project_id', 'photo_sha256', 'limit', 'order'],
        permissions: false,
        async query(frame) {
            await requireEditor(frame);
            const knex = models.Base.knex;
            const query = knex(TABLE);

            const status = String(frame.options?.status || '').trim();
            if (status && status !== 'all') {
                const values = status.split(',').map(value => value.trim()).filter(Boolean).slice(0, 10);
                if (values.length > 0) {
                    query.whereIn('status', values);
                }
            }
            // 期間は date_from / date_to で受ける。旧名の from / to もしばらくは受ける（0 件にしない）。
            const from = String(frame.options?.date_from || frame.options?.from || '').trim();
            if (isDay(from)) {
                query.where('doc_date', '>=', from);
            }
            const to = String(frame.options?.date_to || frame.options?.to || '').trim();
            if (isDay(to)) {
                query.where('doc_date', '<=', to);
            }
            const category = String(frame.options?.category || '').trim();
            if (category) {
                query.where('category', category);
            }
            const assetId = String(frame.options?.asset_id || '').trim();
            if (isId(assetId)) {
                query.where('asset_id', assetId);
            }
            const projectId = String(frame.options?.project_id || '').trim();
            if (isId(projectId)) {
                query.where('project_id', projectId);
            }
            // 写真を上げる前に、同じ写真がもう送ってあるかを画面が確かめる。
            const photoSha = String(frame.options?.photo_sha256 || '').trim().toLowerCase();
            if (photoSha) {
                if (!PHOTO_SHA_RE.test(photoSha)) {
                    throw new errors.ValidationError({message: 'photo_sha256 must be 64 hex characters.'});
                }
                query.where('photo_sha256', photoSha);
            }
            const q = String(frame.options?.q || '').trim();
            if (q) {
                const like = `%${q}%`;
                query.where(function whereSearch() {
                    this.where('payee', 'like', like).orWhere('memo', 'like', like);
                });
            }

            const parsedLimit = Number.parseInt(frame.options?.limit, 10);
            const limit = Number.isNaN(parsedLimit) || parsedLimit <= 0 ? 100 : Math.min(parsedLimit, 200);

            // 全件数（CSV が 200 件で黙って欠けないように、host が total と比べる）。
            const [{count: totalCount}] = await query.clone().clearOrder().clearSelect().count({count: '*'});
            const total = Number(totalCount) || 0;

            // 並びは doc_date（既定は新しい順）。CSV は古い順に出せるよう order=doc_date asc を受ける。
            const order = String(frame.options?.order || '').trim().toLowerCase();
            const ascending = order === 'doc_date asc';
            const ordered = query
                .orderByRaw('doc_date IS NULL')
                .orderBy('doc_date', ascending ? 'asc' : 'desc')
                .orderBy('created_at', ascending ? 'asc' : 'desc');

            const rows = await ordered.limit(limit);

            return {
                data: await withAssets(rows),
                meta: {count: rows.length, total}
            };
        }
    },

    read: {
        headers: {cacheInvalidate: false},
        options: [],
        data: ['id'],
        permissions: false,
        async query(frame) {
            await requireEditor(frame);
            const row = await findReceipt(frame.data.id);
            if (!row) {
                throw new errors.NotFoundError({message: message.notFound});
            }
            return formatWithAsset(row, await loadAsset(row.asset_id));
        }
    },

    add: {
        statusCode: 201,
        headers: {cacheInvalidate: false},
        options: [],
        data: ['asset_id', 'item_index', 'project_id', 'source', 'photo_sha256'],
        permissions: false,
        async query(frame) {
            const userId = await requireEditor(frame);
            const knex = models.Base.knex;
            const payload = frame.data.socialreceipts?.[0] || {};
            const assetId = String(payload.asset_id || '').trim();
            if (!isId(assetId)) {
                throw new errors.ValidationError({message: 'asset_id is required.'});
            }
            const rawIndex = payload.item_index === undefined || payload.item_index === null || payload.item_index === '' ? 0 : Number(payload.item_index);
            if (!Number.isInteger(rawIndex) || rawIndex < 0 || rawIndex > MAX_ITEM_INDEX) {
                throw new errors.ValidationError({message: `item_index must be an integer from 0 to ${MAX_ITEM_INDEX}.`});
            }
            const itemIndex = rawIndex;
            let photoSha = null;
            if (payload.photo_sha256 !== undefined && payload.photo_sha256 !== null && payload.photo_sha256 !== '') {
                photoSha = String(payload.photo_sha256).trim().toLowerCase();
                if (!PHOTO_SHA_RE.test(photoSha)) {
                    throw new errors.ValidationError({message: 'photo_sha256 must be 64 hex characters.'});
                }
            }
            const asset = await knex('social_media_assets').where({id: assetId}).first();
            if (!asset) {
                throw new errors.NotFoundError({message: message.assetNotFound});
            }
            // 自分の画像で、**group に上げていない**行だけを行にできる。
            // group の行は user_id に上げた本人が入るので、user_id だけでは足りない。
            // 他人の private な asset・group の画像を領収書に結び、一覧・CSV から
            // 画像 URL を取る道を塞ぐ（canLinkReceiptAsset と同じ条件）。
            if (asset.user_id !== userId || asset.group_id) {
                throw new errors.NoPermissionError({message: message.assetNotOwned});
            }
            // group の project に上げた行は、asset 側に group_id が写らないことがある。
            // project の group_id も見て、group の画像を受け付けない。
            if (asset.project_id) {
                const project = await knex('social_ai_projects').where({id: asset.project_id}).first();
                if (project && project.group_id) {
                    throw new errors.NoPermissionError({message: message.assetNotOwned});
                }
            }
            // 同じ写真（ハッシュ）の確かめと書き込みは、写真ごとのロックで 1 本ずつにする
            // （ハッシュは一意にできない＝1 枚から明細を何行も作るので、表の制約では守れない）。
            return withPhotoLock(knex, photoSha, async (db, trx) => {
                // 同じ画像の同じ番号を送り直したら既存の行（行を増やさない・409 にしない）。
                // created は host が 200/201 を決めるための印（行には持たない）。
                const existing = await db(TABLE).where({asset_id: assetId, item_index: itemIndex}).first();
                if (existing) {
                    // ハッシュの無い既存の行（移行前・ハッシュなしで作った行）には、同じ asset なので埋めておく。
                    // ただし**別の asset**（または asset を消した行）に同じ写真の行がもうあるなら埋めない
                    // （同じ写真を 2 行にしない。同じ asset の別の明細＝item_index 違いは同じハッシュでよい）。
                    // 同時に走る別の行の書き込みとは、外側の写真ごとのロックで順番にする。
                    // （MySQL は同じ表を UPDATE の副問い合わせに直接書けないので、派生表で包む）。
                    if (photoSha && !existing.photo_sha256) {
                        const updatedAt = nowSql();
                        const changed = await db(TABLE)
                            .where({id: existing.id})
                            .whereNull('photo_sha256')
                            .whereNotExists(function () {
                                this.select('*').from(function () {
                                    this.select('id').from(TABLE)
                                        .where({photo_sha256: photoSha})
                                        .where(qb => qb.whereNot('asset_id', assetId).orWhereNull('asset_id'))
                                        .as('same_photo');
                                });
                            })
                            .update({photo_sha256: photoSha, updated_at: updatedAt});
                        if (changed) {
                            existing.photo_sha256 = photoSha;
                            existing.updated_at = updatedAt;
                        }
                    }
                    return {...formatWithAsset(existing, asset), created: false};
                }
                // 同じ写真を選び直すと gallery の asset は新しくなる。中身のハッシュが同じで
                // asset が違う行があれば、二重に送ったものとして断る。
                if (photoSha) {
                    const samePhotoRow = await db(TABLE)
                        .where({photo_sha256: photoSha})
                        // asset を消した行は asset_id が NULL になる（setNullDelete）。それも同じ写真として見る
                        .where(qb => qb.whereNot('asset_id', assetId).orWhereNull('asset_id'))
                        .orderBy('created_at', 'asc')
                        .first();
                    if (samePhotoRow) {
                        throw new errors.ConflictError({
                            message: message.samePhoto,
                            context: {receipt_id: samePhotoRow.id, created_at: samePhotoRow.created_at}
                        });
                    }
                }
                const source = SOURCES.has(String(payload.source || 'ai')) ? String(payload.source || 'ai') : 'ai';
                const projectId = isId(payload.project_id) ? String(payload.project_id) : (asset.project_id || null);
                let id;
                try {
                    // id・日時は Ghost の base が作る。ロックの中では同じ接続・同じトランザクションで書く
                    const createdAt = nowSql();
                    const added = await models.SocialReceipt.add({
                        asset_id: assetId,
                        item_index: itemIndex,
                        project_id: projectId,
                        photo_sha256: photoSha,
                        status: 'uploaded',
                        source,
                        created_by_user_id: userId,
                        // 日時はこの表のほかの書き込み（直す・確定の nowSql＝UTC）とそろえる。
                        // base に任せると、本番（TZ=Asia/Tokyo）では日本時間の文字列になり 9 時間ずれる。
                        // id は base が作る（Ghost の決まり）。
                        created_at: createdAt,
                        updated_at: createdAt
                    }, {context: {user: userId}, ...(trx ? {transacting: trx} : {})});
                    id = added.id;
                } catch (insertError) {
                    // 同時の 2 本: 片方が (asset_id, item_index) の一意制約で失敗する。読み直して既存を返す。
                    // トランザクションの中では、先に確定した行が見えるように読み直しはロック付きの読みにする。
                    const query = db(TABLE).where({asset_id: assetId, item_index: itemIndex});
                    const raced = await (trx ? query.forShare() : query).first();
                    if (raced) {
                        return {...formatWithAsset(raced, asset), created: false};
                    }
                    throw insertError;
                }
                return {...formatWithAsset(await db(TABLE).where({id}).first(), asset), created: true};
            });
        }
    },

    edit: {
        headers: {cacheInvalidate: false},
        // PUT は本文があるので、URL の :id は options で受ける（frame.data は本文に置き換わる）
        options: ['id'],
        data: ['id', 'doc_date', 'payee', 'amount', 'tax_amount', 'tax_kind', 'tax_inclusive', 'direction', 'category', 'memo', 'confidence', 'raw_json', 'extract_error', 'status'],
        permissions: false,
        async query(frame) {
            await requireEditor(frame);
            const knex = models.Base.knex;
            const row = await findReceipt(frame.options.id);
            if (!row) {
                throw new errors.NotFoundError({message: message.notFound});
            }
            if (!EDITABLE_STATUS.has(row.status)) {
                throw new errors.ValidationError({message: message.confirmedImmutable});
            }
            const payload = frame.data.socialreceipts?.[0] || {};
            const update = editableFields(payload);
            if (Object.keys(update).length === 0) {
                return formatWithAsset(row, await loadAsset(row.asset_id));
            }
            update.updated_at = nowSql();
            // 読んだ後に別の人が確定したら上書きしない（状態も条件に入れる）。
            // 更新の件数ではなく、更新後の状態で判定する（同じ内容の再送で件数 0 になるため）。
            await knex(TABLE).where({id: row.id}).whereIn('status', [...EDITABLE_STATUS]).update(update);
            const latest = await knex(TABLE).where({id: row.id}).first();
            if (!latest) {
                throw new errors.NotFoundError({message: message.notFound});
            }
            if (!POST_EDIT_STATUS.has(latest.status)) {
                throw new errors.ValidationError({message: message.confirmedImmutable});
            }
            return formatWithAsset(latest, await loadAsset(latest.asset_id));
        }
    },

    confirm: {
        headers: {cacheInvalidate: false},
        // POST も本文があることがあるので、:id は options で受ける
        options: ['id'],
        data: ['id'],
        permissions: false,
        async query(frame) {
            const userId = await requireEditor(frame);
            const knex = models.Base.knex;
            const row = await findReceipt(frame.options.id);
            if (!row) {
                throw new errors.NotFoundError({message: message.notFound});
            }
            if (row.status === 'confirmed') {
                return formatWithAsset(row, await loadAsset(row.asset_id));
            }
            if (!CONFIRMABLE.has(row.status)) {
                throw new errors.ValidationError({message: message.statusNotEditable});
            }
            if (row.amount === null || row.amount === undefined) {
                throw new errors.ValidationError({message: message.amountRequired});
            }
            const now = nowSql();
            // 読んだときの前提（状態・金額・出金か入金か）を更新の条件にも入れる。
            // 読み後に金額が消えた・変わった行、出金・入金が変わった行を、確かめずに確定しない
            // （出納帳には direction の向きで渡るので）。
            const updated = await knex(TABLE)
                .where({id: row.id, amount: row.amount, direction: row.direction})
                .whereIn('status', [...CONFIRMABLE])
                .whereNotNull('amount')
                .update({
                    status: 'confirmed',
                    confirmed_by_kind: 'user',
                    confirmed_by_id: userId,
                    confirmed_at: now,
                    updated_at: now
                });
            if (!updated) {
                // 読んだ後に捨てられた・金額や出金・入金が変わった・ほかの人が確定した
                const latest = await knex(TABLE).where({id: row.id}).first();
                if (latest && latest.status === 'confirmed') {
                    return formatWithAsset(latest, await loadAsset(latest.asset_id));
                }
                throw new errors.ValidationError({message: message.confirmChanged});
            }
            const saved = await knex(TABLE).where({id: row.id}).first();
            return formatWithAsset(saved, await loadAsset(saved.asset_id));
        }
    }
};

/**
 * 同じ写真のハッシュについての確かめ→書き込みを、ハッシュごとに 1 本ずつ走らせる。
 * MySQL は名前付きロック（GET_LOCK、名前はハッシュ 64 桁）を使う。ロックは接続ごとなので、
 * **1 本の接続を借り、ロック・読み書き・放すを全部その接続で**行う（別の接続を待たない＝
 * プールを使い切って止まらない）。
 * 読み書きは、その接続の上のトランザクション（knex.transaction の connection 指定）で行う。
 * Model.add は transacting にトランザクションしか受けないので、こうして同じ接続で書く。
 * 順番: ロックを取る → BEGIN → 読み・書き → COMMIT → ロックを放す → 接続を返す。
 * 放すのは確定の後なので、後から来た方は、ロックを取ってから BEGIN し、最初の読みで
 * スナップショットを取る（REPEATABLE READ）。そのときには先の行はもう確定していて見える。
 * fn(db, trx) の db はその接続で表を引く関数、trx は Model.add に渡すトランザクション。
 * ハッシュが無いとき・MySQL 以外（試験の SQLite は書き込みが 1 本ずつ）は普段の knex で走らせる（trx なし）。
 */
async function withPhotoLock(knex, photoSha, fn) {
    const client = String(knex.client && knex.client.config && knex.client.config.client || '');
    if (!photoSha || !/mysql/.test(client)) {
        return fn(table => knex(table), null);
    }
    // MySQL のロック名は 64 文字まで。ハッシュ（64 桁）をそのまま名前にする
    const lockName = photoSha;
    const connection = await knex.client.acquireConnection();
    try {
        const [rows] = await knex.raw('SELECT GET_LOCK(?, 10) AS locked', [lockName]).connection(connection);
        if (!rows || !rows[0] || Number(rows[0].locked) !== 1) {
            throw new errors.InternalServerError({message: '混み合っています。少し待ってからもう一度送ってください。'});
        }
        try {
            // 渡した接続はトランザクションの後もプールに返されない（返すのは下の finally）
            return await knex.transaction(trx => fn(table => trx(table), trx), {connection});
        } finally {
            await knex.raw('SELECT RELEASE_LOCK(?)', [lockName]).connection(connection);
        }
    } finally {
        await knex.client.releaseConnection(connection);
    }
}

module.exports = controller;
