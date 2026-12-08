const errors = require('@tryghost/errors');
const ObjectId = require('bson-objectid').default;
const logging = require('@tryghost/logging');
const models = require('../../models');
const storage = require('../../adapters/storage');
const {isEditorOrAbove, isOwnerOrAdmin} = require('./utils/staff-scope');
const bgm = require('./utils/bgm-tracks');

// 図解動画の BGM（テナント共通）の口。front docs/planning/explainer-bgm-assets-plan.md。
// - 曲は道 B（presign → finalize、target 'bgm'）で social_media_assets の行になる。ここは曲の情報と一覧。
// - 一覧はログインした staff の全員（情報がそろった曲だけ）。mine=1 は自分が上げた曲を、all=1 は管理者に
//   すべての曲を、情報が欠けていても返す（直せるように）。
// - 情報を直す・曲を消すのは、上げた本人とサイトの管理者だけ（Editor 以上であることも要る）。

const message = {
    userRequired: 'No login user authentication.',
    editorRequired: 'Only Editors or above can change background music.',
    notFound: 'Background music not found.',
    notYours: 'Only the person who uploaded this music or a site administrator can change it.'
};

const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const isId = value => /^[a-f0-9]{24}$/.test(String(value || ''));
const userOf = frame => frame.options?.context?.user || null;

const requireUser = (frame) => {
    const userId = userOf(frame);
    if (!userId) {
        throw new errors.NoPermissionError({message: message.userRequired});
    }
    return userId;
};

const text = (value, max, field) => {
    if (value === undefined) {
        return undefined;
    }
    if (value === null || String(value).trim() === '') {
        return null;
    }
    const out = String(value).trim();
    if (out.length > max) {
        throw new errors.ValidationError({message: `${field} is too long.`});
    }
    return out;
};

const toItem = row => ({
    asset_id: row.id,
    storage_url: row.storage_url,
    original_filename: row.original_filename,
    display_name: row.display_name || null,
    uploaded_by: row.user_id || null,
    title: row.title ?? null,
    author: row.author ?? null,
    source_url: row.source_url ?? null,
    license: row.license ?? null,
    credit_required: row.credit_required === null || row.credit_required === undefined ? null : Boolean(row.credit_required),
    checked_at: row.checked_at ?? null,
    seconds: row.seconds ?? null,
    lufs: row.lufs ?? null,
    complete: bgm.isComplete(row),
    created_at: row.created_at
});

/** 曲の行を読み、直してよい人か確かめる（Editor 以上で、上げた本人か管理者）。 */
const loadForChange = async (frame, assetId) => {
    const userId = requireUser(frame);
    if (!(await isEditorOrAbove(userId))) {
        throw new errors.NoPermissionError({message: message.editorRequired});
    }
    if (!isId(assetId)) {
        throw new errors.ValidationError({message: 'asset_id is required.'});
    }
    const row = await models.Base.knex('social_media_assets').where({id: assetId, owner_scope: bgm.OWNER_SCOPE}).first();
    if (!row) {
        throw new errors.NotFoundError({message: message.notFound});
    }
    if (row.user_id !== userId && !(await isOwnerOrAdmin(userId))) {
        throw new errors.NoPermissionError({message: message.notYours});
    }
    return row;
};

module.exports = {
    docName: 'socialbgm',

    browse: {
        headers: {cacheInvalidate: false},
        options: ['mine', 'all', 'limit'],
        permissions: false,
        async query(frame) {
            const userId = requireUser(frame);
            const knex = models.Base.knex;
            const mine = String(frame.options?.mine || '') === '1';
            const all = String(frame.options?.all || '') === '1' && await isOwnerOrAdmin(userId);
            // 曲の行を起点に情報を LEFT JOIN（情報の行が無い曲も mine・all で返す）
            const query = knex('social_media_assets as a')
                .leftJoin(`${bgm.TABLE} as t`, 't.asset_id', 'a.id')
                .where('a.owner_scope', bgm.OWNER_SCOPE)
                .select('a.id', 'a.storage_url', 'a.original_filename', 'a.display_name', 'a.user_id', 'a.created_at',
                    't.title', 't.author', 't.source_url', 't.license', 't.credit_required', 't.checked_at', 't.seconds', 't.lufs')
                .orderBy('a.created_at', 'desc')
                .limit(Math.min(200, Math.max(1, Number(frame.options?.limit) || 100)));
            if (mine) {
                query.where('a.user_id', userId);
            }
            const rows = (await query).map(toItem);
            // Ghost の決まり: 応答は {socialbgm: [曲, ...]}（serializer が data を docName の配列にする）
            const data = mine || all ? rows : rows.filter(row => row.complete);
            return {data, meta: {count: data.length}};
        }
    },

    edit: {
        headers: {cacheInvalidate: false},
        options: ['id'],
        data: ['title', 'author', 'source_url', 'license', 'credit_required', 'checked_at', 'seconds', 'lufs'],
        permissions: false,
        async query(frame) {
            const row = await loadForChange(frame, frame.options.id);
            // 送る形も {socialbgm: [{...}]}（Ghost の決まり）
            const input = frame.data?.socialbgm?.[0];
            if (!input || typeof input !== 'object' || Array.isArray(input)) {
                throw new errors.ValidationError({message: 'Send {socialbgm: [{...}]}.'});
            }
            const patch = {
                title: text(input.title, 191, 'title'),
                author: text(input.author, 191, 'author'),
                source_url: text(input.source_url, 2000, 'source_url'),
                license: text(input.license, 2000, 'license'),
                checked_at: text(input.checked_at, 10, 'checked_at')
            };
            // 出典の URL は任意（空は null）。入れたときは http(s) だけ。
            if (patch.source_url && !/^https?:\/\//i.test(patch.source_url)) {
                throw new errors.ValidationError({message: 'source_url must be an http(s) URL.'});
            }
            if (patch.checked_at && !/^\d{4}-\d{2}-\d{2}$/.test(patch.checked_at)) {
                throw new errors.ValidationError({message: 'checked_at must be YYYY-MM-DD.'});
            }
            if (input.credit_required !== undefined) {
                patch.credit_required = input.credit_required === null ? null : Boolean(input.credit_required);
            }
            for (const field of ['seconds', 'lufs']) {
                if (input[field] !== undefined) {
                    const value = input[field] === null ? null : Number(input[field]);
                    if (value !== null && !Number.isFinite(value)) {
                        throw new errors.ValidationError({message: `${field} must be a number.`});
                    }
                    patch[field] = value;
                }
            }
            Object.keys(patch).forEach(key => patch[key] === undefined && delete patch[key]);
            if (!Object.keys(patch).length) {
                throw new errors.ValidationError({message: 'Nothing to save.'});
            }
            const knex = models.Base.knex;
            const existing = await knex(bgm.TABLE).where({asset_id: row.id}).first();
            if (existing) {
                await knex(bgm.TABLE).where({id: existing.id}).update({...patch, updated_at: nowSql()});
            } else {
                await knex(bgm.TABLE).insert({id: ObjectId().toHexString(), asset_id: row.id, ...patch, created_by: row.user_id, created_at: nowSql()});
            }
            const saved = await knex('social_media_assets as a')
                .leftJoin(`${bgm.TABLE} as t`, 't.asset_id', 'a.id')
                .where('a.id', row.id)
                .first('a.id', 'a.storage_url', 'a.original_filename', 'a.display_name', 'a.user_id', 'a.created_at',
                    't.title', 't.author', 't.source_url', 't.license', 't.credit_required', 't.checked_at', 't.seconds', 't.lufs');
            return {data: [toItem(saved)]};
        }
    },

    destroy: {
        statusCode: 204,
        headers: {cacheInvalidate: false},
        options: ['id'],
        permissions: false,
        async query(frame) {
            const row = await loadForChange(frame, frame.options.id);
            // 情報の行は外部キーで一緒に消える。作り終えた動画には混ぜ込んであるので影響しない。
            // S3 のファイルは gallery の destroyAsset と同じく、できれば消す（失敗しても行は消す）。
            try {
                const mediaStore = storage.getStorage('media');
                const key = String(row.storage_key || '').replace(/^\/+/, '').trim();
                if (key && mediaStore && typeof mediaStore.delete === 'function') {
                    const parts = key.split('/');
                    const name = parts.pop();
                    await mediaStore.delete(name, parts.join('/'));
                }
            } catch (err) {
                logging.warn(`[social-bgm] S3 cleanup failed for ${row.id}: ${err?.message || err}`);
            }
            await models.Base.knex('social_media_assets').where({id: row.id}).del();
        }
    }
};
