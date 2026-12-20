const errors = require('@tryghost/errors');
const ObjectId = require('bson-objectid').default;
const models = require('../../models');
const staffScope = require('./utils/staff-scope');
const albumJobs = require('./utils/photo-album-jobs');
const albumZoom = require('./utils/album-zoom');

// 思い出のアルバム（冊子・1 枚もの）の口。plan: front docs/planning/memory-album-plan.md §8・§9（PR 2）。
// - staff のセッション（context.user）だけ。家族の人も staff の利用者（social-family と同じ）。
// - 範囲は group_id（家族）・event_tag_id（イベントのタグ）・project_id のどれか 1 つ。作った後は変えない。
// - 見られない人には 404（あることを知らせない）。見られるが直せない人には 403。
//   家族: 作る・直す・消すのは作った人だけ（その家族に書ける人）。見るのは作った人と家族の人。
//   イベント: 作るのは Author 以上（Author / Editor と管理できる人。staff-scope の EVENT_ALBUM_MAKER_ROLES。2026-12-13 の決め）。
//     管理できる人は Owner / Administrator / Admin（古い名）/ Super Editor（EVENT_MANAGER_ROLES）。
//     見る・直す・消すは作った人か管理できる人。event_published を変える（作るときに真にするのも）のは管理できる人だけ。
//     載せた（event_published）アルバムはだれでも読める。この口は authAdminApi の後ろなので、
//     ログインなしで読む道は front の host の route が integration の鍵で呼ぶ（PR 6）。user が無くても
//     read・pdf は判定を通し、browse は event_tag_id を付けたときだけ載せたアルバムを返す。
//   グループのイベント（イベントのタグに group_id。公開でないグループだけ。front docs/planning/event-group-plan.md・
//     memory-album-plan §12 の 11b）: 上の決まりに加えて、そのグループを読める人（メンバー。グループの外の
//     スタッフは Administrator / Owner だけ。canAccessGroup）だけが見る・直す・作る。ログインなしの道
//     （browse・read・pdf の user なし）には出さない（一覧は空・read と pdf は 404）。行にグループの欄は持たず、
//     タグの group_id を読む（タグを使ったアルバムがあればタグのグループは変えられない: models/tag.js の groupLocked）。
//   プロジェクト: プロジェクトを見られる人が読む・直せる人が作る・直す（social-ai-projects と同じ判定）。
//     消すのは作った人か管理できる人（EVENT_MANAGER_ROLES）だけ（2026-12-14 の決め）。プロジェクトを直せるだけの人は 403。
// - pdf_key・video_key・状態 rendering / ready / stale は後のジョブが書く。ここからは変えられない。
// - PDF のジョブ（§7 のやり方 B・PR 4）: 作る（pdfJob）は直せる人。PDF を開く前の確かめ（pdf）は見られる人。
//   PDF の写真の元（Post・プロジェクトのギャラリーの画像）が 1 つでも見られなくなっていたら PDF を渡さず、状態を stale にする。
//   写真の元の決まりは utils/photo-album-jobs.js（viewableSourceIds）。プロジェクトのアルバム（PR 6c）は、
//   プロジェクトに入れた記事の写真と、プロジェクトのギャラリーの画像（content では postId が `gallery:<asset id>`）。
//   ジョブの worker の口は social-ai-album-jobs.js。アルバムを消すと、片付けのジョブを置いて worker が PDF を消す。
// - 携帯で拡大して見る（§13・PR 8）: pdf の答えの zoom。pages（CloudFront の URL）は pdf_key を返すとき
//   （権限・ready・元の写真が通ったとき）だけ。stale にしたら DZI を removing（タイルを消す）。browse には zoom_ready。

const TABLE = 'social_photo_albums';
const KINDS = new Set(['book', 'poster']);
// B5（JIS 182×257mm）・A6 は冊子の小さい紙（front の memory-album-plan §14.2）
const PAPERS = new Set(['a4-landscape', 'a4-portrait', 'a5-landscape', 'a5-portrait', 'b5-landscape', 'b5-portrait', 'a6-landscape', 'a6-portrait', 'a3-landscape', 'a3-portrait', 'a2-landscape', 'a2-portrait']);
const CLIENT_STATUS = 'draft';
// イベントのタグは slug が `event-` で始まるもの（2026-12-07 17:44 の決め。front の
// apps/host/src/lib/quickpost/eventTags.ts の EVENT_SLUG_PREFIX・docs/planning/event-page-plan.md §3）。
// 名前は自由（漢字も可・`#` は付けない）。
// 前の形（名前 `#event-…`・slug `hash-event-…`）は互換で残さない決めなので、ここでも受けない。
const EVENT_TAG_PREFIX = 'event-';
const CONTENT_MAX_BYTES = 512 * 1024;
const TEMPLATE_REGEX = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const SCOPE_FIELDS = ['group_id', 'event_tag_id', 'project_id'];
const PDF_LOCALES = new Set(['ja', 'en', 'zh']);

const message = {
    userRequired: 'No login user authentication.',
    notFound: 'Album not found.',
    groupNotFound: 'Family group not found.',
    tagNotFound: 'Event tag not found.',
    projectNotFound: 'Project not found.',
    notEventTag: 'event_tag_id must be a tag whose slug starts with event-.',
    oneScope: 'Give exactly one of group_id, event_tag_id or project_id.',
    noPermission: 'You are not allowed to change this album.',
    eventManagerRequired: 'Only people who manage events can do this.',
    eventAlbumMakerRequired: 'Only staff (Author or above) can make an event album.',
    readOnlyField: field => `${field} cannot be set here.`,
    statusNotEditable: 'status can only be set to draft here.',
    eventPublishedOnlyEvent: 'event_published is only for event albums.',
    tooManyPhotos: (kind, limit) => `A ${kind} album can have up to ${limit} photos.`,
    calendarTooFewPhotos: min => `A calendar album needs at least ${min} photos.`,
    contentInvalid: 'The album content could not be read.'
};

const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const currentUserId = frame => frame.options?.context?.user || null;
const isId = value => /^[0-9a-f]{24}$/i.test(String(value || ''));

const requireUser = (frame) => {
    const userId = currentUserId(frame);
    if (!userId) {
        throw new errors.NoPermissionError({message: message.userRequired});
    }
    return userId;
};

const formatAlbum = row => ({
    id: row.id,
    owner_id: row.owner_id,
    group_id: row.group_id || null,
    event_tag_id: row.event_tag_id || null,
    project_id: row.project_id || null,
    title: row.title,
    kind: row.kind,
    template: row.template,
    paper: row.paper,
    content: row.content,
    pdf_key: row.pdf_key || null,
    video_key: row.video_key || null,
    status: row.status,
    event_published: Boolean(row.event_published),
    created_at: row.created_at,
    updated_at: row.updated_at
});

const findAlbum = async (id) => {
    if (!isId(id)) {
        return null;
    }
    return models.Base.knex(TABLE).where({id}).first();
};

// 1 回の要求の中で、同じ人・同じグループ・同じプロジェクトを何度も読まない（一覧で使う）。
const newCache = () => ({groups: new Map(), projects: new Map(), eventGroups: new Map(), eventManager: null});

const loadGroup = async (cache, groupId) => {
    if (!cache.groups.has(groupId)) {
        // @ts-ignore
        cache.groups.set(groupId, await models.SocialGroup.findOne({id: groupId}));
    }
    return cache.groups.get(groupId);
};

const canAccessGroup = async (cache, groupId, userId, mode) => {
    if (!userId || !groupId) {
        return false;
    }
    const group = await loadGroup(cache, groupId);
    // @ts-ignore
    return Boolean(group && await models.SocialGroup.canAccessGroup(group, userId, mode));
};

const loadProject = async (cache, projectId) => {
    if (!cache.projects.has(projectId)) {
        const row = isId(projectId)
            ? await models.Base.knex('social_ai_projects').where({id: projectId}).first('id', 'user_id', 'group_id', 'status')
            : null;
        cache.projects.set(projectId, row || null);
    }
    return cache.projects.get(projectId);
};

/** イベントのタグのグループ（tags.group_id。無い・タグが無いなら null＝グループの無いイベント） */
const eventGroupOf = async (cache, tagId) => {
    const key = String(tagId || '');
    if (!cache.eventGroups.has(key)) {
        const tag = isId(key) ? await models.Base.knex('tags').where({id: key}).first('group_id') : null;
        cache.eventGroups.set(key, (tag && tag.group_id) || null);
    }
    return cache.eventGroups.get(key);
};

/** グループのイベントなら、そのグループを mode で使えるか。グループの無いイベントは真 */
const canUseEventGroup = async (cache, tagId, userId, mode) => {
    const groupId = await eventGroupOf(cache, tagId);
    return !groupId || canAccessGroup(cache, groupId, userId, mode);
};

const isEventManager = async (cache, userId) => {
    if (cache.eventManager === null) {
        cache.eventManager = await staffScope.isEventManager(userId);
    }
    return cache.eventManager;
};

// プロジェクトを見られるか（プロジェクトの一覧に出る人。social-ai-projects の読む判定）。
const canReadProject = async (userId, project) => Boolean(userId && project && await staffScope.getProjectVisibility(userId, project));

// プロジェクトを直せるか（social-ai-projects の assertCanWriteRow と同じ: 作った人・システム管理者・
// ニュースのプロジェクトなら Super Editor）。
const canWriteProject = async (userId, project) => {
    if (!userId || !project) {
        return false;
    }
    const scope = await staffScope.getStaffScope(userId);
    if (staffScope.canManageAsNewsroomEditor(scope, project)) {
        return true;
    }
    // @ts-ignore
    return Boolean(await models.SocialGroupMember.canEditGroupContent({
        groupId: project.group_id,
        authorId: project.user_id,
        userId
    }));
};

const isOwner = (row, userId) => Boolean(userId) && String(row.owner_id) === String(userId);

const canRead = async (cache, row, userId) => {
    if (row.group_id) {
        return isOwner(row, userId) || canAccessGroup(cache, row.group_id, userId, 'read');
    }
    if (row.event_tag_id) {
        if (!(await canUseEventGroup(cache, row.event_tag_id, userId, 'read'))) {
            return false;
        }
        return Boolean(row.event_published) || isOwner(row, userId) || isEventManager(cache, userId);
    }
    if (row.project_id) {
        return canReadProject(userId, await loadProject(cache, row.project_id));
    }
    return false;
};

const canWrite = async (cache, row, userId) => {
    if (row.group_id) {
        return isOwner(row, userId) && canAccessGroup(cache, row.group_id, userId, 'write');
    }
    if (row.event_tag_id) {
        if (!(await canUseEventGroup(cache, row.event_tag_id, userId, 'write'))) {
            return false;
        }
        return isOwner(row, userId) || isEventManager(cache, userId);
    }
    if (row.project_id) {
        return canWriteProject(userId, await loadProject(cache, row.project_id));
    }
    return false;
};

// 画面に見せるジョブの欄（鍵・worker の欄は出さない）
const formatJob = row => (row ? {
    id: row.id,
    album_id: row.album_id,
    status: row.status,
    progress: Number(row.progress) || 0,
    page_count: row.page_count === null || row.page_count === undefined ? null : Number(row.page_count),
    error: row.error || null,
    created_at: row.created_at,
    finished_at: row.finished_at || null
} : null);

const latestRenderJob = album => models.Base.knex(albumJobs.JOBS_TABLE)
    .where({album_id: album.id, action: 'render'})
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .first();

/**
 * 読む人に返す行。直せる人には content を元のまま（直す画面のため）、直せない人（見るだけの家族の人・
 * 載せたイベントのアルバムを読む人）には、見られる Post の写真だけに絞った content（PDF の worker と同じ決まり）。
 */
/**
 * ログインなし（user なし。host の server が integration の鍵で呼ぶ）に返す形。
 * 匿名の約束: 返すのは載せた（event_published）イベントのアルバムだけで、欄は下のものだけ。
 * pdf_key・video_key（S3 の公開しない key）・owner_id・group_id・project_id は返さない。
 * content は、だれでも読める Post（viewable）の写真だけに絞ったもの。PDF は /pdf の口が確かめてから渡す。
 * （匿名で読めるのはイベントのアルバムだけなので、ギャラリーの画像（プロジェクト）はここに来ない）
 */
const formatPublicAlbum = (row, viewable) => ({
    id: row.id,
    event_tag_id: row.event_tag_id || null,
    event_published: Boolean(row.event_published),
    title: row.title,
    kind: row.kind,
    template: row.template,
    paper: row.paper,
    content: albumJobs.filterContentForPosts(row.content, viewable),
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at
});

/**
 * イベントのアルバムのグループ（ログインした人にだけ返す。front の共有ボタンが group_type で
 * 「グループのメンバーに送る」・?shared=member を選ぶ）。グループの無いイベント・ほかの範囲は null。
 */
const eventGroupFields = async (cache, row) => {
    const groupId = row.event_tag_id ? await eventGroupOf(cache, row.event_tag_id) : null;
    const group = groupId ? await loadGroup(cache, groupId) : null;
    return {event_group_id: groupId, group_type: group ? String(group.get('type') || '') || null : null};
};

const formatAlbumFor = async (cache, row, userId) => {
    if (!userId) {
        const {sourceIds} = albumJobs.photosOfContent(row.content);
        return formatPublicAlbum(row, await albumJobs.viewableSourceIds(models.Base.knex, row, sourceIds));
    }
    const album = {...formatAlbum(row), ...await eventGroupFields(cache, row)};
    if (await canWrite(cache, row, userId)) {
        return album;
    }
    const {sourceIds} = albumJobs.photosOfContent(row.content);
    const viewable = await albumJobs.viewableSourceIds(models.Base.knex, row, sourceIds);
    return {...album, content: albumJobs.filterContentForPosts(row.content, viewable)};
};

/** 直せる行を返す。見られなければ 404・見られるが直せなければ 403。 */
const loadForChange = async (frame) => {
    const userId = requireUser(frame);
    const row = await findAlbum(frame.options.id);
    const cache = newCache();
    if (!row || !(await canRead(cache, row, userId))) {
        throw new errors.NotFoundError({message: message.notFound});
    }
    if (!(await canWrite(cache, row, userId))) {
        throw new errors.NoPermissionError({message: message.noPermission});
    }
    return {row, userId, cache};
};

/**
 * 消せる行を返す。家族・イベントは直せる人（loadForChange と同じ）。
 * プロジェクトは作った人か管理できる人だけ（2026-12-14 の決め）。読む順:
 * 1. プロジェクトを見られない人には 404（あることを知らせない）。管理できる人（Super Editor）でも、
 *    非公開のグループのプロジェクトを見られなければ 404。システム管理者は getProjectVisibility が admin なので通る。
 * 2. 見られる人のうち、作った人か管理できる人だけが消せる。ほか（プロジェクトを直せるだけの人も）は 403。
 */
const loadForDelete = async (frame) => {
    const userId = requireUser(frame);
    const row = await findAlbum(frame.options.id);
    if (!row || !row.project_id) {
        return (await loadForChange(frame)).row;
    }
    const cache = newCache();
    if (!(await canRead(cache, row, userId))) {
        throw new errors.NotFoundError({message: message.notFound});
    }
    if (isOwner(row, userId) || await isEventManager(cache, userId)) {
        return row;
    }
    throw new errors.NoPermissionError({message: message.noPermission});
};

const requiredText = (value, max, field) => {
    const text = String(value ?? '').trim();
    if (!text) {
        throw new errors.ValidationError({message: `${field} is required.`});
    }
    if (text.length > max) {
        throw new errors.ValidationError({message: `${field} is too long.`});
    }
    return text;
};

const contentText = (value) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    if (Buffer.byteLength(String(text || ''), 'utf8') > CONTENT_MAX_BYTES) {
        throw new errors.ValidationError({message: 'content is too large (512 KB max).'});
    }
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch (err) {
        throw new errors.ValidationError({message: 'content must be JSON.'});
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new errors.ValidationError({message: 'content must be a JSON object.'});
    }
    return text;
};

/** 本文の欄を確かめる。`current` は直すときの今の行（作るときは null）。 */
const albumFields = (payload, current) => {
    const fields = {};
    if (!current || 'title' in payload) {
        fields.title = requiredText(payload.title, 191, 'title');
    }
    if (!current || 'kind' in payload) {
        const kind = String(payload.kind ?? (current ? '' : 'book'));
        if (!KINDS.has(kind)) {
            throw new errors.ValidationError({message: 'kind must be book or poster.'});
        }
        fields.kind = kind;
    }
    if (!current || 'template' in payload) {
        const template = String(payload.template ?? '').trim();
        if (!TEMPLATE_REGEX.test(template)) {
            throw new errors.ValidationError({message: 'template must be an id (letters, numbers, - and _, up to 64).'});
        }
        fields.template = template;
    }
    if (!current || 'paper' in payload) {
        const paper = String(payload.paper ?? '');
        if (!PAPERS.has(paper)) {
            throw new errors.ValidationError({message: `paper must be one of ${[...PAPERS].join(', ')}.`});
        }
        fields.paper = paper;
    }
    if (!current || 'content' in payload) {
        fields.content = contentText(payload.content ?? '{}');
    }
    // ジョブが書く欄。送り返された同じ値（読んだ行をそのまま送る）は黙って無視する。
    for (const field of ['pdf_key', 'video_key']) {
        if (field in payload && (payload[field] ?? null) !== (current ? (current[field] ?? null) : null)) {
            throw new errors.ValidationError({message: message.readOnlyField(field)});
        }
    }
    if ('status' in payload && payload.status !== (current ? current.status : undefined)) {
        if (payload.status !== CLIENT_STATUS) {
            throw new errors.ValidationError({message: message.statusNotEditable});
        }
        fields.status = CLIENT_STATUS;
    }
    // 作った後に範囲・作った人は変えない
    if (current) {
        for (const field of ['owner_id', ...SCOPE_FIELDS]) {
            if (field in payload && (payload[field] ?? null) !== (current[field] ?? null)) {
                throw new errors.ValidationError({message: message.readOnlyField(field)});
            }
        }
    }
    return fields;
};

/**
 * カレンダーの型（CALENDAR_TEMPLATES: calendar・calendar-sheet）で、今も見られる写真が CALENDAR_MIN_PHOTOS 枚より少なければ 422（album-calendar-plan §5a・§10）。
 * context は足りない枚数。ほかの型は何もしない。
 * @param {object} album  範囲の欄（group_id・event_tag_id・project_id）と owner_id を持つ行（作るときは作る行の形）
 * @param {string} text  確かめる content（JSON の文字）
 * @param {Set<string>} [viewable]  もう読んだ見られる写真の元（無ければここで読む）
 */
const assertCalendarPhotos = async (album, text, viewable) => {
    if (!albumJobs.CALENDAR_TEMPLATES.has(albumJobs.parseContent(text)?.template)) {
        return;
    }
    const allowed = viewable || await albumJobs.viewableSourceIds(models.Base.knex, album, albumJobs.photosOfContent(text).sourceIds);
    const missing = albumJobs.calendarShortage(text, allowed);
    if (missing > 0) {
        throw new errors.ValidationError({message: message.calendarTooFewPhotos(albumJobs.CALENDAR_MIN_PHOTOS), context: missing});
    }
};

/**
 * 直すときに写真の数を確かめ直すか。content を送ってきて、前の content と比べて型（template）か
 * 写真の並び（写真の id と元 postId の組）が変わったときだけ。id の無い写真が 1 枚でもあれば、変わったものとする
 * （同じ写真か見分けられない）。名前だけ保存（front の renameOnly は保存済みの content の題名だけを替えて送る）・
 * 文字や形の選び直しでは確かめない（前に保存した 11 枚のカレンダーの名前を変えられるように）。
 */
const photoKeys = (text) => {
    const photos = albumJobs.parseContent(text)?.photos;
    return (Array.isArray(photos) ? photos.filter(photo => photo && typeof photo === 'object') : [])
        .map(photo => ({id: String(photo.id ?? ''), postId: String(photo.postId ?? '')}));
};

const photosOrTemplateChanged = (before, after) => {
    if (albumJobs.parseContent(before)?.template !== albumJobs.parseContent(after)?.template) {
        return true;
    }
    const a = photoKeys(before);
    const b = photoKeys(after);
    if (b.some(photo => !photo.id)) {
        return true;
    }
    return a.length !== b.length || a.some((photo, i) => photo.id !== b[i].id || photo.postId !== b[i].postId);
};

/** event_published の値（真偽だけ）。 */
const eventPublishedValue = (value) => {
    if (typeof value !== 'boolean') {
        throw new errors.ValidationError({message: 'event_published must be true or false.'});
    }
    return value;
};

/** 作るときの範囲（ちょうど 1 つ）を確かめる。 */
const resolveScope = async (payload, userId, cache) => {
    const given = SCOPE_FIELDS.filter(field => payload[field] !== undefined && payload[field] !== null && payload[field] !== '');
    if (given.length !== 1) {
        throw new errors.ValidationError({message: message.oneScope});
    }
    const field = given[0];
    const id = String(payload[field]).trim();
    if (!isId(id)) {
        throw new errors.ValidationError({message: `${field} must be an id.`});
    }
    if (field === 'group_id') {
        const group = await loadGroup(cache, id);
        // 家族のグループで、その家族に書ける人だけ。ほかは 404（あることを知らせない）
        if (!group || group.get('type') !== 'family' || !(await canAccessGroup(cache, id, userId, 'write'))) {
            throw new errors.NotFoundError({message: message.groupNotFound});
        }
    } else if (field === 'event_tag_id') {
        // 作れるのは Author 以上（載せるのは管理できる人だけ。add の event_published で確かめる）
        if (!(await staffScope.canMakeEventAlbum(userId))) {
            throw new errors.NoPermissionError({message: message.eventAlbumMakerRequired});
        }
        const tag = await models.Base.knex('tags').where({id}).first('id', 'slug', 'group_id');
        // グループのイベントは、そのグループに書ける人だけ（ほかには、あることを知らせない）
        if (!tag || (tag.group_id && !(await canAccessGroup(cache, tag.group_id, userId, 'write')))) {
            throw new errors.NotFoundError({message: message.tagNotFound});
        }
        if (!String(tag.slug || '').startsWith(EVENT_TAG_PREFIX)) {
            throw new errors.ValidationError({message: message.notEventTag});
        }
    } else {
        const project = await loadProject(cache, id);
        if (!project || !(await canReadProject(userId, project))) {
            throw new errors.NotFoundError({message: message.projectNotFound});
        }
        if (!(await canWriteProject(userId, project))) {
            throw new errors.NoPermissionError({message: message.noPermission});
        }
    }
    return {group_id: null, event_tag_id: null, project_id: null, [field]: id};
};

const browseLimit = (value) => {
    const parsed = Number.parseInt(value, 10);
    return Number.isNaN(parsed) || parsed <= 0 ? 50 : Math.min(parsed, 200);
};

/**
 * ログインなし（host の server が integration の鍵で呼ぶ。イベントのページの EventAlbumCard）の一覧。
 * event_tag_id だけを付けたときに、そのイベントの載せた（event_published）アルバムだけ。ほかは今までどおり NoPermission。
 * 返す形は formatPublicAlbum（匿名の約束。内部の key・作った人は返さない）。
 */
const browsePublishedEvent = async (frame) => {
    const options = frame.options || {};
    const eventTagId = String(options.event_tag_id || '').trim();
    if (!eventTagId || SCOPE_FIELDS.some(field => field !== 'event_tag_id' && String(options[field] || '').trim())) {
        throw new errors.NoPermissionError({message: message.userRequired});
    }
    if (!isId(eventTagId)) {
        throw new errors.ValidationError({message: 'event_tag_id must be an id.'});
    }
    // グループのイベントのアルバムは、ログインなしには出さない（メンバーはクッキーの道で読む）
    if (await eventGroupOf(newCache(), eventTagId)) {
        return {data: [], meta: {count: 0}};
    }
    const rows = await models.Base.knex(TABLE)
        .where({event_tag_id: eventTagId, event_published: true})
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(browseLimit(options.limit));
    // どの行も同じイベントのタグなので、だれでも読める Post は 1 回で引く
    const allPostIds = [...new Set(rows.flatMap(row => albumJobs.photosOfContent(row.content).postIds))];
    const viewable = await albumJobs.viewablePostIds(models.Base.knex, {event_tag_id: eventTagId}, allPostIds);
    const zoomReady = await albumZoom.zoomReadyAlbumIds(models.Base.knex, rows);
    const data = rows.map(row => ({...formatPublicAlbum(row, viewable), zoom_ready: zoomReady.has(String(row.id))}));
    return {data, meta: {count: data.length}};
};

/** @type {import('@tryghost/api-framework').Controller} */
const controller = {
    docName: 'socialphotoalbums',

    browse: {
        headers: {cacheInvalidate: false},
        options: ['group_id', 'event_tag_id', 'project_id', 'limit'],
        permissions: false,
        async query(frame) {
            const userId = currentUserId(frame);
            if (!userId) {
                return browsePublishedEvent(frame);
            }
            const knex = models.Base.knex;
            const cache = newCache();
            const query = knex(TABLE);
            for (const field of SCOPE_FIELDS) {
                const value = String(frame.options?.[field] || '').trim();
                if (value) {
                    if (!isId(value)) {
                        throw new errors.ValidationError({message: `${field} must be an id.`});
                    }
                    query.where(field, value);
                }
            }

            // 先に SQL で候補を絞り（自分の・入っている家族の・載せたイベントの・プロジェクトの）、
            // 1 行ずつ read と同じ判定で確かめる。判定は canRead の 1 か所だけ。
            const isAdmin = await staffScope.isOwnerOrAdmin(userId);
            const manager = await isEventManager(cache, userId);
            const memberGroupIds = isAdmin ? [] : await knex('social_group_members')
                .where({user_id: userId})
                .whereNot('status', 'disabled')
                .pluck('group_id');
            query.where(function whereCandidates() {
                this.where('owner_id', userId)
                    .orWhereNotNull('project_id');
                if (isAdmin) {
                    this.orWhereNotNull('group_id');
                } else if (memberGroupIds.length) {
                    this.orWhereIn('group_id', memberGroupIds);
                }
                if (manager) {
                    this.orWhereNotNull('event_tag_id');
                } else {
                    this.orWhere(function wherePublishedEvent() {
                        this.whereNotNull('event_tag_id').where('event_published', true);
                    });
                }
            });

            const limit = browseLimit(frame.options?.limit);

            const rows = await query.orderBy('created_at', 'desc').orderBy('id', 'desc');
            const shown = [];
            for (const row of rows) {
                if (shown.length >= limit) {
                    break;
                }
                if (await canRead(cache, row, userId)) {
                    shown.push(row);
                }
            }
            const zoomReady = await albumZoom.zoomReadyAlbumIds(knex, shown);
            const data = [];
            for (const row of shown) {
                data.push({...await formatAlbumFor(cache, row, userId), zoom_ready: zoomReady.has(String(row.id))});
            }
            return {data, meta: {count: data.length}};
        }
    },

    read: {
        headers: {cacheInvalidate: false},
        options: [],
        data: ['id'],
        permissions: false,
        async query(frame) {
            // 載せたイベントのアルバムは user が無くても読める（ログインなしの道は host の route。上の説明）
            const userId = currentUserId(frame);
            const row = await findAlbum(frame.data.id);
            const cache = newCache();
            if (!row || !(await canRead(cache, row, userId))) {
                throw new errors.NotFoundError({message: message.notFound});
            }
            return formatAlbumFor(cache, row, userId);
        }
    },

    add: {
        statusCode: 201,
        headers: {cacheInvalidate: false},
        options: [],
        permissions: false,
        async query(frame) {
            const userId = requireUser(frame);
            const knex = models.Base.knex;
            const payload = frame.data.socialphotoalbums?.[0] || {};
            const cache = newCache();
            const scope = await resolveScope(payload, userId, cache);
            const fields = albumFields(payload, null);
            await assertCalendarPhotos({...scope, owner_id: userId}, fields.content);
            let eventPublished = false;
            if ('event_published' in payload) {
                eventPublished = eventPublishedValue(payload.event_published);
                if (eventPublished && !scope.event_tag_id) {
                    throw new errors.ValidationError({message: message.eventPublishedOnlyEvent});
                }
                if (eventPublished && !(await isEventManager(cache, userId))) {
                    throw new errors.NoPermissionError({message: message.eventManagerRequired});
                }
            }
            const id = ObjectId().toHexString();
            const now = nowSql();
            await knex(TABLE).insert({
                id,
                owner_id: userId,
                ...scope,
                ...fields,
                status: CLIENT_STATUS,
                event_published: eventPublished,
                pdf_key: null,
                video_key: null,
                created_at: now,
                updated_at: now
            });
            return formatAlbum(await knex(TABLE).where({id}).first());
        }
    },

    edit: {
        headers: {cacheInvalidate: false},
        // PUT は本文があるので、URL の :id は options で受ける（frame.data は本文に置き換わる）
        options: ['id'],
        permissions: false,
        async query(frame) {
            const {row, userId, cache} = await loadForChange(frame);
            const knex = models.Base.knex;
            const payload = frame.data.socialphotoalbums?.[0] || {};
            const update = albumFields(payload, row);
            if ('content' in update && photosOrTemplateChanged(row.content, update.content)) {
                await assertCalendarPhotos(row, update.content);
            }
            if ('event_published' in payload) {
                const value = eventPublishedValue(payload.event_published);
                if (value !== Boolean(row.event_published)) {
                    if (!row.event_tag_id) {
                        throw new errors.ValidationError({message: message.eventPublishedOnlyEvent});
                    }
                    if (!(await isEventManager(cache, userId))) {
                        throw new errors.NoPermissionError({message: message.eventManagerRequired});
                    }
                    update.event_published = value;
                }
            }
            if (Object.keys(update).length === 0) {
                return formatAlbum(row);
            }
            update.updated_at = nowSql();
            await knex(TABLE).where({id: row.id}).update(update);
            const latest = await knex(TABLE).where({id: row.id}).first();
            if (!latest) {
                throw new errors.NotFoundError({message: message.notFound});
            }
            return formatAlbum(latest);
        }
    },

    // PDF を作る（ジョブを置く）。作っている途中なら、そのジョブを返す（2 本作らない）。
    pdfJob: {
        statusCode: 201,
        headers: {cacheInvalidate: false},
        options: ['id'],
        permissions: false,
        async query(frame) {
            const {row, userId} = await loadForChange(frame);
            const knex = models.Base.knex;
            const payload = frame.data?.socialphotoalbums?.[0] || frame.data || {};
            if (!albumJobs.parseContent(row.content)) {
                throw new errors.ValidationError({message: message.contentInvalid});
            }
            const {photoCount, sourceIds} = albumJobs.photosOfContent(row.content);
            const limit = albumJobs.ALBUM_PHOTO_LIMITS[row.kind] || albumJobs.ALBUM_PHOTO_LIMITS.book;
            if (photoCount > limit) {
                throw new errors.ValidationError({message: message.tooManyPhotos(row.kind, limit)});
            }
            // 今も見られる写真の元（Post・ギャラリーの画像）だけを固める（印刷用のページはこの中だけを読む。見られない写真は外れる）
            const viewable = await albumJobs.viewableSourceIds(knex, row, sourceIds);
            const frozen = sourceIds.filter(id => viewable.has(id));
            // カレンダーは今も見られる写真が 12 枚から（見られない写真は印刷用のページで外れ、月が欠ける）
            await assertCalendarPhotos(row, row.content, viewable);
            const job = await knex.transaction(async (trx) => {
                // 同時に押されても 1 つだけ作る: アルバムの行を押さえてから、動いているジョブを確かめる
                // （MySQL の既定の分離では、押さえないと 2 つの要求が両方「無い」と見て両方作る）
                const locked = await trx(TABLE).where({id: row.id}).forUpdate().first('id');
                if (!locked) {
                    throw new errors.NotFoundError({message: message.notFound});
                }
                const active = await trx(albumJobs.JOBS_TABLE)
                    .where({album_id: row.id, action: 'render'})
                    .whereIn('status', albumJobs.ACTIVE_STATUSES)
                    .orderBy('created_at', 'desc')
                    .first();
                if (active) {
                    return active;
                }
                const id = ObjectId().toHexString();
                const now = nowSql();
                await trx(albumJobs.JOBS_TABLE).insert({
                    id,
                    album_id: row.id,
                    user_id: userId,
                    action: 'render',
                    status: 'queued',
                    paper: row.paper,
                    locale: PDF_LOCALES.has(String(payload.locale || '')) ? String(payload.locale) : null,
                    post_ids: JSON.stringify(frozen),
                    progress: 0,
                    attempts: 0,
                    created_at: now,
                    updated_at: now
                });
                await trx(TABLE).where({id: row.id}).update({status: 'rendering', updated_at: now});
                return trx(albumJobs.JOBS_TABLE).where({id}).first();
            });
            return formatJob(job);
        }
    },

    // PDF を開く前の確かめ（host の /api/album/<id>/pdf が呼ぶ）。見られる人だけ。
    // ready で pdf_key があり、PDF の写真の元の Post がみな今も見られるときだけ pdf_key を返す。
    pdf: {
        headers: {cacheInvalidate: false},
        options: [],
        data: ['id'],
        permissions: false,
        async query(frame) {
            const userId = currentUserId(frame);
            const knex = models.Base.knex;
            const cache = newCache();
            const row = await findAlbum(frame.data.id);
            if (!row || !(await canRead(cache, row, userId))) {
                throw new errors.NotFoundError({message: message.notFound});
            }
            const job = await latestRenderJob(row);
            let status = row.status;
            let pdfKey = null;
            if (status === 'ready' && row.pdf_key) {
                // PDF を作ったジョブが固めた写真の元（無ければ今の content の写真の元）
                const made = await knex(albumJobs.JOBS_TABLE).where({album_id: row.id, pdf_key: row.pdf_key}).first();
                const sourceIds = made ? albumJobs.parseSourceIds(made.post_ids) : albumJobs.photosOfContent(row.content).sourceIds;
                const viewable = await albumJobs.viewableSourceIds(knex, row, sourceIds);
                if (sourceIds.every(id => viewable.has(id))) {
                    pdfKey = row.pdf_key;
                } else {
                    status = 'stale';
                    const changed = await knex(TABLE).where({id: row.id, status: 'ready'}).update({status: 'stale', updated_at: nowSql()});
                    if (changed) {
                        // 見られなくなった写真のタイルを CloudFront に残さない（作り直すと新しい DZI ができる）
                        await albumZoom.markAlbumZoomRemoving(knex, [row.id]);
                    }
                }
            }
            // 携帯で拡大して見る（§13）。URL（pages）は PDF を開ける人・時だけ
            // PDF を開けない間（作り直し中・stale）は、pages を返せないので ready とも言わない（none）
            const zoom = pdfKey
                ? albumZoom.formatZoom(await albumZoom.currentZoomRow(knex, row), {withPages: true})
                : albumZoom.formatZoom(null);
            return {
                album_id: row.id,
                title: row.title,
                status,
                pdf_key: pdfKey,
                can_make: Boolean(userId) && await canWrite(cache, row, userId),
                // 印刷の依頼（郵送）を頼めるのは作った人だけ（PR 5。2026-12-13 の決め）
                can_order: isOwner(row, userId),
                job: formatJob(job),
                zoom
            };
        }
    },

    destroy: {
        statusCode: 204,
        headers: {cacheInvalidate: false},
        options: ['id'],
        permissions: false,
        async query(frame) {
            const row = await loadForDelete(frame);
            // PDF（albums/<id>/）は worker が消す（片付けのジョブを置く）。記念の動画（video_key）は §10 の PR で足す。
            await models.Base.knex.transaction(async (trx) => {
                await albumJobs.enqueueAlbumCleanup(trx, [row]);
                await trx(TABLE).where({id: row.id}).del();
            });
        }
    }
};

module.exports = controller;
