const assert = require('assert/strict');
const knex = require('knex');
const commands = require('../../../../../core/server/data/schema/commands');
const schema = require('../../../../../core/server/data/schema/schema');
const albumJobs = require('../../../../../core/server/api/endpoints/utils/photo-album-jobs');

// アルバムの範囲で「今も見られる Post」を決める（memory-album-plan §7・§8）。
// 範囲の外の Post の id を content に書かれても読ませない（IDOR を閉じる）。
const FAMILY = 'bbbbbbbbbbbbbbbbbbbbbbb1';
const OTHER_FAMILY = 'bbbbbbbbbbbbbbbbbbbbbbb2';
const EVENT_TAG = 'eeeeeeeeeeeeeeeeeeeeeee1';
const OTHER_TAG = 'eeeeeeeeeeeeeeeeeeeeeee2';
const FAMILY_EVENT_TAG = 'eeeeeeeeeeeeeeeeeeeeeee3'; // グループのイベント（tags.group_id = FAMILY）
const PROJECT = 'ccccccccccccccccccccccc1';
const P_FAMILY = 'dddddddddddddddddddddd01';
const P_OTHER_FAMILY = 'dddddddddddddddddddddd02';
const P_EVENT_PUBLIC = 'dddddddddddddddddddddd03';
const P_EVENT_MEMBERS = 'dddddddddddddddddddddd04';
const P_PUBLIC_NO_TAG = 'dddddddddddddddddddddd05';
const P_PUBLIC_OTHER_TAG = 'dddddddddddddddddddddd06';
const P_EVENT_PRIVATE_GROUP = 'dddddddddddddddddddddd07'; // 家族の Post に event- のタグ（public_post=false）
const P_EVENT_PAGE = 'dddddddddddddddddddddd08'; // ページ（type=page）
const ALL = [P_FAMILY, P_OTHER_FAMILY, P_EVENT_PUBLIC, P_EVENT_MEMBERS, P_PUBLIC_NO_TAG, P_PUBLIC_OTHER_TAG, P_EVENT_PRIVATE_GROUP, P_EVENT_PAGE];

describe('photo-album-jobs: viewablePostIds', function () {
    let db;

    before(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const table of ['tags', 'posts', 'posts_tags', 'social_ai_projects', 'social_ai_project_links']) {
            const columns = Object.fromEntries(Object.entries(schema[table])
                .map(([key, value]) => [key, value && value.references ? {...value, references: undefined, cascadeDelete: undefined, setNullDelete: undefined} : value]));
            await commands.createTable(table, db, columns);
        }
        const now = '2026-12-13 00:00:00';
        const post = (id, extra) => ({id, uuid: `00000000-0000-4000-8000-0000000000${id.slice(-2)}`, title: id, slug: id, status: 'published', visibility: 'public', type: 'post', group_id: null, public_post: true, created_at: now, created_by: 'u', email_recipient_filter: 'all', show_title_and_feature_image: true, ...extra});
        await db('posts').insert([
            post(P_FAMILY, {group_id: FAMILY, visibility: 'members'}),
            post(P_OTHER_FAMILY, {group_id: OTHER_FAMILY, visibility: 'members'}),
            post(P_EVENT_PUBLIC),
            post(P_EVENT_MEMBERS, {visibility: 'members'}),
            post(P_PUBLIC_NO_TAG),
            post(P_PUBLIC_OTHER_TAG),
            post(P_EVENT_PRIVATE_GROUP, {group_id: FAMILY, public_post: false}),
            post(P_EVENT_PAGE, {type: 'page'})
        ]);
        const tag = (n, postId, tagId) => ({id: `fffffffffffffffffffffff${n}`, post_id: postId, tag_id: tagId, sort_order: 0});
        await db('social_ai_projects').insert({id: PROJECT, name: 'p', status: 'draft', created_at: now, created_by: 'u', updated_at: now, updated_by: 'u'});
        await db('tags').insert([
            {id: EVENT_TAG, name: 'e', slug: 'event-e', visibility: 'public', created_at: now, created_by: 'u'},
            {id: FAMILY_EVENT_TAG, name: 'f', slug: 'event-f', visibility: 'public', group_id: FAMILY, created_at: now, created_by: 'u'}
        ]);
        await db('posts_tags').insert([tag(1, P_EVENT_PUBLIC, EVENT_TAG), tag(2, P_EVENT_MEMBERS, EVENT_TAG), tag(3, P_PUBLIC_OTHER_TAG, OTHER_TAG), tag(4, P_EVENT_PRIVATE_GROUP, EVENT_TAG), tag(5, P_EVENT_PAGE, EVENT_TAG),
            tag(6, P_FAMILY, FAMILY_EVENT_TAG), tag(7, P_OTHER_FAMILY, FAMILY_EVENT_TAG), tag(8, P_PUBLIC_NO_TAG, FAMILY_EVENT_TAG)]);
    });

    after(async function () {
        await db.destroy();
    });

    const ids = async album => [...await albumJobs.viewablePostIds(db, album, ALL)].sort();

    it('家族: 同じ家族の Post だけ', async function () {
        // 家族のアルバムでは、家族の Post（非公開グループ・イベントのタグ付きも）は読める
        assert.deepEqual(await ids({group_id: FAMILY}), [P_FAMILY, P_EVENT_PRIVATE_GROUP]);
    });

    it('イベント: そのイベントのタグが付いただれでも読める Post だけ（タグの無い・別のタグ・非公開グループの Post・ページは入れない）', async function () {
        assert.deepEqual(await ids({event_tag_id: EVENT_TAG}), [P_EVENT_PUBLIC]);
    });

    it('グループのイベント: そのイベントのタグが付いた、そのグループの Post だけ（だれでも読める Post・ほかのグループの Post は入れない）', async function () {
        assert.deepEqual(await ids({event_tag_id: FAMILY_EVENT_TAG}), [P_FAMILY]);
    });

    it('範囲の無いアルバム（壊れた行）・無いプロジェクトは何も読ませない', async function () {
        assert.deepEqual(await ids({}), []);
        assert.deepEqual(await ids({project_id: 'ccccccccccccccccccccccc9'}), []);
    });

    it('プロジェクト: リンクが無ければ何も読ませない', async function () {
        assert.deepEqual(await ids({project_id: PROJECT}), []);
    });
});

// プロジェクトのアルバム（memory-album-plan §9「プロジェクトから」・PR 6c）の写真の元:
// プロジェクトに入れた記事（link_type=post）と、プロジェクトのギャラリーの画像（`gallery:<asset id>`）。
describe('photo-album-jobs: プロジェクトのアルバムの写真の元', function () {
    let db;
    const PROJ = 'ccccccccccccccccccccccc1';
    const PROJ_FAMILY = 'ccccccccccccccccccccccc2'; // FAMILY のグループのプロジェクト
    const OTHER_PROJ = 'ccccccccccccccccccccccc3';
    const P_NO_GROUP = 'dddddddddddddddddddddd11'; // グループの無い Post（リンクあり）
    const P_DRAFT = 'dddddddddddddddddddddd12'; // 下書き（リンクあり）
    const P_FAMILY_LINKED = 'dddddddddddddddddddddd13'; // FAMILY の Post（リンクあり）
    const P_NOT_LINKED = 'dddddddddddddddddddddd14'; // リンクなし
    const P_PUBLIC_GROUP = 'dddddddddddddddddddddd15'; // ほかのグループのだれでも読める Post（リンクあり）
    const P_PAGE = 'dddddddddddddddddddddd16'; // ページ（リンクあり）
    const G_DIRECT = 'aaaaaaaaaaaaaaaaaaaaab01'; // project_id の付いた画像
    const G_JOB = 'aaaaaaaaaaaaaaaaaaaaab02'; // プロジェクトの chart ジョブの画像
    const G_VIDEO = 'aaaaaaaaaaaaaaaaaaaaab03'; // project_id の付いたビデオ
    const G_OTHER = 'aaaaaaaaaaaaaaaaaaaaab04'; // ほかのプロジェクトの画像
    const G_ESTATE = 'aaaaaaaaaaaaaaaaaaaaab05'; // 物件の写真
    const G_DZI = 'aaaaaaaaaaaaaaaaaaaaab06'; // プロジェクトの deep zoom ジョブの画像
    const CHART_JOB = 'aaaaaaaaaaaaaaaaaaaaac01';
    const ALBUM_OWNER = 'aaaaaaaaaaaaaaaaaaaaaaf1'; // アルバムを作った人（直に上げた画像の持ち主）
    const DZI_JOB = 'aaaaaaaaaaaaaaaaaaaaac02';
    const POSTS = [P_NO_GROUP, P_DRAFT, P_FAMILY_LINKED, P_NOT_LINKED, P_PUBLIC_GROUP, P_PAGE, P_FAMILY];
    const GALLERY = [G_DIRECT, G_JOB, G_VIDEO, G_OTHER, G_ESTATE, G_DZI];

    before(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        const tables = ['posts', 'posts_tags', 'social_ai_projects', 'social_ai_project_links', 'social_media_assets', 'estate_property_media',
            'social_ai_chart_jobs', 'social_ai_content_bundle_jobs', 'social_ai_media_jobs', 'social_ai_news_jobs', 'social_ai_video_jobs', 'social_ai_dzi_job_projects', 'social_ai_dzi_jobs'];
        for (const table of tables) {
            const columns = Object.fromEntries(Object.entries(schema[table])
                .map(([key, value]) => [key, value && value.references ? {...value, references: undefined, cascadeDelete: undefined, setNullDelete: undefined} : value]));
            await commands.createTable(table, db, columns);
        }
        const now = '2026-12-13 00:00:00';
        const post = (id, extra) => ({id, uuid: `00000000-0000-4000-8000-0000000001${id.slice(-2)}`, title: id, slug: id, status: 'published', visibility: 'members', type: 'post', group_id: null, public_post: true, created_at: now, created_by: 'u', email_recipient_filter: 'all', show_title_and_feature_image: true, ...extra});
        await db('posts').insert([
            post(P_NO_GROUP),
            post(P_DRAFT, {status: 'draft'}),
            post(P_FAMILY_LINKED, {group_id: FAMILY, public_post: false}),
            post(P_NOT_LINKED),
            post(P_PUBLIC_GROUP, {group_id: OTHER_FAMILY, visibility: 'public', public_post: true}),
            post(P_PAGE, {type: 'page'}),
            post(P_FAMILY, {group_id: OTHER_FAMILY, public_post: false})
        ]);
        const proj = (id, groupId) => ({id, name: id, status: 'draft', user_id: 'u', group_id: groupId, created_at: now, created_by: 'u', updated_at: now, updated_by: 'u'});
        await db('social_ai_projects').insert([proj(PROJ, null), proj(PROJ_FAMILY, FAMILY), proj(OTHER_PROJ, null)]);
        let n = 0;
        const link = (projectId, linkId, type = 'post') => ({id: `fffffffffffffffffffff${String(n += 1).padStart(3, '0')}`, project_id: projectId, link_type: type, link_id: linkId, created_at: now});
        await db('social_ai_project_links').insert([
            ...[P_NO_GROUP, P_DRAFT, P_FAMILY_LINKED, P_PUBLIC_GROUP, P_PAGE, P_FAMILY].map(id => link(PROJ, id)),
            ...[P_NO_GROUP, P_FAMILY_LINKED, P_FAMILY].map(id => link(PROJ_FAMILY, id)),
            link(PROJ, P_NOT_LINKED, 'stackpage')
        ]);
        const asset = (id, extra) => ({id, storage_key: `k/${id}`, storage_url: `https://cdn/${id}.jpg`, asset_type: 'image', owner_scope: 'chart_jobs', created_at: now, ...extra});
        await db('social_media_assets').insert([
            asset(G_DIRECT, {project_id: PROJ, display_name: '海の写真', user_id: ALBUM_OWNER}),
            asset(G_JOB, {chart_job_id: CHART_JOB}),
            asset(G_VIDEO, {project_id: PROJ, asset_type: 'video', user_id: ALBUM_OWNER}),
            asset(G_OTHER, {project_id: OTHER_PROJ, user_id: ALBUM_OWNER}),
            asset(G_ESTATE, {project_id: PROJ, user_id: ALBUM_OWNER}),
            asset(G_DZI, {dzi_job_id: DZI_JOB})
        ]);
        await db('social_ai_chart_jobs').insert({id: CHART_JOB, project_id: PROJ, created_at: now, created_by: 'u', updated_at: now, updated_by: 'u'});
        await db('social_ai_dzi_jobs').insert({id: DZI_JOB, source_path: 's', publication_name: 'p', edition: 'e', created_at: now, created_by: 'u', updated_at: now, updated_by: 'u'});
        await db('social_ai_dzi_job_projects').insert({id: 'aaaaaaaaaaaaaaaaaaaaad01', dzi_job_id: DZI_JOB, project_id: PROJ, created_at: now});
        await db('estate_property_media').insert({id: 'aaaaaaaaaaaaaaaaaaaaad02', property_id: 'p', media_id: G_ESTATE, created_at: now});
    });

    after(async function () {
        await db.destroy();
    });

    it('記事: リンクした公開済みの Post で、グループの無い・同じグループ・だれでも読めるものだけ', async function () {
        assert.deepEqual([...await albumJobs.viewablePostIds(db, {project_id: PROJ}, POSTS)].sort(), [P_NO_GROUP, P_PUBLIC_GROUP].sort());
        assert.deepEqual([...await albumJobs.viewablePostIds(db, {project_id: PROJ_FAMILY}, POSTS)].sort(), [P_NO_GROUP, P_FAMILY_LINKED].sort());
    });

    it('ギャラリー: そのプロジェクトの画像だけ（ビデオ・ほかのプロジェクト・物件の写真は入れない）', async function () {
        assert.deepEqual([...await albumJobs.viewableGalleryIds(db, {project_id: PROJ, owner_id: ALBUM_OWNER}, GALLERY)].sort(), [G_DIRECT, G_JOB, G_DZI].sort());
        assert.deepEqual([...await albumJobs.viewableGalleryIds(db, {project_id: OTHER_PROJ, owner_id: ALBUM_OWNER}, GALLERY)], [G_OTHER]);
    });

    it('家族・イベントのアルバムではギャラリーの画像を読ませない', async function () {
        assert.deepEqual([...await albumJobs.viewableGalleryIds(db, {group_id: FAMILY}, GALLERY)], []);
        assert.deepEqual([...await albumJobs.viewableGalleryIds(db, {event_tag_id: EVENT_TAG}, GALLERY)], []);
        const sources = [P_FAMILY_LINKED, `gallery:${G_DIRECT}`];
        assert.deepEqual([...await albumJobs.viewableSourceIds(db, {group_id: FAMILY}, sources)], [P_FAMILY_LINKED]);
    });

    it('viewableSourceIds: Post の id と gallery:<id> をまとめて返す・知らない形は捨てる', async function () {
        const sources = [P_NO_GROUP, P_DRAFT, `gallery:${G_DIRECT}`, `gallery:${G_VIDEO}`, 'gallery:../x', 'nope'];
        assert.deepEqual([...await albumJobs.viewableSourceIds(db, {project_id: PROJ, owner_id: ALBUM_OWNER}, sources)].sort(), [P_NO_GROUP, `gallery:${G_DIRECT}`].sort());
    });

    it('ギャラリーの project 一覧と同じ決まり: 対象外の owner_scope・ジョブと上げた人が違う行・ほかの人が直に上げた行は入れない', async function () {
        const OWNER = ALBUM_OWNER;
        const OTHER_USER = 'aaaaaaaaaaaaaaaaaaaaaaf2';
        const JOB_USER = 'aaaaaaaaaaaaaaaaaaaaaaf3'; // プロジェクトの content bundle ジョブを作った人（アルバムを作った人ではない）
        const now = '2026-12-13 00:00:00';
        const G_USER_SCOPE = 'aaaaaaaaaaaaaaaaaaaaab11'; // owner_scope user（プロジェクトの一覧に出ない種類）
        const G_CB_OTHER = 'aaaaaaaaaaaaaaaaaaaaab12'; // プロジェクトの content bundle ジョブだが上げた人がジョブの人と違う
        const G_CB_SAME = 'aaaaaaaaaaaaaaaaaaaaab13'; // 上げた人とジョブの人が同じ
        const G_DIRECT_OTHER = 'aaaaaaaaaaaaaaaaaaaaab14'; // ほかの人が直に上げた（ジョブなし）
        const G_DIRECT_OWNER = 'aaaaaaaaaaaaaaaaaaaaab15'; // アルバムを作った人が直に上げた
        const CB_JOB = 'aaaaaaaaaaaaaaaaaaaaac11';
        await db('social_ai_content_bundle_jobs').insert({id: CB_JOB, project_id: PROJ, user_id: JOB_USER, manifest: '{}', created_at: now, created_by: JOB_USER, updated_at: now, updated_by: JOB_USER});
        const asset = (id, extra) => ({id, storage_key: `k/${id}`, storage_url: `https://cdn/${id}.jpg`, asset_type: 'image', owner_scope: 'chart_jobs', created_at: now, ...extra});
        await db('social_media_assets').insert([
            asset(G_USER_SCOPE, {project_id: PROJ, owner_scope: 'user', user_id: OWNER}),
            asset(G_CB_OTHER, {owner_scope: 'content_bundles', content_bundle_job_id: CB_JOB, user_id: OTHER_USER}),
            asset(G_CB_SAME, {owner_scope: 'content_bundles', content_bundle_job_id: CB_JOB, user_id: JOB_USER}),
            asset(G_DIRECT_OTHER, {project_id: PROJ, user_id: OTHER_USER}),
            asset(G_DIRECT_OWNER, {project_id: PROJ, user_id: OWNER})
        ]);
        const ids = [G_USER_SCOPE, G_CB_OTHER, G_CB_SAME, G_DIRECT_OTHER, G_DIRECT_OWNER];
        assert.deepEqual([...await albumJobs.viewableGalleryIds(db, {project_id: PROJ, owner_id: OWNER}, ids)].sort(), [G_CB_SAME, G_DIRECT_OWNER].sort());
    });

    it('画像の行を消すと見られなくなる（PDF を配らない → stale）', async function () {
        await db('social_media_assets').where({id: G_JOB}).del();
        assert.deepEqual([...await albumJobs.viewableGalleryIds(db, {project_id: PROJ, owner_id: ALBUM_OWNER}, [G_JOB])], []);
    });
});

describe('photo-album-jobs: 写真の元の形', function () {
    const A = 'dddddddddddddddddddddd01';
    const G = 'aaaaaaaaaaaaaaaaaaaaab01';

    it('photosOfContent: Post の id とギャラリーの画像を分ける（数は写真の数）', function () {
        const text = JSON.stringify({photos: [
            {id: `${A}:0`, url: 'u', postId: A},
            {id: `${A}:1`, url: 'v', postId: A},
            {id: `gallery:${G}`, url: 'w', postId: `gallery:${G}`},
            {id: 'x', url: 'x', postId: 'gallery:bad'},
            {id: 'y', url: 'y'}
        ]});
        assert.deepEqual(albumJobs.photosOfContent(text), {photoCount: 5, postIds: [A], galleryIds: [G], sourceIds: [A, `gallery:${G}`], photoIds: [`${A}:0`, `${A}:1`, `gallery:${G}`, 'x', 'y']});
    });

    it('parseSourceIds: 前のジョブ（Post の id だけ）も新しいジョブ（gallery: 付き）も読む', function () {
        assert.deepEqual(albumJobs.parseSourceIds(JSON.stringify([A])), [A]);
        assert.deepEqual(albumJobs.parseSourceIds(JSON.stringify([A, `gallery:${G}`, 'gallery:zz', 1])), [A, `gallery:${G}`]);
        assert.deepEqual(albumJobs.parseSourceIds('oops'), []);
    });

    it('filterContentForPosts: 見られるギャラリーの画像は残し、見られないものは外す', function () {
        const text = JSON.stringify({photos: [{id: `gallery:${G}`, url: 'w', postId: `gallery:${G}`}, {id: 'gallery:aaaaaaaaaaaaaaaaaaaaab09', url: 'z', postId: 'gallery:aaaaaaaaaaaaaaaaaaaaab09'}]});
        const result = JSON.parse(albumJobs.filterContentForPosts(text, new Set([`gallery:${G}`])));
        assert.deepEqual(result.photos.map(photo => photo.url), ['w']);
    });
});

describe('photo-album-jobs: filterContentForPosts', function () {
    const A = 'dddddddddddddddddddddd01';
    const B = 'dddddddddddddddddddddd02';
    const filter = (content, allowed) => JSON.parse(albumJobs.filterContentForPosts(typeof content === 'string' ? content : JSON.stringify(content), allowed));

    it('読めない content は写真の無い形にする', function () {
        assert.deepEqual(filter('not json', [A]), {photos: [], posts: {}, pageOverrides: []});
        assert.deepEqual(filter('[1,2]', [A]), {photos: [], posts: {}, pageOverrides: []});
    });

    it('Post の無い写真・外した Post の写真・直した文を落とす', function () {
        const result = filter({
            title: 't',
            photos: [{id: `${A}:0`, url: 'https://cdn/a.jpg', postId: A}, {id: 'x', url: 'https://cdn/no-post.jpg'}, {id: `${B}:0`, url: 'https://cdn/b.jpg', postId: B}],
            posts: {[A]: {includeText: true}, [B]: {includeText: true, editedText: 'secret'}}
        }, [A]);
        assert.deepEqual(result.photos.map(photo => photo.url), ['https://cdn/a.jpg']);
        assert.deepEqual(Object.keys(result.posts), [A]);
        assert.equal(result.title, 't');
    });

    it('表紙・ページの固定から外した写真を除く', function () {
        const result = filter({
            coverPhotoId: `${B}:0`,
            photos: [{id: `${A}:0`, url: 'u', postId: A}, {id: `${B}:0`, url: 'v', postId: B}],
            pageOverrides: [
                {startPhotoId: `${B}:0`, layout: 'one'},
                {startPhotoId: `${A}:0`, layout: 'two', photoIds: [`${A}:0`, `${B}:0`]},
                null
            ]
        }, [A]);
        assert.equal(result.coverPhotoId, undefined);
        assert.deepEqual(result.pageOverrides, [{startPhotoId: `${A}:0`, layout: 'two', photoIds: [`${A}:0`]}]);
    });

    it('写真の形（photoShape）は残す（見るだけの人と PDF でも形が同じ）', function () {
        const result = filter({template: 'futsuu', photoShape: 'burst', photos: [{id: `${A}:0`, url: 'u', postId: A}]}, [A]);
        assert.equal(result.photoShape, 'burst');
        assert.equal('photoShape' in filter({template: 'futsuu', photos: []}, [A]), false);
    });

    it('カレンダーの欄（calendar: 年・始まりの月・祝日・記念の日）は残す', function () {
        const calendar = {year: 2027, startMonth: 4, holidays: 'jp', markDate: '2027-05-03'};
        const result = filter({template: 'calendar', calendar, photos: [{id: `${A}:0`, url: 'u', postId: A}]}, [A]);
        assert.deepEqual(result.calendar, calendar);
    });

    it('1 枚カレンダーの背景の写真: 見られる写真なら残す、外した写真なら calendar から外す（ほかの欄は残す）', function () {
        const photos = [{id: `${A}:0`, url: 'u', postId: A}, {id: `${B}:0`, url: 'v', postId: B}];
        const calendar = {year: 2027, startMonth: 1, holidays: 'jp', theme: 'photo'};
        const kept = filter({template: 'calendar-sheet', calendar: {...calendar, backgroundPhotoId: `${A}:0`}, photos}, [A]);
        assert.deepEqual(kept.calendar, {...calendar, backgroundPhotoId: `${A}:0`});
        const dropped = filter({template: 'calendar-sheet', calendar: {...calendar, backgroundPhotoId: `${B}:0`}, photos}, [A]);
        assert.deepEqual(dropped.calendar, calendar);
        const unknown = filter({template: 'calendar-sheet', calendar: {...calendar, backgroundPhotoId: 'x'}, photos}, [A, B]);
        assert.deepEqual(unknown.calendar, calendar);
    });

    it('calendar が無い・形が違うときも落ちない（そのまま返す）', function () {
        const photos = [{id: `${A}:0`, url: 'u', postId: A}];
        assert.equal(filter({template: 'calendar-sheet', photos}, [A]).calendar, undefined);
        assert.equal(filter({template: 'calendar-sheet', calendar: null, photos}, [A]).calendar, null);
        assert.deepEqual(filter({template: 'calendar-sheet', calendar: [1], photos}, [A]).calendar, [1]);
        assert.equal(filter({template: 'calendar-sheet', calendar: 'x', photos}, [A]).calendar, 'x');
    });

    it('calendarShortage: calendar と calendar-sheet だけ数える（ほかの型は 0）', function () {
        const text = template => JSON.stringify({template, photos: [{id: `${A}:0`, url: 'u', postId: A}, {id: `${B}:0`, url: 'v', postId: B}]});
        assert.equal(albumJobs.calendarShortage(text('calendar'), new Set([A, B])), 10);
        assert.equal(albumJobs.calendarShortage(text('calendar-sheet'), new Set([A])), 11);
        assert.equal(albumJobs.calendarShortage(text('kinen'), new Set([A])), 0);
    });

    it('知らない欄は返さない（後で content に欄が増えても、外した Post の情報が残らない）', function () {
        const result = filter({title: 't', extra: {secret: B}, photos: []}, [A]);
        assert.equal(result.extra, undefined);
        assert.ok(!JSON.stringify(result).includes(B));
    });
});
