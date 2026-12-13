const ObjectId = require('bson-objectid').default;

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
 * イベント: そのイベントのタグ（posts_tags）が付いた公開済みで、visibility が public。
 * それ以外（プロジェクト・範囲の無い行）: 何も返さない（閉じて失敗する。プロジェクトの決まりは PR 6c）。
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
        query.where('posts.visibility', 'public')
            .whereIn('posts.id', function postsWithEventTag() {
                this.select('post_id').from('posts_tags').where('tag_id', album.event_tag_id);
            });
    } else {
        return new Set();
    }
    return new Set((await query.distinct().pluck('posts.id')).map(String));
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

module.exports = {
    JOBS_TABLE,
    ALBUMS_TABLE,
    ALBUM_PHOTO_LIMITS,
    ACTIVE_STATUSES,
    isId,
    nowSql,
    parseContent,
    photosOfContent,
    parsePostIds,
    viewablePostIds,
    enqueueAlbumCleanup
};
