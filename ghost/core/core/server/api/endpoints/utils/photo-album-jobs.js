const ObjectId = require('bson-objectid').default;
const errors = require('@tryghost/errors');
const {wherePubliclyReadablePost} = require('./public-post');
const projectGallery = require('./project-gallery-scope');
const albumZoom = require('./album-zoom');

// 思い出アルバムの PDF のジョブで、アルバムの口（social-photo-albums.js）と worker の口
// （social-ai-album-jobs.js）が両方使う決まり（front docs/planning/memory-album-plan.md §7・§8）。
// knex を引数で受ける（models を読まない。どちらの口の試験でも同じものを使える）。

const JOBS_TABLE = 'social_ai_album_jobs';
const ALBUMS_TABLE = 'social_photo_albums';
/** 写真の上限（§11 の 8）。冊子 100 枚・1 枚もの 20 枚 */
const ALBUM_PHOTO_LIMITS = {book: 100, poster: 20};
/** カレンダーの型の id（content の template）と、要る写真の数（1 か月 1 枚。front docs/planning/album-calendar-plan.md §5a・§10）。
 * calendar は冊子のカレンダー、calendar-sheet は 1 枚カレンダー（12 か月の表と写真の帯を 1 枚に） */
const CALENDAR_TEMPLATES = new Set(['calendar', 'calendar-sheet']);
const CALENDAR_MIN_PHOTOS = 12;
const ACTIVE_STATUSES = ['queued', 'running'];
/** 見られる Post の状態（front の印刷用のページの filter `status:[published,sent]` と同じ） */
const VIEWABLE_POST_STATUSES = ['published', 'sent'];

const isId = value => /^[0-9a-f]{24}$/i.test(String(value || ''));
const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

/**
 * 写真の出どころ（content の photos[].postId）。memory-album-plan §9「プロジェクトから」（PR 6c）。
 * - Post の写真: Post の id（24 桁）。家族・イベント・プロジェクトの記事の写真。
 * - プロジェクトのギャラリーだけの画像（Post が無い）: `gallery:<social_media_assets の id>`。写真の id も同じ値。
 * front の apps/host/src/lib/album/projectAlbum.ts（GALLERY_SOURCE_PREFIX）と同じ決まり。
 * 前からの content（Post の id だけ）はそのまま読める。
 */
const GALLERY_SOURCE_PREFIX = 'gallery:';
const GALLERY_SOURCE_RE = /^gallery:([0-9a-f]{24})$/i;
/** `gallery:<id>` なら asset の id、そうでなければ null */
const galleryIdOf = (source) => {
    const match = GALLERY_SOURCE_RE.exec(String(source || ''));
    return match ? match[1] : null;
};
const isSourceId = value => isId(value) || Boolean(galleryIdOf(value));

const parseContent = (text) => {
    try {
        const parsed = JSON.parse(String(text || ''));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
        return null;
    }
};

const photosOf = content => (Array.isArray(content?.photos) ? content.photos.filter(photo => photo && typeof photo === 'object') : []);

/**
 * アルバムの content の写真の数と、写真の出どころ（重ねない）。
 * postIds は Post の id だけ、galleryIds はギャラリーの asset の id だけ、sourceIds は両方（`gallery:` 付き）。
 * photoIds は写真の id の並び（content のまま。重ねない・並べ替えない）。
 */
const photosOfContent = (text) => {
    const photos = photosOf(parseContent(text));
    const sourceIds = [...new Set(photos.map(photo => String(photo.postId || '')).filter(isSourceId))];
    const postIds = sourceIds.filter(isId);
    const galleryIds = sourceIds.map(galleryIdOf).filter(Boolean);
    const photoIds = photos.map(photo => String(photo.id ?? ''));
    return {photoCount: photos.length, postIds, galleryIds, sourceIds, photoIds};
};

/** ジョブに固めた出どころ（JSON の配列。Post の id と `gallery:<id>`）。前のジョブは Post の id だけ */
const parseSourceIds = (value) => {
    try {
        const ids = JSON.parse(String(value || '[]'));
        return Array.isArray(ids) ? ids.map(String).filter(isSourceId) : [];
    } catch {
        return [];
    }
};

/**
 * アルバムの範囲で、今も見られる Post の id（content に書かれた id を信じない。範囲の外は返さない）。
 * 家族: 同じ家族（posts.group_id）の公開済み。
 * イベント: そのイベントのタグ（posts_tags）が付いた、だれでも読める Post（utils/public-post.js と同じ欄）。
 *   グループのイベント（タグに group_id）は、そのグループの Post（posts.group_id が同じ・type=post）。
 *   アルバムを見られるのはそのグループを読める人だけ（social-photo-albums.js の canRead）。
 * プロジェクト: プロジェクトに入れた記事（social_ai_project_links の link_type=post）の公開済みで、
 *   グループの無い Post・プロジェクトと同じグループの Post・だれでも読める Post のどれか
 *   （ほかの家族・非公開グループの Post をリンクしても、プロジェクトの人には見せない）。
 * それ以外（範囲の無い行）: 何も返さない（閉じて失敗する）。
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
        // グループの無いイベント: だれでも読める Post（type=post・visibility=public・public_post=true）だけ。非公開グループの
        // Post に event- のタグが付いていても入れない（載せたイベントのアルバムの PDF はだれでも開ける）。
        // グループのイベント: そのグループの Post だけ（アルバムはそのグループを読める人にしか見えない）
        const tag = await knex('tags').where({id: album.event_tag_id}).first('group_id');
        if (tag && tag.group_id) {
            query.where('posts.type', 'post').where('posts.group_id', tag.group_id);
        } else {
            wherePubliclyReadablePost(query, 'posts', VIEWABLE_POST_STATUSES);
        }
        query.whereIn('posts.id', function postsWithEventTag() {
            this.select('post_id').from('posts_tags').where('tag_id', album.event_tag_id);
        });
    } else if (album.project_id && isId(album.project_id)) {
        const project = await knex('social_ai_projects').where({id: album.project_id}).first('id', 'group_id');
        if (!project) {
            return new Set();
        }
        query.where('posts.type', 'post')
            .whereIn('posts.id', function postsLinkedToProject() {
                this.select('link_id').from('social_ai_project_links')
                    .where({project_id: album.project_id, link_type: 'post'});
            })
            .where(function postsTheProjectMayShow() {
                this.whereNull('posts.group_id');
                if (project.group_id) {
                    this.orWhere('posts.group_id', project.group_id);
                }
                this.orWhere(function publiclyReadable() {
                    wherePubliclyReadablePost(this, 'posts', VIEWABLE_POST_STATUSES);
                });
            });
    } else {
        return new Set();
    }
    return new Set((await query.distinct().pluck('posts.id')).map(String));
};

/**
 * プロジェクトの画像。ギャラリーの GET /social/gallery/project がアルバムを作った人（owner_id）に見せる行と同じ決まり
 * （utils/project-gallery-scope.js を共に使う。写さない）:
 * - owner_scope が chart_jobs かジョブの成果物の種類（content_bundles・media_jobs・deepzoom・news_jobs・video_jobs）
 * - 作った人のもの（自分で上げた・自分のジョブ）か、そのプロジェクトのジョブの行（media・content bundle・deep zoom は
 *   上げた人とジョブの人が同じもの）か、消したジョブの行でプロジェクトの印のあるもの
 * - そのプロジェクトのもの（project_id の印か、そのプロジェクトのジョブ）
 * - 画像（asset_type=image）だけ。物件の写真（estate_property_media）は入れない。
 * 家族・イベントのアルバム・範囲の無い行には何も返さない。消した行は返らない（＝もう使えない → stale）。
 * ほかの人が直に上げた画像は、その人の一覧にしか出ないので入れない（作った人が選べなかったもの）。
 */
const viewableGalleryIds = async (knex, album, galleryIds) => {
    const ids = [...new Set((galleryIds || []).map(String).filter(isId))];
    const projectId = album && album.project_id && isId(album.project_id) ? String(album.project_id) : null;
    if (!ids.length || !projectId) {
        return new Set();
    }
    const project = await knex('social_ai_projects').where({id: projectId}).first('id');
    if (!project) {
        return new Set();
    }
    const ownerId = isId(album.owner_id) ? String(album.owner_id) : null;
    const rows = await knex('social_media_assets as sma')
        .whereIn('sma.id', ids)
        .where('sma.asset_type', 'image')
        .where(function projectListingScopes() {
            this.where('sma.owner_scope', 'chart_jobs');
            projectGallery.orWhereJobOwnerScopes.call(this);
        })
        .where(function shownInTheProjectListing() {
            if (ownerId) {
                projectGallery.whereOwnedBy.call(this, ownerId);
            } else {
                this.whereRaw('1 = 0');
            }
            projectGallery.orWhereMadeForProject.call(this, projectId);
        })
        .whereNotExists(function notEstateMedia() {
            this.select(1).from('estate_property_media as epm').whereRaw('epm.media_id = sma.id');
        })
        .where(function inProject() {
            projectGallery.whereInProject.call(this, projectId);
        })
        .distinct()
        .pluck('sma.id');
    return new Set(rows.map(String));
};

/**
 * アルバムの範囲で、今も見られる写真の出どころ（Post の id と `gallery:<id>`）。
 * filterContentForPosts にそのまま渡せる（写真の postId と比べる）。
 */
const viewableSourceIds = async (knex, album, sourceIds) => {
    const sources = [...new Set((sourceIds || []).map(String).filter(isSourceId))];
    const posts = await viewablePostIds(knex, album, sources.filter(isId));
    const gallery = await viewableGalleryIds(knex, album, sources.map(galleryIdOf).filter(Boolean));
    return new Set([...posts, ...[...gallery].map(id => `${GALLERY_SOURCE_PREFIX}${id}`)]);
};

// 写真・Post 以外で、絞った content に残す欄（front の lib/album/content.ts の AlbumContent）。
// calendar はカレンダーの型の年・始まりの月・祝日・記念の日（album-calendar-plan §2。無いと PDF が既定の年になる）
// photoShape は写真の形（丸・ビックバンなど。memory-album-plan §14.3。無いと PDF だけ四角になる）
const CONTENT_FIELDS = ['version', 'template', 'paper', 'look', 'seed', 'title', 'subtitle', 'backCoverText', 'captionAll', 'coverPhotoId', 'calendar', 'photoShape'];

/**
 * 印刷用のページに渡す content（JSON の文字）を、見られる出どころ（Post の id・`gallery:<id>`）の写真だけに絞る。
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
    // 1 枚カレンダーの背景の写真（album-calendar-plan §11.4）も、外した写真なら外す（表紙と同じ。ほかの calendar の欄は残す）
    const calendar = filtered.calendar;
    if (calendar && typeof calendar === 'object' && !Array.isArray(calendar) && calendar.backgroundPhotoId !== undefined && !photoIds.has(String(calendar.backgroundPhotoId || ''))) {
        const {backgroundPhotoId, ...rest} = calendar; // eslint-disable-line no-unused-vars
        filtered.calendar = rest;
    }
    return JSON.stringify(filtered);
};

/**
 * カレンダーの写真が足りない数（album-calendar-plan §5a）。content の template が calendar でなければ 0。
 * 数えるのは content の photos のうち、今も見られる写真の元（viewable。viewableSourceIds の答え）のもの。
 * @param {string} text  content（JSON の文字）
 * @param {Set<string>} viewable  今も見られる写真の元（Post の id・`gallery:<id>`）
 * @returns {number} あと何枚要るか
 */
const calendarShortage = (text, viewable) => {
    const content = parseContent(text);
    if (!CALENDAR_TEMPLATES.has(content?.template)) {
        return 0;
    }
    const allowed = new Set([...(viewable || [])].map(String));
    const count = photosOf(content).filter(photo => allowed.has(String(photo.postId || ''))).length;
    return Math.max(0, CALENDAR_MIN_PHOTOS - count);
};

/**
 * アルバムを消すとき（アルバムの口・プロジェクトを消すとき）: ジョブの行を消し、S3 に PDF が
 * あるかもしれないアルバムには片付けのジョブ（action=cleanup）を 1 つ置く。worker が
 * albums/<album_id>/ を消す。host・Ghost は PDF の置き場所の鍵を持たないので、消すのは worker。
 * そのアルバムの DZI（携帯で拡大して見る。§13）は removing にする（deepzoom worker がタイルを消す）。
 * @param {import('knex').Knex} knex  トランザクションでもよい
 * @param {Array<{id: string, pdf_key?: string|null}>} albums  消すアルバムの行
 */
const enqueueAlbumCleanup = async (knex, albums) => {
    const rows = (albums || []).filter(album => album && isId(album.id));
    if (!rows.length) {
        return 0;
    }
    const ids = rows.map(album => album.id);
    // 携帯で拡大して見る（§13）の DZI のタイルも消す（deepzoom worker が消してから行を消す）
    await albumZoom.markAlbumZoomRemoving(knex, ids);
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

/** removeGroupAlbums の読み直しの上限 */
const GROUP_ALBUM_ROUNDS = 5;

/**
 * グループの行を握る問い合わせを作る（await したときに走る）。MySQL は FOR UPDATE。
 * SQLite には付けない（knex の sqlite3 は FOR UPDATE を知らず警告を出すだけ）。
 * @param {import('knex').Knex} knex  トランザクション
 * @param {string} groupId
 * @returns {import('knex').Knex.QueryBuilder} グループの行の id を読む builder（MySQL では FOR UPDATE 付き）。
 *   トランザクションの中で await すること（外で走らせるとロックがすぐ外れる）
 */
const lockGroupRow = (knex, groupId) => {
    const query = knex('social_groups').where({id: groupId}).first('id');
    // SQLite は書き込みが 1 つずつ（knex の sqlite3 の既定の pool は接続 1 つ・ファイルの書き込みロックも 1 つで、ほかは SQLITE_BUSY）。
    // 同時作成の取りこぼしは removeGroupAlbums の読み直しで閉じる
    return /sqlite/i.test(String(knex.client?.config?.client || '')) ? query : query.forUpdate();
};

/**
 * 家族のグループを消すとき: そのグループのアルバムに片付けを置いて（enqueueAlbumCleanup）、行を消す。
 * social_photo_albums.group_id は外部キー（cascadeDelete）なので、グループの行を消すと片付けなしで消えてしまう
 * （S3 の PDF と DZI のタイルが残る）。グループを消すのと同じトランザクションで、先に呼ぶ。
 * @param {import('knex').Knex} knex  トランザクション
 * @param {string} groupId
 * @returns {Promise<number>} 消したアルバムの数
 */
const removeGroupAlbums = async (knex, groupId) => {
    if (!isId(groupId)) {
        return 0;
    }
    // 先にグループの行を握る。同じ時にアルバムを作る insert は、外部キーの確かめでこの行を待ち、
    // グループが消えた後は失敗する（読んだ後に作られたアルバムを cascade が片付けなしで消さない）
    await lockGroupRow(knex, groupId);
    // 無くなるまで読み直す（SQLite は FOR UPDATE が無いので、最初に読んだ後に増えたアルバムもここで拾う。
    // 最初の書き込みでトランザクションが書き込みロックを持つので、その後の読み直しの間に別の書き込みは入れない）
    let removed = 0;
    // 片付けは GROUP_ALBUM_ROUNDS 回まで。その後にもう 1 回読み、空なら進む
    // 最初の読みで 0 件なら、書き込みロックを持たないまま返る。SQLite では、ここから呼び出し側がグループを消す
    // （最初の書き込み）までの隙間に作られたアルバムは拾えない（MySQL は上の FOR UPDATE で閉じる）。この隙間は受け入れる
    for (let round = 0; round <= GROUP_ALBUM_ROUNDS; round += 1) {
        const albums = await knex(ALBUMS_TABLE).where({group_id: groupId}).select('id', 'pdf_key');
        if (!albums.length) {
            return removed;
        }
        if (round === GROUP_ALBUM_ROUNDS) {
            break;
        }
        await enqueueAlbumCleanup(knex, albums);
        await knex(ALBUMS_TABLE).whereIn('id', albums.map(album => album.id)).del();
        removed += albums.length;
    }
    // 上限まで増え続けた（ふつうは起きない）。cascade で片付けなしに消さないよう、グループを消すのを止める
    throw new errors.ConflictError({message: 'Albums of this group kept changing; try again.'});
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
    CALENDAR_TEMPLATES,
    CALENDAR_MIN_PHOTOS,
    calendarShortage,
    ACTIVE_STATUSES,
    isId,
    nowSql,
    GALLERY_SOURCE_PREFIX,
    galleryIdOf,
    parseContent,
    photosOfContent,
    filterContentForPosts,
    parseSourceIds,
    viewablePostIds,
    viewableGalleryIds,
    viewableSourceIds,
    enqueueAlbumCleanup,
    removeGroupAlbums,
    lockGroupRow,
    GROUP_ALBUM_ROUNDS
};
