const ObjectId = require('bson-objectid').default;
const {wherePubliclyReadablePost} = require('./public-post');

// 思い出アルバムの PDF のジョブで、アルバムの口（social-photo-albums.js）と worker の口
// （social-ai-album-jobs.js）が両方使う決まり（front docs/planning/memory-album-plan.md §7・§8）。
// knex を引数で受ける（models を読まない。どちらの口の試験でも同じものを使える）。

const JOBS_TABLE = 'social_ai_album_jobs';
const ALBUMS_TABLE = 'social_photo_albums';
/** 写真の上限（§11 の 8）。冊子 100 枚・1 枚もの 20 枚 */
const ALBUM_PHOTO_LIMITS = {book: 100, poster: 20};
const ACTIVE_STATUSES = ['queued', 'running'];
/** 見られる Post の状態（front の印刷用のページの filter `status:[published,sent]` と同じ） */
const VIEWABLE_POST_STATUSES = ['published', 'sent'];

const isId = value => /^[0-9a-f]{24}$/i.test(String(value || ''));
const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

const parseContent = (text) => {
    try {
        const parsed = JSON.parse(String(text || ''));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
        return null;
    }
};

/** アルバムの content の写真の数と、写真の元の Post の id（重ねない）。 */
const photosOfContent = (text) => {
    const content = parseContent(text);
    const photos = Array.isArray(content?.photos) ? content.photos.filter(photo => photo && typeof photo === 'object') : [];
    const postIds = [...new Set(photos.map(photo => String(photo.postId || '')).filter(isId))];
    return {photoCount: photos.length, postIds};
};

const parsePostIds = (value) => {
    try {
        const ids = JSON.parse(String(value || '[]'));
        return Array.isArray(ids) ? ids.map(String).filter(isId) : [];
    } catch {
        return [];
    }
};

/**
 * アルバムの範囲で、今も見られる Post の id（content に書かれた id を信じない。範囲の外は返さない）。
 * 家族: 同じ家族（posts.group_id）の公開済み。
 * イベント: そのイベントのタグ（posts_tags）が付いた、だれでも読める Post（utils/public-post.js と同じ欄）。
 * それ以外（プロジェクト・範囲の無い行）: 何も返さない（閉じて失敗する。プロジェクトの決まりは PR 6c）。
 *   つまり今は、プロジェクトのアルバムの PDF には写真が入らない（PR 6c まで。pdfJob は 0 件を固める）。
 */
const viewablePostIds = async (knex, album, postIds) => {
    const ids = [...new Set((postIds || []).map(String).filter(isId))];
    if (!ids.length || !album) {
        return new Set();
    }
    const query = knex('posts').whereIn('posts.id', ids).whereIn('posts.status', VIEWABLE_POST_STATUSES);
    if (album.group_id && isId(album.group_id)) {
        query.where('posts.group_id', album.group_id);
    } else if (album.event_tag_id && isId(album.event_tag_id)) {
        // だれでも読める Post（type=post・visibility=public・public_post=true）だけ。非公開グループの Post に
        // event- のタグが付いていても入れない（載せたイベントのアルバムの PDF はだれでも開ける）
        wherePubliclyReadablePost(query, 'posts', VIEWABLE_POST_STATUSES);
        query.whereIn('posts.id', function postsWithEventTag() {
            this.select('post_id').from('posts_tags').where('tag_id', album.event_tag_id);
        });
    } else {
        return new Set();
    }
    return new Set((await query.distinct().pluck('posts.id')).map(String));
};

// 写真・Post 以外で、絞った content に残す欄（front の lib/album/content.ts の AlbumContent）
const CONTENT_FIELDS = ['version', 'template', 'paper', 'look', 'seed', 'title', 'subtitle', 'backCoverText', 'captionAll', 'coverPhotoId'];

/**
 * 印刷用のページに渡す content（JSON の文字）を、見られる Post の写真だけに絞る。
 * 外した Post の id・写真の URL・直した文を返さない（写真の id も `<post id>:<n>` なので、表紙・ページの固定からも外す）。
 * 読めない content は空の写真にする。
 */
const filterContentForPosts = (text, allowedPostIds) => {
    const content = parseContent(text) || {};
    const allowed = new Set([...(allowedPostIds || [])].map(String));
    const photos = (Array.isArray(content.photos) ? content.photos : [])
        .filter(photo => photo && typeof photo === 'object' && allowed.has(String(photo.postId || '')));
    const photoIds = new Set(photos.map(photo => String(photo.id || '')));
    const posts = Object.fromEntries(Object.entries(content.posts && typeof content.posts === 'object' && !Array.isArray(content.posts) ? content.posts : {})
        .filter(([postId]) => allowed.has(postId)));
    const pageOverrides = (Array.isArray(content.pageOverrides) ? content.pageOverrides : [])
        .filter(item => item && typeof item === 'object' && photoIds.has(String(item.startPhotoId || '')))
        .map(item => (Array.isArray(item.photoIds) ? {...item, photoIds: item.photoIds.filter(id => photoIds.has(String(id)))} : item));
    // 知らない欄は返さない（後で content に欄が増えても、外した Post の情報が残らないように）
    const filtered = {photos, posts, pageOverrides};
    for (const field of CONTENT_FIELDS) {
        if (content[field] !== undefined) {
            filtered[field] = content[field];
        }
    }
    if (!photoIds.has(String(content.coverPhotoId || ''))) {
        delete filtered.coverPhotoId;
    }
    return JSON.stringify(filtered);
};

/**
 * アルバムを消すとき（アルバムの口・プロジェクトを消すとき）: ジョブの行を消し、S3 に PDF が
 * あるかもしれないアルバムには片付けのジョブ（action=cleanup）を 1 つ置く。worker が
 * albums/<album_id>/ を消す。host・Ghost は PDF の置き場所の鍵を持たないので、消すのは worker。
 * @param {import('knex').Knex} knex  トランザクションでもよい
 * @param {Array<{id: string, pdf_key?: string|null}>} albums  消すアルバムの行
 */
const enqueueAlbumCleanup = async (knex, albums) => {
    const rows = (albums || []).filter(album => album && isId(album.id));
    if (!rows.length) {
        return 0;
    }
    const ids = rows.map(album => album.id);
    const withJobs = new Set((await knex(JOBS_TABLE).whereIn('album_id', ids).where('action', 'render').distinct().pluck('album_id')).map(String));
    await knex(JOBS_TABLE).whereIn('album_id', ids).del();
    const now = nowSql();
    const cleanups = rows
        .filter(album => album.pdf_key || withJobs.has(String(album.id)))
        .map(album => ({
            id: ObjectId().toHexString(),
            album_id: album.id,
            user_id: null,
            action: 'cleanup',
            status: 'queued',
            progress: 0,
            attempts: 0,
            created_at: now,
            updated_at: now
        }));
    if (cleanups.length) {
        await knex(JOBS_TABLE).insert(cleanups);
    }
    return cleanups.length;
};

/** 印刷の依頼の表（social-album-print-orders.js） */
const PRINT_ORDERS_TABLE = 'social_album_print_orders';

/**
 * 終わっていない（received / printing）印刷の依頼が持つ、そのアルバムの PDF の key。
 * worker は PDF を作り直した後・アルバムを消した後に albums/<id>/ を消すが、これらは残す（印刷する物が変わらないように）。
 * 依頼が終わった（sent / cancelled）PDF は、次に作り直す・消すときに消える。
 */
const openOrderPdfKeys = async (knex, albumId) => {
    if (!isId(albumId)) {
        return [];
    }
    const rows = await knex(PRINT_ORDERS_TABLE)
        .where({album_id: albumId})
        .whereIn('status', ['received', 'printing'])
        .whereNotNull('pdf_key')
        .distinct('pdf_key');
    return rows.map(row => row.pdf_key).filter(Boolean).sort();
};

module.exports = {
    PRINT_ORDERS_TABLE,
    openOrderPdfKeys,
    JOBS_TABLE,
    ALBUMS_TABLE,
    ALBUM_PHOTO_LIMITS,
    ACTIVE_STATUSES,
    isId,
    nowSql,
    parseContent,
    photosOfContent,
    filterContentForPosts,
    parsePostIds,
    viewablePostIds,
    enqueueAlbumCleanup
};
