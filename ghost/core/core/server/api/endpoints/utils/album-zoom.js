const ObjectId = require('bson-objectid').default;
const errors = require('@tryghost/errors');

// 思い出アルバムの「携帯で拡大して見る」（front docs/planning/memory-album-plan.md §13・PR 8）。
// PDF ができたら（album ジョブの complete）、今の deepzoom（social_ai_dzi_jobs）のジョブを自動で作る。
// - source_path は URL でなく `album-pdf:<pdf_key>`。deepzoom worker が自分の AWS の鍵で公開しない bucket から読む
//   （署名つき URL を作らない・DB に残さない）。
// - 行の album_id がアルバム。user_id・group_id は空（だれの一覧にも出ない）。人の手では作れない・触れない
//   （social-ai-dzi-jobs.js の守り）。
// - 今の DZI は「album_id がそのアルバムで、source_path が album-pdf:<今の pdf_key>」の行（多くて 1 つ）。
//   アルバムの行には欄を足さない（正を 2 か所にしない）。
// - 前の DZI（作り直し・アルバムを消した・stale）は status を removing にする。deepzoom worker がタイルを消してから行を消す。
// knex を引数で受ける（models を読まない。どの口の試験でも同じものを使える）。

const DZI_TABLE = 'social_ai_dzi_jobs';
const ALBUM_SOURCE_PREFIX = 'album-pdf:';
const REMOVING = 'removing';
/** Ghost が integration の行に使う持ち主の id（models/base/plugins/user-type.js と同じ決まり） */
const FALLBACK_USER_ID = '1';

const isId = value => /^[0-9a-f]{24}$/i.test(String(value || ''));
const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

/** アルバムの PDF の DZI の source_path */
const albumSourcePath = pdfKey => `${ALBUM_SOURCE_PREFIX}${pdfKey}`;

/** album-pdf: の source_path か（大文字・前の空白も同じに見る。人の作る口で断るため） */
const isAlbumSourcePath = value => String(value || '').trim().toLowerCase().startsWith(ALBUM_SOURCE_PREFIX);

/**
 * そのアルバムの DZI を removing にする（タイルを消す）。すでに removing のものはそのまま。
 * 作っている途中（running）の行も removing にする: その worker の次の progress を Ghost が 409 で断り、
 * lease（claim_expires_at）が切れてから消す worker が取る（作りかけのタイルも消える）。lease は変えない。
 * @returns {Promise<number>} removing にした行の数
 */
const markAlbumZoomRemoving = async (knex, albumIds) => {
    const ids = [...new Set((albumIds || []).map(String).filter(isId))];
    if (!ids.length) {
        return 0;
    }
    return knex(DZI_TABLE)
        .whereIn('album_id', ids)
        .whereNot('status', REMOVING)
        .update({status: REMOVING, updated_at: nowSql()});
};

/** 行の作った人（users を参照する欄）: 頼んだ人・アルバムを作った人のうち、まだいる人。いなければ Ghost の決まりの 1 */
const creatorOf = async (knex, candidates) => {
    const ids = [...new Set((candidates || []).map(String).filter(isId))];
    if (ids.length) {
        const found = await knex('users').whereIn('id', ids).pluck('id');
        const first = ids.find(id => found.map(String).includes(id));
        if (first) {
            return first;
        }
    }
    return FALLBACK_USER_ID;
};

/**
 * PDF ができたときに呼ぶ: 前の DZI を removing にして、今の PDF の DZI を 1 つ作る。
 * @param {import('knex').Knex} knex
 * @param {{album: {id: string, title?: string, owner_id?: string}, pdfKey: string, requesterId?: string|null}} input
 * @returns {Promise<string>} 作った DZI の id
 */
const queueAlbumZoom = async (knex, {album, pdfKey, requesterId = null}) => {
    if (!album || !isId(album.id) || !pdfKey) {
        throw new errors.IncorrectUsageError({message: 'album and pdfKey are required'});
    }
    const createdBy = await creatorOf(knex, [requesterId, album.owner_id]);
    const id = ObjectId().toHexString();
    const now = nowSql();
    // 前の DZI を removing にするのと新しい行を入れるのは一緒に（insert が落ちて「前は消え、新は無い」にしない）
    await knex.transaction(async (trx) => {
        await markAlbumZoomRemoving(trx, [album.id]);
        await trx(DZI_TABLE).insert({
            id,
            user_id: null,
            group_id: null,
            album_id: album.id,
            status: 'queued',
            is_public: false,
            progress: 0,
            source_path: albumSourcePath(pdfKey),
            source_name: 'album.pdf',
            publication_name: String(album.title || '').trim().slice(0, 500) || 'Album',
            edition: '',
            created_at: now,
            created_by: createdBy,
            updated_at: now,
            updated_by: createdBy
        });
    });
    return id;
};

const parsePages = (value) => {
    try {
        const pages = typeof value === 'string' ? JSON.parse(value) : value;
        return Array.isArray(pages) ? pages : [];
    } catch {
        return [];
    }
};

/** 今の PDF の DZI の行（無ければ null） */
const currentZoomRow = async (knex, album) => {
    if (!album || !isId(album.id) || !album.pdf_key) {
        return null;
    }
    return knex(DZI_TABLE)
        .where({album_id: album.id, source_path: albumSourcePath(album.pdf_key)})
        .whereNot('status', REMOVING)
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .first();
};

const ZOOM_STATUS = {queued: 'queued', running: 'running', completed: 'ready', failed: 'failed', canceled: 'failed', cancelled: 'failed'};

/**
 * 画面に返す zoom の形。pages（CloudFront の URL）は withPages のときだけ
 * （アルバムの権限・ready・元の写真が通って pdf_key を返すときだけ）。
 * @returns {{status: string, progress: number, job_id: string|null, page_count: number, pages?: object[]}}
 */
const formatZoom = (row, {withPages = false} = {}) => {
    if (!row) {
        return {status: 'none', progress: 0, job_id: null, page_count: 0};
    }
    const status = ZOOM_STATUS[row.status] || 'failed';
    const pages = status === 'ready' ? parsePages(row.pages) : [];
    const zoom = {status, progress: Number(row.progress) || 0, job_id: row.id, page_count: pages.length};
    if (withPages && status === 'ready') {
        zoom.pages = pages;
    }
    return zoom;
};

/**
 * 一覧の行のうち、今の PDF の DZI ができているアルバムの id（イベントのページのカード用。1 回で引く）。
 * status が ready で pdf_key のある行だけを見る（元の写真の確かめは開くときに /pdf の口がする）。
 */
const zoomReadyAlbumIds = async (knex, albums) => {
    const ready = (albums || []).filter(album => album && isId(album.id) && album.status === 'ready' && album.pdf_key);
    if (!ready.length) {
        return new Set();
    }
    const rows = await knex(DZI_TABLE)
        .whereIn('album_id', ready.map(album => album.id))
        .where('status', 'completed')
        .select('album_id', 'source_path');
    const sources = new Set(rows.map(row => `${row.album_id} ${row.source_path}`));
    return new Set(ready.filter(album => sources.has(`${album.id} ${albumSourcePath(album.pdf_key)}`)).map(album => String(album.id)));
};

module.exports = {
    DZI_TABLE,
    ALBUM_SOURCE_PREFIX,
    REMOVING,
    albumSourcePath,
    isAlbumSourcePath,
    markAlbumZoomRemoving,
    queueAlbumZoom,
    currentZoomRow,
    formatZoom,
    zoomReadyAlbumIds
};
