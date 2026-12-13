const errors = require('@tryghost/errors');
const ObjectId = require('bson-objectid').default;
const models = require('../../models');
const {isEditorOrAbove, isReceiptTemplateAdmin} = require('./utils/staff-scope');

// 顧客のひな型 Excel の対応表（計画 4.3・段階 4b・10.19）。
// - 1 テナント 1 行（singleton の UNIQUE）。PUT は原子的な upsert で、同時に来ても 1 行のまま
// - ひな型の本体（xlsx）は gallery（social_media_assets）。ここは template_asset_id で指すだけ
// - 見るのは Editor 以上、変えるのは Owner / Administrator / Super Editor（会計の出し方に効くため。Super Editor は 2026-12-05 の決定で可）
// - 戻す（git の雛形に戻す）は DELETE で行を消す。asset は消さない

const TABLE = 'social_receipt_templates';
const MAX_FORMAT_JSON = 100000;

const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

const currentUserId = frame => frame.options?.context?.user || null;

const message = {
    userRequired: 'No login user authentication.',
    adminRequired: 'Only an owner, administrator or super editor can change the receipt template.',
    formatRequired: 'format_json must be a JSON object with a columns array.',
    formatTooLarge: `format_json is larger than ${MAX_FORMAT_JSON} characters.`,
    assetRequired: 'template_asset_id is required (an uploaded .xlsx in the gallery).',
    assetNotFound: 'Template asset not found.',
    assetNotXlsx: 'The template asset must be an .xlsx file.',
    assetNotOwned: 'The template asset must be the .xlsx you uploaded yourself.'
};

const isId = value => /^[0-9a-f]{24}$/i.test(String(value || ''));

/** 見るのは Editor 以上、変えるのは Owner / Administrator / Super Editor。 */
const requireTemplatePermission = async (frame, {write = false} = {}) => {
    const userId = currentUserId(frame);
    if (!userId) {
        throw new errors.NoPermissionError({message: message.userRequired});
    }
    const allowed = write ? await isReceiptTemplateAdmin(userId) : await isEditorOrAbove(userId);
    if (!allowed) {
        throw new errors.NoPermissionError({message: message.adminRequired});
    }
    return userId;
};

/** 対応表は JSON で、columns（配列）を持つこと。細かい形は host が確かめる。 */
const parseFormatJson = (value) => {
    const text = typeof value === 'string' ? value : '';
    if (!text.trim()) {
        throw new errors.ValidationError({message: message.formatRequired});
    }
    if (text.length > MAX_FORMAT_JSON) {
        throw new errors.ValidationError({message: message.formatTooLarge});
    }
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch (err) {
        throw new errors.ValidationError({message: message.formatRequired, err});
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.columns) || parsed.columns.length === 0) {
        throw new errors.ValidationError({message: message.formatRequired});
    }
    return text;
};

const formatTemplate = (row, asset) => (row ? {
    id: row.id,
    format_json: row.format_json,
    template_asset_id: row.template_asset_id || null,
    // 管理画面で ID ではなくファイル名で見せる
    asset_filename: asset?.original_filename || null,
    // ひな型の本体の URL。owner_scope を jichikai_receipt にしたので project gallery
    // からは引けない（2026-12-13）。読む側はここを使う。
    asset_url: asset?.storage_url || null,
    updated_by_user_id: row.updated_by_user_id || null,
    created_at: row.created_at,
    updated_at: row.updated_at
} : null);

const readRow = async () => {
    const knex = models.Base.knex;
    const row = await knex(TABLE).where({singleton: 1}).first();
    if (!row) {
        return null;
    }
    const asset = row.template_asset_id
        ? await knex('social_media_assets').where({id: row.template_asset_id}).first('original_filename', 'storage_url')
        : null;
    return formatTemplate(row, asset);
};

/** @type {import('@tryghost/api-framework').Controller} */
const controller = {
    docName: 'socialreceipttemplates',

    read: {
        headers: {cacheInvalidate: false},
        options: [],
        permissions: false,
        async query(frame) {
            await requireTemplatePermission(frame);
            return readRow();
        }
    },

    edit: {
        headers: {cacheInvalidate: false},
        options: [],
        data: ['format_json', 'template_asset_id'],
        permissions: false,
        async query(frame) {
            const userId = await requireTemplatePermission(frame, {write: true});
            // api-framework は配列で渡す（receipts の add/edit と同じ形）
            const raw = frame.data.socialreceipttemplates;
            const payload = (Array.isArray(raw) ? raw[0] : raw) || {};
            const formatJson = parseFormatJson(payload.format_json);
            const assetId = String(payload.template_asset_id || '').trim();
            if (!isId(assetId)) {
                throw new errors.ValidationError({message: message.assetRequired});
            }
            const knex = models.Base.knex;
            const asset = await knex('social_media_assets').where({id: assetId}).first('id', 'user_id', 'asset_type', 'original_filename');
            if (!asset) {
                throw new errors.NotFoundError({message: message.assetNotFound});
            }
            if (String(asset.asset_type || '') !== 'file' || !/\.xlsx$/i.test(String(asset.original_filename || ''))) {
                throw new errors.ValidationError({message: message.assetNotXlsx});
            }
            // あげた本人の gallery のものだけ（他の人・グループの asset を指させない）
            if (String(asset.user_id || '') !== String(userId)) {
                throw new errors.NoPermissionError({message: message.assetNotOwned});
            }
            const now = nowSql();
            // 初回は作る・2 回目からは 1 行を更新（MySQL と SQLite のどちらも knex が面倒を見る）
            await knex(TABLE)
                .insert({
                    id: ObjectId().toHexString(),
                    singleton: 1,
                    format_json: formatJson,
                    template_asset_id: assetId,
                    updated_by_user_id: userId,
                    created_at: now,
                    updated_at: now
                })
                .onConflict('singleton')
                .merge({
                    format_json: formatJson,
                    template_asset_id: assetId,
                    updated_by_user_id: userId,
                    updated_at: now
                });
            return readRow();
        }
    },

    destroy: {
        headers: {cacheInvalidate: false},
        options: [],
        permissions: false,
        async query(frame) {
            await requireTemplatePermission(frame, {write: true});
            // 行を消すだけで、gallery の asset は消さない（手で掃除する）
            await models.Base.knex(TABLE).where({singleton: 1}).del();
            return {deleted: true};
        }
    }
};

module.exports = controller;
