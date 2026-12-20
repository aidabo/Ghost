// 図解動画の BGM（テナント共通）の決まり。front docs/planning/explainer-bgm-assets-plan.md。
// - 曲は social_media_assets の行（owner_scope 'bgm'、group_id 無し）、情報は social_bgm_tracks。
// - 一覧（テナントの全員）に出す・job で使えるのは、情報の必須の欄がそろった曲だけ。
// - 上げる・直す・消すは Editor 以上。直す・消すは上げた本人とサイトの管理者だけ。

const TABLE = 'social_bgm_tracks';
const OWNER_SCOPE = 'bgm';
// 必須の欄（source_url・seconds・lufs は任意）。出典の URL は民謡・自分の録音・AI で作った曲には無い
// （2026-12-08 のユーザーの決め）。入れるときは http(s) だけ（social-bgm.js の edit）。
const REQUIRED = ['title', 'author', 'license', 'checked_at'];
const CONTENT_TYPES = new Set(['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a']);
const EXTENSIONS = /\.(mp3|m4a)$/i;

/** 曲の大きさの上限（バイト）。env BGM_UPLOAD_MAX_MB（既定 20）。 */
const maxBytes = (env = process.env) => {
    const mb = Number(env.BGM_UPLOAD_MAX_MB);
    return Math.round((Number.isFinite(mb) && mb > 0 ? mb : 20) * 1024 * 1024);
};

/** 情報の必須の欄がそろっているか（credit_required は true / false のどちらか）。 */
const isComplete = track => Boolean(track)
    && REQUIRED.every(field => String(track[field] ?? '').trim() !== '')
    && (track.credit_required === true || track.credit_required === false || track.credit_required === 1 || track.credit_required === 0);

/**
 * job で使える BGM の行（曲の行と情報）。使えなければ null。
 * @param {import('knex').Knex} knex
 * @param {string} assetId
 */
const loadUsableBgm = async (knex, assetId) => {
    if (!/^[a-f0-9]{24}$/.test(String(assetId || ''))) {
        return null;
    }
    const row = await knex('social_media_assets as a')
        .join(`${TABLE} as t`, 't.asset_id', 'a.id')
        .where('a.id', assetId)
        .where('a.owner_scope', OWNER_SCOPE)
        .first('a.id', 'a.storage_key', 'a.storage_url', 'a.asset_type', 'a.original_filename',
            't.title', 't.author', 't.source_url', 't.license', 't.credit_required', 't.checked_at', 't.seconds', 't.lufs');
    return row && isComplete(row) ? row : null;
};

module.exports = {TABLE, OWNER_SCOPE, REQUIRED, CONTENT_TYPES, EXTENSIONS, maxBytes, isComplete, loadUsableBgm};
