const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');

const endpointPath = require.resolve('../../../../core/server/api/endpoints/social-photo-albums');
const staffScopePath = require.resolve('../../../../core/server/api/endpoints/utils/staff-scope');

// 利用者（役割）
const FAM_OWNER = 'aaaaaaaaaaaaaaaaaaaaaaa1'; // Author・家族の人
const FAM_MEMBER = 'aaaaaaaaaaaaaaaaaaaaaaa2'; // Contributor・家族の人
const OUTSIDER = 'aaaaaaaaaaaaaaaaaaaaaaa3'; // Editor・家族でない
const ADMIN = 'aaaaaaaaaaaaaaaaaaaaaaa4'; // Administrator
const SUPER = 'aaaaaaaaaaaaaaaaaaaaaaa5'; // Super Editor
const EDITOR = 'aaaaaaaaaaaaaaaaaaaaaaa6'; // Editor
const AUTHOR = 'aaaaaaaaaaaaaaaaaaaaaaa7'; // Author
const CONTRIB = 'aaaaaaaaaaaaaaaaaaaaaaa8'; // Contributor
const LEGACY_ADMIN = 'aaaaaaaaaaaaaaaaaaaaaaa9'; // Admin（古い名）
const MEMBER_ONLY = 'aaaaaaaaaaaaaaaaaaaaaab0'; // staff の役割なし
const ROLES = {
    [FAM_OWNER]: 'Author',
    [FAM_MEMBER]: 'Contributor',
    [OUTSIDER]: 'Editor',
    [ADMIN]: 'Administrator',
    [SUPER]: 'Super Editor',
    [EDITOR]: 'Editor',
    [AUTHOR]: 'Author',
    [CONTRIB]: 'Contributor',
    [LEGACY_ADMIN]: 'Admin'
};

const FAMILY = 'bbbbbbbbbbbbbbbbbbbbbbb1';
const OTHER_FAMILY = 'bbbbbbbbbbbbbbbbbbbbbbb2';
const PUBLIC_GROUP = 'bbbbbbbbbbbbbbbbbbbbbbb3';
const CLUB = 'bbbbbbbbbbbbbbbbbbbbbbb4'; // 公開でないグループ（private）。AUTHOR だけがメンバー
const CLUB_EVENT_TAG = 'eeeeeeeeeeeeeeeeeeeeeee8'; // CLUB のイベント（tags.group_id）
const EVENT_TAG = 'eeeeeeeeeeeeeeeeeeeeeee1';
const PLAIN_TAG = 'eeeeeeeeeeeeeeeeeeeeeee2';
const OLD_HASH_EVENT_TAG = 'eeeeeeeeeeeeeeeeeeeeeee7';
const PROJECT_OWN = 'ccccccccccccccccccccccc1'; // FAM_OWNER の・グループなし
const PROJECT_FAMILY = 'ccccccccccccccccccccccc2'; // FAM_OWNER の・家族のグループ
const PROJECT_NEWS = 'ccccccccccccccccccccccc3'; // EDITOR の・グループなし（ニュース）

const staff = (user, data = {}, options = {}) => ({data, options: {...options, context: {user}}});
const body = album => ({socialphotoalbums: [album]});

const rejects = (promise, errorType) => assert.rejects(promise, error => error.errorType === errorType || assert.fail(`${error.errorType}: ${error.message}`));

const family = (extra = {}) => ({group_id: FAMILY, title: '夏の旅行', kind: 'book', template: 'classic', paper: 'a4-landscape', content: {pages: []}, ...extra});
const event = (extra = {}) => ({event_tag_id: EVENT_TAG, title: '夏祭り', kind: 'poster', template: 'collage', paper: 'a3-landscape', content: '{"pages":[]}', ...extra});
const project = (projectId, extra = {}) => ({project_id: projectId, title: '自分史', kind: 'book', template: 'story', paper: 'a5-portrait', content: {}, ...extra});

describe('Social photo albums endpoint', function () {
    let database;
    let models;
    let api;

    // グループ: SocialGroup.findOne / canAccessGroup は本物と同じ規則（管理者は通る・無効な人は通らない・
    // 書くのは active なグループの active な人）を social_group_members の行で行う。
    const groupModel = row => (row ? {id: row.id, get: key => row[key]} : null);
    const fakeUser = id => (ROLES[id] ? {related: () => ({models: [{get: () => ROLES[id]}], some: fn => fn({get: () => ROLES[id]})})} : null);

    const load = () => {
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && (parent.filename === endpointPath || parent.filename === staffScopePath)
                && (request === '../../models' || request === '../../../models')) {
                return models;
            }
            return originalLoad.call(this, request, parent, isMain);
        });
        try {
            delete require.cache[endpointPath];
            delete require.cache[staffScopePath];
            return require(endpointPath);
        } finally {
            stub.restore();
            delete require.cache[endpointPath];
            delete require.cache[staffScopePath];
        }
    };

    before(async function () {
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const table of ['users', 'tags', 'posts', 'posts_tags', 'social_groups', 'social_group_members', 'social_ai_projects', 'social_photo_albums', 'social_ai_album_jobs',
            'social_ai_project_links', 'social_media_assets', 'estate_property_media', 'social_ai_chart_jobs', 'social_ai_content_bundle_jobs',
            'social_ai_media_jobs', 'social_ai_news_jobs', 'social_ai_video_jobs', 'social_ai_dzi_job_projects', 'social_ai_dzi_jobs']) {
            await commands.createTable(table, database, schema[table]);
        }
        models = {
            Base: {knex: database},
            User: {findOne: async ({id}) => fakeUser(id)},
            SocialGroup: {
                findOne: async ({id}) => groupModel(await database('social_groups').where({id}).first()),
                canAccessGroup: async (group, userId, mode = 'read') => {
                    if (!group || !userId) {
                        return false;
                    }
                    if (['Administrator', 'Owner'].includes(ROLES[userId])) {
                        return !(group.get('status') === 'archived' && mode === 'write');
                    }
                    const member = await database('social_group_members').where({group_id: group.id, user_id: userId}).first();
                    if (!member || member.status === 'disabled') {
                        return false;
                    }
                    return mode === 'read' || (group.get('status') === 'active' && member.status === 'active');
                }
            },
            SocialGroupMember: {
                canEditGroupContent: async ({authorId, userId}) => Boolean(userId) && (String(authorId) === String(userId) || ['Administrator', 'Owner'].includes(ROLES[userId]))
            }
        };
        api = load();

        const now = '2026-01-01 00:00:00';
        const group = (id, type) => ({id, creator_id: FAM_OWNER, group_name: id, type, status: 'active', created_at: now, updated_at: now, created_by: FAM_OWNER});
        await database('social_groups').insert([group(FAMILY, 'family'), group(OTHER_FAMILY, 'family'), group(PUBLIC_GROUP, 'public'), group(CLUB, 'private')]);
        const member = (n, groupId, userId) => ({id: `fffffffffffffffffffffff${n}`, group_id: groupId, user_id: userId, status: 'active', role_id: 'r', created_at: now, created_by: FAM_OWNER});
        await database('social_group_members').insert([
            member(1, FAMILY, FAM_OWNER),
            member(2, FAMILY, FAM_MEMBER),
            member(3, PUBLIC_GROUP, FAM_OWNER),
            member(4, CLUB, AUTHOR)
        ]);
        await database('tags').insert([
            // イベントのタグの形（front の eventTags.ts）: 名前は自由・# は付けない、slug は event-
            {id: EVENT_TAG, name: '夏祭り', slug: 'event-summer-2026', visibility: 'public', created_at: now, created_by: ADMIN},
            // 前の形（#event- の名前・hash-event- の slug）。2026-12-07 の決めで互換で残さない
            {id: OLD_HASH_EVENT_TAG, name: '#event-cruise', slug: 'hash-event-cruise-2026-12', visibility: 'internal', created_at: now, created_by: ADMIN},
            {id: PLAIN_TAG, name: '旅行', slug: 'travel', visibility: 'public', created_at: now, created_by: ADMIN},
            {id: CLUB_EVENT_TAG, name: '会の旅', slug: 'event-club-trip', visibility: 'public', group_id: CLUB, created_at: now, created_by: ADMIN}
        ]);
        const proj = (id, userId, groupId) => ({id, name: id, user_id: userId, group_id: groupId, status: 'draft', created_at: now, created_by: userId, updated_at: now, updated_by: userId});
        await database('social_ai_projects').insert([
            proj(PROJECT_OWN, FAM_OWNER, null),
            proj(PROJECT_FAMILY, FAM_OWNER, FAMILY),
            proj(PROJECT_NEWS, EDITOR, null)
        ]);
    });

    beforeEach(async function () {
        await database('social_photo_albums').del();
        await database('social_ai_album_jobs').del();
        await database('posts').del();
    });

    after(async function () {
        await database.destroy();
    });

    describe('family', function () {
        it('作った人は作る・直す・消すができる', async function () {
            const added = await api.add.query(staff(FAM_OWNER, body(family())));
            assert.equal(added.owner_id, FAM_OWNER);
            assert.equal(added.group_id, FAMILY);
            assert.equal(added.status, 'draft');
            assert.equal(added.event_published, false);
            assert.equal(added.content, '{"pages":[]}');

            const edited = await api.edit.query(staff(FAM_OWNER, body({title: '夏の旅行 2026', paper: 'a4-portrait'}), {id: added.id}));
            assert.equal(edited.title, '夏の旅行 2026');
            assert.equal(edited.paper, 'a4-portrait');

            await api.destroy.query(staff(FAM_OWNER, {}, {id: added.id}));
            assert.equal((await database('social_photo_albums')).length, 0);
        });

        it('家族の人は読めるが直せない・消せない', async function () {
            const added = await api.add.query(staff(FAM_OWNER, body(family())));
            const read = await api.read.query(staff(FAM_MEMBER, {id: added.id}));
            assert.equal(read.id, added.id);
            await rejects(api.edit.query(staff(FAM_MEMBER, body({title: 'x'}), {id: added.id})), 'NoPermissionError');
            await rejects(api.destroy.query(staff(FAM_MEMBER, {}, {id: added.id})), 'NoPermissionError');
        });

        it('家族でない人は 404（読む・直す・消す）', async function () {
            const added = await api.add.query(staff(FAM_OWNER, body(family())));
            await rejects(api.read.query(staff(OUTSIDER, {id: added.id})), 'NotFoundError');
            await rejects(api.edit.query(staff(OUTSIDER, body({title: 'x'}), {id: added.id})), 'NotFoundError');
            await rejects(api.destroy.query(staff(OUTSIDER, {}, {id: added.id})), 'NotFoundError');
            await rejects(api.read.query(staff(null, {id: added.id})), 'NotFoundError');
        });

        it('入っていない家族・家族でないグループには作れない（404）', async function () {
            await rejects(api.add.query(staff(OUTSIDER, body(family()))), 'NotFoundError');
            await rejects(api.add.query(staff(FAM_OWNER, body(family({group_id: OTHER_FAMILY})))), 'NotFoundError');
            await rejects(api.add.query(staff(FAM_OWNER, body(family({group_id: PUBLIC_GROUP})))), 'NotFoundError');
        });
    });

    it('範囲はちょうど 1 つ（0 も 2 も ValidationError）', async function () {
        await rejects(api.add.query(staff(FAM_OWNER, body(family({group_id: null})))), 'ValidationError');
        await rejects(api.add.query(staff(ADMIN, body(family({event_tag_id: EVENT_TAG})))), 'ValidationError');
        await rejects(api.add.query(staff(FAM_OWNER, body(family({project_id: PROJECT_OWN})))), 'ValidationError');
    });

    it('範囲・作った人は後から変えられない', async function () {
        const added = await api.add.query(staff(FAM_OWNER, body(family())));
        await rejects(api.edit.query(staff(FAM_OWNER, body({group_id: OTHER_FAMILY}), {id: added.id})), 'ValidationError');
        await rejects(api.edit.query(staff(FAM_OWNER, body({owner_id: FAM_MEMBER}), {id: added.id})), 'ValidationError');
        // 同じ値を送り返すのは通る
        const same = await api.edit.query(staff(FAM_OWNER, body({...added, title: '直した'}), {id: added.id}));
        assert.equal(same.title, '直した');
    });

    describe('event', function () {
        it('作れるのは Author 以上（Author・Editor・Super Editor・Administrator。Contributor・会員は 403。2026-12-13 の決め）', async function () {
            for (const user of [ADMIN, SUPER, EDITOR, AUTHOR]) {
                const added = await api.add.query(staff(user, body(event())));
                assert.equal(added.event_tag_id, EVENT_TAG);
                assert.equal(added.owner_id, user);
                assert.equal(added.event_published, false);
            }
            for (const user of [CONTRIB, MEMBER_ONLY]) {
                await rejects(api.add.query(staff(user, body(event()))), 'NoPermissionError');
            }
        });

        it('作るときに event_published を真にできるのは管理できる人だけ（Author・Editor は 403、行を作らない）', async function () {
            for (const user of [AUTHOR, EDITOR]) {
                await rejects(api.add.query(staff(user, body(event({event_published: true})))), 'NoPermissionError');
            }
            assert.equal((await database('social_photo_albums')).length, 0);
            // 偽を送るのは通る
            assert.equal((await api.add.query(staff(AUTHOR, body(event({event_published: false}))))).event_published, false);
            for (const user of [ADMIN, SUPER, LEGACY_ADMIN]) {
                assert.equal((await api.add.query(staff(user, body(event({event_published: true}))))).event_published, true);
            }
        });

        it('Author のアルバム: 作った人は読む・直す・消す、ほかの Author・Editor は 404、管理できる人は読む・直す・載せる', async function () {
            const added = await api.add.query(staff(AUTHOR, body(event())));
            assert.equal((await api.read.query(staff(AUTHOR, {id: added.id}))).id, added.id);
            assert.equal((await api.edit.query(staff(AUTHOR, body({title: '私の夏祭り'}), {id: added.id}))).title, '私の夏祭り');
            await rejects(api.edit.query(staff(AUTHOR, body({event_published: true}), {id: added.id})), 'NoPermissionError');

            for (const user of [FAM_OWNER, EDITOR, CONTRIB, null]) {
                await rejects(api.read.query(staff(user, {id: added.id})), 'NotFoundError');
            }
            await rejects(api.edit.query(staff(EDITOR, body({title: 'x'}), {id: added.id})), 'NotFoundError');
            await rejects(api.destroy.query(staff(FAM_OWNER, {}, {id: added.id})), 'NotFoundError');

            assert.equal((await api.read.query(staff(SUPER, {id: added.id}))).id, added.id);
            assert.equal((await api.edit.query(staff(SUPER, body({event_published: true}), {id: added.id}))).event_published, true);
            // 載せたら読めるが、直せない
            assert.equal((await api.read.query(staff(EDITOR, {id: added.id}))).id, added.id);
            await rejects(api.edit.query(staff(EDITOR, body({title: 'x'}), {id: added.id})), 'NoPermissionError');

            await api.destroy.query(staff(AUTHOR, {}, {id: added.id}));
            assert.equal((await database('social_photo_albums')).length, 0);
        });

        it('管理できる人に載せてもらった Author が、同じ値（真）を送って保存しても 403 にならず、載せたまま', async function () {
            const added = await api.add.query(staff(AUTHOR, body(event())));
            await api.edit.query(staff(ADMIN, body({event_published: true}), {id: added.id}));
            const saved = await api.edit.query(staff(AUTHOR, body({title: '直した題', event_published: true}), {id: added.id}));
            assert.equal(saved.title, '直した題');
            assert.equal(saved.event_published, true);
            // event_published を送らない保存でも載せたまま
            assert.equal((await api.edit.query(staff(AUTHOR, body({title: 'もう一度'}), {id: added.id}))).event_published, true);
            // 外すのは管理できる人だけ
            await rejects(api.edit.query(staff(AUTHOR, body({event_published: false}), {id: added.id})), 'NoPermissionError');
        });

        it('一覧: Author は自分のと載せたものだけ、管理できる人は全部', async function () {
            const mine = await api.add.query(staff(AUTHOR, body(event({title: '自分の'}))));
            const others = await api.add.query(staff(EDITOR, body(event({title: 'Editor の'}))));
            const published = await api.add.query(staff(SUPER, body(event({title: '載せた', event_published: true}))));
            const ids = async user => (await api.browse.query(staff(user, {}, {event_tag_id: EVENT_TAG}))).data.map(row => row.id).sort();
            assert.deepEqual(await ids(AUTHOR), [mine.id, published.id].sort());
            assert.deepEqual(await ids(ADMIN), [mine.id, others.id, published.id].sort());
        });

        it('タグの slug は event- で始まる（前の hash-event- は受けない）', async function () {
            await rejects(api.add.query(staff(ADMIN, body(event({event_tag_id: PLAIN_TAG})))), 'ValidationError');
            await rejects(api.add.query(staff(ADMIN, body(event({event_tag_id: OLD_HASH_EVENT_TAG})))), 'ValidationError');
            await rejects(api.add.query(staff(ADMIN, body(event({event_tag_id: 'eeeeeeeeeeeeeeeeeeeeeee9'})))), 'NotFoundError');
        });

        it('載せていないアルバムは作った人と管理できる人だけ・載せたらだれでも読める', async function () {
            const added = await api.add.query(staff(SUPER, body(event())));
            await rejects(api.read.query(staff(EDITOR, {id: added.id})), 'NotFoundError');
            await rejects(api.read.query(staff(null, {id: added.id})), 'NotFoundError');
            assert.equal((await api.read.query(staff(ADMIN, {id: added.id}))).id, added.id);

            await api.edit.query(staff(SUPER, body({event_published: true}), {id: added.id}));
            for (const user of [EDITOR, CONTRIB, FAM_MEMBER, null]) {
                const read = await api.read.query(staff(user, {id: added.id}));
                assert.equal(read.event_published, true);
            }
            // 読めても直せない
            await rejects(api.edit.query(staff(EDITOR, body({title: 'x'}), {id: added.id})), 'NoPermissionError');
        });

        it('直す・消すのは作った人か管理できる人', async function () {
            const added = await api.add.query(staff(SUPER, body(event())));
            const edited = await api.edit.query(staff(ADMIN, body({title: '夏祭りの記念'}), {id: added.id}));
            assert.equal(edited.title, '夏祭りの記念');
            await api.destroy.query(staff(ADMIN, {}, {id: added.id}));
            assert.equal((await database('social_photo_albums')).length, 0);
        });

        it('event_published を変えられるのは管理できる人だけ', async function () {
            // 作った人が後で管理の役割を失った（Editor）場合を行で作る
            const added = await api.add.query(staff(ADMIN, body(event())));
            await database('social_photo_albums').where({id: added.id}).update({owner_id: EDITOR});
            const renamed = await api.edit.query(staff(EDITOR, body({title: '題名だけ'}), {id: added.id}));
            assert.equal(renamed.title, '題名だけ');
            await rejects(api.edit.query(staff(EDITOR, body({event_published: true}), {id: added.id})), 'NoPermissionError');
            // 同じ値を送り返すのは通る
            await api.edit.query(staff(EDITOR, body({event_published: false}), {id: added.id}));
            const published = await api.edit.query(staff(SUPER, body({event_published: true}), {id: added.id}));
            assert.equal(published.event_published, true);
        });

        it('家族・プロジェクトのアルバムには event_published を使わない', async function () {
            await rejects(api.add.query(staff(FAM_OWNER, body(family({event_published: true})))), 'ValidationError');
            const added = await api.add.query(staff(FAM_OWNER, body(family())));
            await rejects(api.edit.query(staff(FAM_OWNER, body({event_published: true}), {id: added.id})), 'ValidationError');
        });
    });

    describe('グループのイベント（タグに group_id。memory-album-plan §12 の 11b）', function () {
        const clubEvent = (extra = {}) => event({event_tag_id: CLUB_EVENT_TAG, title: '会の旅', ...extra});
        const MEMBER_ROW = 'fffffffffffffffffffffff4';

        afterEach(async function () {
            // メンバーをやめた試験の後に戻す
            await database('social_group_members').where({id: MEMBER_ROW}).update({status: 'active'});
        });

        it('作れるのはそのグループに書ける人だけ（グループの外の Editor・Super Editor には 404。Administrator は通る）', async function () {
            assert.equal((await api.add.query(staff(AUTHOR, body(clubEvent())))).event_tag_id, CLUB_EVENT_TAG);
            assert.equal((await api.add.query(staff(ADMIN, body(clubEvent({event_published: true}))))).event_published, true);
            for (const user of [EDITOR, SUPER]) {
                await rejects(api.add.query(staff(user, body(clubEvent()))), 'NotFoundError');
            }
            assert.equal((await database('social_photo_albums')).length, 2);
        });

        it('載せたアルバムでも、読めるのはメンバーと Administrator だけ（ほかのスタッフ・ログインなしは 404。pdf も）', async function () {
            const shown = await api.add.query(staff(ADMIN, body(clubEvent({event_published: true}))));
            for (const user of [AUTHOR, ADMIN]) {
                const read = await api.read.query(staff(user, {id: shown.id}));
                assert.equal(read.group_type, 'private');
                assert.equal(read.event_group_id, CLUB);
                assert.equal((await api.pdf.query(staff(user, {id: shown.id}))).album_id, shown.id);
            }
            for (const user of [EDITOR, SUPER, FAM_OWNER, null]) {
                await rejects(api.read.query(staff(user, {id: shown.id})), 'NotFoundError');
                await rejects(api.pdf.query(staff(user, {id: shown.id})), 'NotFoundError');
            }
            // グループの無いイベントは今までどおり group_type なし
            const open = await api.add.query(staff(SUPER, body(event({event_published: true}))));
            assert.equal((await api.read.query(staff(EDITOR, {id: open.id}))).group_type, null);
        });

        it('browse: ログインなしの一覧は空。ログインした一覧はメンバーにだけ出る', async function () {
            const shown = await api.add.query(staff(ADMIN, body(clubEvent({event_published: true}))));
            assert.deepEqual((await api.browse.query(staff(null, {}, {event_tag_id: CLUB_EVENT_TAG}))).data, []);
            const ids = async user => (await api.browse.query(staff(user, {}, {event_tag_id: CLUB_EVENT_TAG}))).data.map(row => row.id);
            assert.deepEqual(await ids(AUTHOR), [shown.id]);
            assert.deepEqual(await ids(ADMIN), [shown.id]);
            assert.deepEqual(await ids(EDITOR), []);
            assert.deepEqual(await ids(SUPER), []);
        });

        it('作った人もメンバーでなくなれば、読む・直す・消すことはできない（404）', async function () {
            const mine = await api.add.query(staff(AUTHOR, body(clubEvent())));
            await database('social_group_members').where({id: MEMBER_ROW}).update({status: 'disabled'});
            await rejects(api.read.query(staff(AUTHOR, {id: mine.id})), 'NotFoundError');
            await rejects(api.edit.query(staff(AUTHOR, body({title: 'x'}), {id: mine.id})), 'NotFoundError');
            await rejects(api.destroy.query(staff(AUTHOR, {}, {id: mine.id})), 'NotFoundError');
            // Administrator は今までどおり
            assert.equal((await api.read.query(staff(ADMIN, {id: mine.id}))).id, mine.id);
        });

        it('写真の元は、そのグループの Post だけ（公開の Post・ほかのグループの Post は入れない）', async function () {
            const now = '2026-12-01 00:00:00';
            const post = (id, extra = {}) => ({id, uuid: id, title: id, slug: id, type: 'post', status: 'published', visibility: 'public', public_post: false, email_recipient_filter: 'all', created_at: now, created_by: ADMIN, ...extra});
            const CLUB_POST = 'ddddddddddddddddddddddd3';
            const OPEN_POST = 'ddddddddddddddddddddddd4';
            const FAMILY_POST = 'ddddddddddddddddddddddd5';
            await database('posts').insert([post(CLUB_POST, {group_id: CLUB}), post(OPEN_POST, {public_post: true}), post(FAMILY_POST, {group_id: FAMILY})]);
            await database('posts_tags').insert([CLUB_POST, OPEN_POST, FAMILY_POST].map((postId, n) => ({id: `ffffffffffffffffffffff${n}c`, post_id: postId, tag_id: CLUB_EVENT_TAG, sort_order: 0})));
            const content = JSON.stringify({photos: [CLUB_POST, OPEN_POST, FAMILY_POST].map((postId, n) => ({id: `p${n}`, url: `https://x/${n}.jpg`, postId}))});
            const shown = await api.add.query(staff(ADMIN, body(clubEvent({event_published: true, content}))));
            const read = await api.read.query(staff(AUTHOR, {id: shown.id}));
            assert.deepEqual(JSON.parse(read.content).photos.map(photo => photo.postId), [CLUB_POST]);
            await database('posts_tags').del();
        });
    });

    describe('project', function () {
        it('プロジェクトを直せる人が作る・見られる人が読む・見られない人は 404', async function () {
            const added = await api.add.query(staff(FAM_OWNER, body(project(PROJECT_FAMILY))));
            assert.equal(added.project_id, PROJECT_FAMILY);
            // 家族の人はプロジェクトを読める（グループ）が直せない
            assert.equal((await api.read.query(staff(FAM_MEMBER, {id: added.id}))).id, added.id);
            await rejects(api.edit.query(staff(FAM_MEMBER, body({title: 'x'}), {id: added.id})), 'NoPermissionError');
            await rejects(api.add.query(staff(FAM_MEMBER, body(project(PROJECT_FAMILY)))), 'NoPermissionError');
            // 家族でない人はプロジェクトを読めない
            await rejects(api.read.query(staff(OUTSIDER, {id: added.id})), 'NotFoundError');
            await rejects(api.add.query(staff(OUTSIDER, body(project(PROJECT_FAMILY)))), 'NotFoundError');
            await rejects(api.add.query(staff(OUTSIDER, body(project(PROJECT_OWN)))), 'NotFoundError');
            // 管理者は直せる
            const edited = await api.edit.query(staff(ADMIN, body({title: '自分史 第 1 巻'}), {id: added.id}));
            assert.equal(edited.title, '自分史 第 1 巻');
        });

        it('Super Editor はニュースのプロジェクトに作れる（プロジェクトの書く判定と同じ）', async function () {
            const added = await api.add.query(staff(SUPER, body(project(PROJECT_NEWS))));
            assert.equal(added.owner_id, SUPER);
            // 作った EDITOR（プロジェクトの持ち主）も直せる
            const edited = await api.edit.query(staff(EDITOR, body({title: 'ニュースの記録'}), {id: added.id}));
            assert.equal(edited.title, 'ニュースの記録');
            await rejects(api.add.query(staff(AUTHOR, body(project(PROJECT_NEWS)))), 'NotFoundError');
        });

        describe('消すのは作った人か管理できる人だけ（2026-12-14 の決め）', function () {
            const exists = async id => Boolean(await database('social_photo_albums').where({id}).first());

            it('プロジェクトを直せるだけの人（プロジェクトの持ち主）は 403。直すのは今のまま', async function () {
                const added = await api.add.query(staff(SUPER, body(project(PROJECT_NEWS))));
                await rejects(api.destroy.query(staff(EDITOR, {}, {id: added.id})), 'NoPermissionError');
                assert.equal(await exists(added.id), true);
                assert.equal((await api.edit.query(staff(EDITOR, body({title: 'まだ直せる'}), {id: added.id}))).title, 'まだ直せる');
            });

            it('作った人は消せる', async function () {
                const added = await api.add.query(staff(SUPER, body(project(PROJECT_NEWS))));
                await api.destroy.query(staff(SUPER, {}, {id: added.id}));
                assert.equal(await exists(added.id), false);
            });

            for (const [name, user] of [['Administrator', ADMIN], ['Admin（古い名）', LEGACY_ADMIN], ['Super Editor', SUPER]]) {
                it(`管理できる人（${name}）はほかの人のアルバムも消せる`, async function () {
                    const added = await api.add.query(staff(FAM_OWNER, body(project(PROJECT_OWN))));
                    await api.destroy.query(staff(user, {}, {id: added.id}));
                    assert.equal(await exists(added.id), false);
                });
            }

            it('非公開のグループ（家族）のプロジェクトを読めない Super Editor は 404（読む判定が先）', async function () {
                const added = await api.add.query(staff(FAM_OWNER, body(project(PROJECT_FAMILY))));
                await rejects(api.destroy.query(staff(SUPER, {}, {id: added.id})), 'NotFoundError');
                assert.equal(await exists(added.id), true);
            });

            it('管理者でない作った人（Author）は自分のアルバムを消せる', async function () {
                const added = await api.add.query(staff(FAM_OWNER, body(project(PROJECT_FAMILY))));
                await api.destroy.query(staff(FAM_OWNER, {}, {id: added.id}));
                assert.equal(await exists(added.id), false);
            });

            it('見られない人は 404・見られるが作った人でない人は 403', async function () {
                const added = await api.add.query(staff(FAM_OWNER, body(project(PROJECT_FAMILY))));
                await rejects(api.destroy.query(staff(OUTSIDER, {}, {id: added.id})), 'NotFoundError');
                await rejects(api.destroy.query(staff(FAM_MEMBER, {}, {id: added.id})), 'NoPermissionError');
                await rejects(api.destroy.query(staff(FAM_OWNER, {}, {id: 'ffffffffffffffffffffffff'})), 'NotFoundError');
                assert.equal(await exists(added.id), true);
            });
        });
    });

    describe('ジョブが書く欄', function () {
        it('pdf_key・video_key・rendering / ready / stale は作るときも直すときも送れない', async function () {
            for (const extra of [{pdf_key: 'albums/x.pdf'}, {video_key: 'albums/x.mp4'}, {status: 'ready'}, {status: 'rendering'}, {status: 'stale'}]) {
                await rejects(api.add.query(staff(FAM_OWNER, body(family(extra)))), 'ValidationError');
            }
            const added = await api.add.query(staff(FAM_OWNER, body(family({status: 'draft', pdf_key: null}))));
            for (const extra of [{pdf_key: 'albums/x.pdf'}, {video_key: 'albums/x.mp4'}, {status: 'ready'}, {status: 'rendering'}, {status: 'stale'}]) {
                await rejects(api.edit.query(staff(FAM_OWNER, body(extra), {id: added.id})), 'ValidationError');
            }
            const row = await database('social_photo_albums').where({id: added.id}).first();
            assert.equal(row.pdf_key, null);
            assert.equal(row.video_key, null);
            assert.equal(row.status, 'draft');
        });

        it('ジョブが書いた値は出力に出て、読んだ行を送り返しても消えない', async function () {
            const added = await api.add.query(staff(FAM_OWNER, body(family())));
            await database('social_photo_albums').where({id: added.id}).update({pdf_key: 'albums/a/1.pdf', status: 'ready'});
            const read = await api.read.query(staff(FAM_OWNER, {id: added.id}));
            assert.equal(read.pdf_key, 'albums/a/1.pdf');
            assert.equal(read.status, 'ready');
            const edited = await api.edit.query(staff(FAM_OWNER, body({...read, title: '直した'}), {id: added.id}));
            assert.equal(edited.pdf_key, 'albums/a/1.pdf');
            assert.equal(edited.status, 'ready');
            // 下書きに戻すのは通る
            const draft = await api.edit.query(staff(FAM_OWNER, body({status: 'draft'}), {id: added.id}));
            assert.equal(draft.status, 'draft');
        });
    });

    it('content は JSON の object で 512 KB まで', async function () {
        await rejects(api.add.query(staff(FAM_OWNER, body(family({content: '{not json'})))), 'ValidationError');
        await rejects(api.add.query(staff(FAM_OWNER, body(family({content: '[1,2]'})))), 'ValidationError');
        await rejects(api.add.query(staff(FAM_OWNER, body(family({content: 'null'})))), 'ValidationError');
        const big = JSON.stringify({text: 'あ'.repeat(180 * 1024)}); // 3 バイト × 180K > 512 KB
        await rejects(api.add.query(staff(FAM_OWNER, body(family({content: big})))), 'ValidationError');
        const ok = JSON.stringify({text: 'a'.repeat(500 * 1024)});
        const added = await api.add.query(staff(FAM_OWNER, body(family({content: ok}))));
        assert.equal(added.content.length, ok.length);
        await rejects(api.edit.query(staff(FAM_OWNER, body({content: '{'}), {id: added.id})), 'ValidationError');
    });

    it('A2（記念の1枚・寄せ書きの大きな紙）も受ける', async function () {
        const added = await api.add.query(staff(FAM_OWNER, body(family({kind: 'poster', template: 'collage', paper: 'a2-landscape'}))));
        assert.equal(added.paper, 'a2-landscape');
        const edited = await api.edit.query(staff(FAM_OWNER, body({paper: 'a2-portrait'}), {id: added.id}));
        assert.equal(edited.paper, 'a2-portrait');
    });

    it('B5・A6（冊子の小さい紙）も受ける', async function () {
        const added = await api.add.query(staff(FAM_OWNER, body(family({template: 'futsuu', paper: 'b5-portrait'}))));
        assert.equal(added.paper, 'b5-portrait');
        for (const paper of ['b5-landscape', 'a6-portrait', 'a6-landscape']) {
            const edited = await api.edit.query(staff(FAM_OWNER, body({paper}), {id: added.id}));
            assert.equal(edited.paper, paper);
        }
        await rejects(api.add.query(staff(FAM_OWNER, body(family({paper: 'b4-portrait'})))), 'ValidationError');
    });

    it('欄の形（kind・paper・template・title）', async function () {
        await rejects(api.add.query(staff(FAM_OWNER, body(family({kind: 'album'})))), 'ValidationError');
        await rejects(api.add.query(staff(FAM_OWNER, body(family({paper: 'letter'})))), 'ValidationError');
        await rejects(api.add.query(staff(FAM_OWNER, body(family({paper: 'a1-landscape'})))), 'ValidationError');
        await rejects(api.add.query(staff(FAM_OWNER, body(family({template: 'x'.repeat(65)})))), 'ValidationError');
        await rejects(api.add.query(staff(FAM_OWNER, body(family({template: '../x'})))), 'ValidationError');
        await rejects(api.add.query(staff(FAM_OWNER, body(family({title: ' '})))), 'ValidationError');
        await rejects(api.add.query(staff(null, body(family()))), 'NoPermissionError');
    });

    it('browse: 読めるものだけを新しい順に・範囲で絞る・limit', async function () {
        const famAlbum = await api.add.query(staff(FAM_OWNER, body(family())));
        const hiddenEvent = await api.add.query(staff(SUPER, body(event())));
        const shownEvent = await api.add.query(staff(SUPER, body(event({event_published: true}))));
        const projAlbum = await api.add.query(staff(FAM_OWNER, body(project(PROJECT_FAMILY))));
        const ownProject = await api.add.query(staff(FAM_OWNER, body(project(PROJECT_OWN))));
        const times = [[famAlbum, 1], [hiddenEvent, 2], [shownEvent, 3], [projAlbum, 4], [ownProject, 5]];
        for (const [album, n] of times) {
            await database('social_photo_albums').where({id: album.id}).update({created_at: `2026-12-0${n} 00:00:00`});
        }
        const ids = async (user, options = {}) => (await api.browse.query(staff(user, {}, options))).data.map(row => row.id);

        assert.deepEqual(await ids(FAM_MEMBER), [projAlbum.id, shownEvent.id, famAlbum.id]);
        assert.deepEqual(await ids(OUTSIDER), [shownEvent.id]);
        // Super Editor はグループの無いプロジェクト（ニュース）を読める（プロジェクトの規則のまま）。家族のは読めない
        assert.deepEqual(await ids(SUPER), [ownProject.id, shownEvent.id, hiddenEvent.id]);
        assert.deepEqual(await ids(FAM_OWNER), [ownProject.id, projAlbum.id, shownEvent.id, famAlbum.id]);
        assert.deepEqual(await ids(FAM_OWNER, {group_id: FAMILY}), [famAlbum.id]);
        assert.deepEqual(await ids(FAM_OWNER, {project_id: PROJECT_FAMILY}), [projAlbum.id]);
        assert.deepEqual(await ids(EDITOR, {event_tag_id: EVENT_TAG}), [shownEvent.id]);
        assert.deepEqual(await ids(FAM_OWNER, {limit: '2'}), [ownProject.id, projAlbum.id]);
        await rejects(api.browse.query(staff(null)), 'NoPermissionError');
    });

    it('browse: ログインなし（integration の鍵）は event_tag_id を付けたときだけ、そのイベントの載せたアルバムだけ', async function () {
        await api.add.query(staff(FAM_OWNER, body(family())));
        await api.add.query(staff(SUPER, body(event())));
        const shownEvent = await api.add.query(staff(SUPER, body(event({event_published: true}))));
        await api.add.query(staff(FAM_OWNER, body(project(PROJECT_OWN))));
        const ids = async options => (await api.browse.query(staff(null, {}, options))).data.map(row => row.id);

        assert.deepEqual(await ids({event_tag_id: EVENT_TAG}), [shownEvent.id]);
        // ほかの範囲を足しても、ほかの範囲の行は出さない（範囲はちょうど 1 つ）
        await rejects(api.browse.query(staff(null, {}, {event_tag_id: EVENT_TAG, group_id: FAMILY})), 'NoPermissionError');
        await rejects(api.browse.query(staff(null, {}, {group_id: FAMILY})), 'NoPermissionError');
        await rejects(api.browse.query(staff(null, {}, {project_id: PROJECT_OWN})), 'NoPermissionError');
        await rejects(api.browse.query(staff(null, {}, {event_tag_id: 'bad'})), 'ValidationError');

        // 載せるのをやめると消える
        await api.edit.query(staff(SUPER, body({event_published: false}), {id: shownEvent.id}));
        assert.deepEqual(await ids({event_tag_id: EVENT_TAG}), []);
    });

    it('ログインなしの browse・read は内部の欄（pdf_key・video_key・owner_id など）を返さない・limit が効く', async function () {
        const first = await api.add.query(staff(SUPER, body(event({event_published: true}))));
        const second = await api.add.query(staff(SUPER, body(event({event_published: true}))));
        await database('social_photo_albums').where({id: first.id}).update({created_at: '2026-12-01 00:00:00', pdf_key: `albums/${first.id}/j.pdf`, video_key: `albums/${first.id}/v.mp4`, status: 'ready'});
        await database('social_photo_albums').where({id: second.id}).update({created_at: '2026-12-02 00:00:00'});
        const internal = ['pdf_key', 'video_key', 'owner_id', 'group_id', 'project_id'];
        const listed = (await api.browse.query(staff(null, {}, {event_tag_id: EVENT_TAG}))).data;
        assert.deepEqual(listed.map(row => row.id), [second.id, first.id]);
        const read = await api.read.query(staff(null, {id: first.id}));
        for (const row of [...listed, read]) {
            for (const key of internal) {
                assert.ok(!(key in row), `${key} must not be returned without login`);
            }
        }
        assert.equal(read.status, 'ready');
        assert.equal(read.event_tag_id, EVENT_TAG);
        const limited = (await api.browse.query(staff(null, {}, {event_tag_id: EVENT_TAG, limit: '1'}))).data;
        assert.deepEqual(limited.map(row => row.id), [second.id]);
        // ログインした人には今までどおり
        assert.equal((await api.read.query(staff(SUPER, {id: first.id}))).pdf_key, `albums/${first.id}/j.pdf`);
    });

    it('browse: ログインなしの載せたイベントのアルバムは、だれでも読める Post の写真だけを返す', async function () {
        const now = '2026-12-01 00:00:00';
        const post = (id, extra = {}) => ({id, uuid: id, title: id, slug: id, type: 'post', status: 'published', visibility: 'public', public_post: true, email_recipient_filter: 'all', created_at: now, created_by: ADMIN, ...extra});
        const PUBLIC_POST = 'ddddddddddddddddddddddd1';
        const GROUP_POST = 'ddddddddddddddddddddddd2';
        await database('posts').insert([post(PUBLIC_POST), post(GROUP_POST, {public_post: false})]);
        await database('posts_tags').insert([
            {id: 'fffffffffffffffffffffffa', post_id: PUBLIC_POST, tag_id: EVENT_TAG, sort_order: 0},
            {id: 'fffffffffffffffffffffffb', post_id: GROUP_POST, tag_id: EVENT_TAG, sort_order: 0}
        ]);
        const content = JSON.stringify({photos: [{id: 'p1', url: 'https://x/1.jpg', postId: PUBLIC_POST}, {id: 'p2', url: 'https://x/2.jpg', postId: GROUP_POST}]});
        await api.add.query(staff(SUPER, body(event({event_published: true, content}))));
        const [row] = (await api.browse.query(staff(null, {}, {event_tag_id: EVENT_TAG}))).data;
        assert.deepEqual(JSON.parse(row.content).photos.map(photo => photo.postId), [PUBLIC_POST]);
        await database('posts_tags').del();
    });

    it('PUT（本文あり）の :id は options で受ける', function () {
        assert.ok(api.edit.options.includes('id'));
        assert.ok(api.destroy.options.includes('id'));
    });
    describe('PDF のジョブ（§7 のやり方 B・PR 4）', function () {
        const POST_A = 'dddddddddddddddddddddd01';
        const POST_B = 'dddddddddddddddddddddd02';
        const POST_OTHER_FAMILY = 'dddddddddddddddddddddd03';
        const POST_DRAFT = 'dddddddddddddddddddddd04';
        const photos = (...postIds) => ({photos: postIds.map((postId, i) => ({id: `p${i}`, url: `https://cdn.example/${i}.jpg`, postId}))});
        const post = (id, extra = {}) => ({id, uuid: `00000000-0000-4000-8000-0000000000${id.slice(-2)}`, title: id, slug: id, status: 'published', visibility: 'members', type: 'post', group_id: FAMILY, created_at: '2026-01-01 00:00:00', created_by: FAM_OWNER, email_recipient_filter: 'all', show_title_and_feature_image: true, ...extra});
        const pdfJob = (user, id) => api.pdfJob.query(staff(user, {}, {id}));
        const pdf = (user, id) => api.pdf.query(staff(user, {id}));

        beforeEach(async function () {
            await database('posts').insert([
                post(POST_A),
                post(POST_B),
                post(POST_OTHER_FAMILY, {group_id: OTHER_FAMILY}),
                post(POST_DRAFT, {status: 'draft'})
            ]);
        });

        it('作れるのは直せる人だけ。家族の人（見るだけ）は 403・ほかの家族は 404', async function () {
            const album = await api.add.query(staff(FAM_OWNER, body(family({content: photos(POST_A)}))));
            await rejects(pdfJob(FAM_MEMBER, album.id), 'NoPermissionError');
            await rejects(pdfJob(OUTSIDER, album.id), 'NotFoundError');
            await rejects(pdfJob(null, album.id), 'NoPermissionError');
            const job = await pdfJob(FAM_OWNER, album.id);
            assert.equal(job.status, 'queued');
            assert.equal(job.access_key, undefined);
            assert.equal((await database('social_photo_albums').where({id: album.id}).first()).status, 'rendering');
        });

        it('今も見られる同じ家族の Post だけを固める（ほかの家族・下書きの Post は入れない）', async function () {
            const album = await api.add.query(staff(FAM_OWNER, body(family({content: photos(POST_A, POST_OTHER_FAMILY, POST_DRAFT, POST_A, 'not-an-id')}))));
            const job = await api.pdfJob.query(staff(FAM_OWNER, body({locale: 'zh'}), {id: album.id}));
            const row = await database('social_ai_album_jobs').where({id: job.id}).first();
            assert.deepEqual(JSON.parse(row.post_ids), [POST_A]);
            assert.equal(row.locale, 'zh');
            assert.equal(row.paper, 'a4-landscape');
            assert.equal(row.user_id, FAM_OWNER);
        });

        it('作っている途中なら同じジョブを返す（2 本作らない）', async function () {
            const album = await api.add.query(staff(FAM_OWNER, body(family({content: photos(POST_A)}))));
            const first = await pdfJob(FAM_OWNER, album.id);
            const second = await pdfJob(FAM_OWNER, album.id);
            assert.equal(second.id, first.id);
            assert.equal((await database('social_ai_album_jobs').where({album_id: album.id})).length, 1);
        });

        it('同時に何度押しても動くジョブは 1 つ（アルバムの行を forUpdate で押さえてから確かめる）', async function () {
            const album = await api.add.query(staff(FAM_OWNER, body(family({content: photos(POST_A)}))));
            const builder = require('knex/lib/query/querybuilder');
            const spy = sinon.spy(builder.prototype, 'forUpdate');
            try {
                const jobs = await Promise.all([1, 2, 3, 4, 5].map(() => pdfJob(FAM_OWNER, album.id)));
                assert.equal(new Set(jobs.map(job => job.id)).size, 1);
                assert.equal((await database('social_ai_album_jobs').where({album_id: album.id})).length, 1);
                // MySQL では確かめと作るの間に別の要求が割り込めるので、アルバムの行の lock が要る（sqlite は lock を無視する）
                assert.ok(spy.thisValues.some(qb => qb._single && qb._single.table === 'social_photo_albums'), 'album row must be locked');
            } finally {
                spy.restore();
            }
        });

        describe('プロジェクトのアルバム（§9「プロジェクトから」・PR 6c）', function () {
            const GALLERY_IMAGE = 'aaaaaaaaaaaaaaaaaaaaab01';
            const GALLERY_VIDEO = 'aaaaaaaaaaaaaaaaaaaaab02';
            const GALLERY_OTHER = 'aaaaaaaaaaaaaaaaaaaaab03';
            const gallery = id => ({id: `gallery:${id}`, url: `https://cdn.example/${id}.jpg`, postId: `gallery:${id}`});
            const content = () => ({photos: [
                {id: `${POST_A}:0`, url: 'https://cdn.example/a.jpg', postId: POST_A},
                {id: `${POST_OTHER_FAMILY}:0`, url: 'https://cdn.example/o.jpg', postId: POST_OTHER_FAMILY},
                {id: `${POST_B}:0`, url: 'https://cdn.example/b.jpg', postId: POST_B},
                gallery(GALLERY_IMAGE),
                gallery(GALLERY_VIDEO),
                gallery(GALLERY_OTHER)
            ]});
            const now = '2026-01-01 00:00:00';

            beforeEach(async function () {
                await database('social_ai_project_links').del();
                await database('social_media_assets').del();
                // POST_A・POST_OTHER_FAMILY をプロジェクトに入れる（POST_B は入れない）
                await database('social_ai_project_links').insert([POST_A, POST_OTHER_FAMILY].map((postId, i) => ({
                    id: `fffffffffffffffffffff${i}0${i}`, project_id: PROJECT_FAMILY, link_type: 'post', link_id: postId, created_at: now
                })));
                const asset = (id, extra) => ({id, storage_key: `k/${id}`, storage_url: `https://cdn.example/${id}.jpg`, asset_type: 'image', owner_scope: 'chart_jobs', project_id: PROJECT_FAMILY, user_id: FAM_OWNER, created_at: now, ...extra});
                await database('social_media_assets').insert([
                    asset(GALLERY_IMAGE, {display_name: '海の写真'}),
                    asset(GALLERY_VIDEO, {asset_type: 'video'}),
                    asset(GALLERY_OTHER, {project_id: PROJECT_OWN})
                ]);
            });

            it('PDF を作れる。固めるのは、入れた記事（同じ家族）とプロジェクトの画像だけ', async function () {
                const album = await api.add.query(staff(FAM_OWNER, body(project(PROJECT_FAMILY, {content: content()}))));
                const job = await pdfJob(FAM_OWNER, album.id);
                assert.equal(job.status, 'queued');
                const row = await database('social_ai_album_jobs').where({id: job.id}).first();
                assert.deepEqual(JSON.parse(row.post_ids), [POST_A, `gallery:${GALLERY_IMAGE}`]);
            });

            it('作れるのはプロジェクトを直せる人だけ。見るだけの人は 403・見られない人は 404', async function () {
                const album = await api.add.query(staff(FAM_OWNER, body(project(PROJECT_FAMILY, {content: content()}))));
                await rejects(pdfJob(FAM_MEMBER, album.id), 'NoPermissionError');
                await rejects(pdfJob(OUTSIDER, album.id), 'NotFoundError');
                await rejects(pdfJob(null, album.id), 'NoPermissionError');
            });

            it('read: 見るだけの人には見られる写真だけ（入れていない記事・ビデオ・ほかのプロジェクトの画像は外す）', async function () {
                const album = await api.add.query(staff(FAM_OWNER, body(project(PROJECT_FAMILY, {content: content()}))));
                const forMember = JSON.parse((await api.read.query(staff(FAM_MEMBER, {id: album.id}))).content);
                assert.deepEqual(forMember.photos.map(photo => photo.postId), [POST_A, `gallery:${GALLERY_IMAGE}`]);
                assert.equal(JSON.parse((await api.read.query(staff(FAM_OWNER, {id: album.id}))).content).photos.length, 6);
                await rejects(api.read.query(staff(OUTSIDER, {id: album.id})), 'NotFoundError');
                await rejects(api.read.query(staff(null, {id: album.id})), 'NotFoundError');
            });

            it('pdf: メンバーには渡す。画像の行を消す・記事をプロジェクトから外すと stale', async function () {
                const album = await api.add.query(staff(FAM_OWNER, body(project(PROJECT_FAMILY, {content: content()}))));
                const job = await pdfJob(FAM_OWNER, album.id);
                const key = `albums/${album.id}/${job.id}.pdf`;
                const ready = async () => {
                    await database('social_ai_album_jobs').where({id: job.id}).update({status: 'completed', pdf_key: key, page_count: 3});
                    await database('social_photo_albums').where({id: album.id}).update({status: 'ready', pdf_key: key});
                };
                await ready();
                assert.equal((await pdf(FAM_MEMBER, album.id)).pdf_key, key);
                await rejects(pdf(OUTSIDER, album.id), 'NotFoundError');
                await rejects(pdf(null, album.id), 'NotFoundError');

                await database('social_media_assets').where({id: GALLERY_IMAGE}).del();
                const gone = await pdf(FAM_MEMBER, album.id);
                assert.equal(gone.status, 'stale');
                assert.equal(gone.pdf_key, null);

                await database('social_media_assets').insert({id: GALLERY_IMAGE, storage_key: 'k/x', storage_url: 'u', asset_type: 'image', owner_scope: 'chart_jobs', project_id: PROJECT_FAMILY, user_id: FAM_OWNER, created_at: now});
                await ready();
                assert.equal((await pdf(FAM_MEMBER, album.id)).status, 'ready');
                await database('social_ai_project_links').where({link_id: POST_A}).del();
                assert.equal((await pdf(FAM_MEMBER, album.id)).status, 'stale');
            });
        });

        it('read・browse: 直せない人には見られる Post の写真だけを返す（直せる人には元のまま）', async function () {
            const content = photos(POST_A, POST_OTHER_FAMILY);
            const album = await api.add.query(staff(SUPER, body(event({content, event_published: true}))));
            // イベントのアルバム: どれもイベントのタグが無く public でもないので、直せない人には写真が 0 枚
            const forOutsider = JSON.parse((await api.read.query(staff(OUTSIDER, {id: album.id}))).content);
            assert.deepEqual(forOutsider.photos, []);
            const listed = (await api.browse.query(staff(OUTSIDER))).data.find(row => row.id === album.id);
            assert.ok(!listed.content.includes(POST_A) && !listed.content.includes(POST_OTHER_FAMILY));
            // 作った人（直せる人）には元のまま（直す画面が壊れない）
            assert.equal(JSON.parse((await api.read.query(staff(SUPER, {id: album.id}))).content).photos.length, 2);

            // 家族のアルバム: 見るだけの家族の人には同じ家族の公開済みの Post だけ
            const fam = await api.add.query(staff(FAM_OWNER, body(family({content: photos(POST_A, POST_OTHER_FAMILY, POST_DRAFT)}))));
            const forMember = JSON.parse((await api.read.query(staff(FAM_MEMBER, {id: fam.id}))).content);
            assert.deepEqual(forMember.photos.map(photo => photo.postId), [POST_A]);
            assert.equal(JSON.parse((await api.read.query(staff(FAM_OWNER, {id: fam.id}))).content).photos.length, 3);
        });

        it('写真の上限: 冊子 100 枚・1 枚もの 20 枚', async function () {
            const many = n => ({photos: Array.from({length: n}, (_, i) => ({id: `p${i}`, url: `https://cdn.example/${i}.jpg`, postId: POST_A}))});
            const poster = await api.add.query(staff(FAM_OWNER, body(family({kind: 'poster', content: many(21)}))));
            await rejects(pdfJob(FAM_OWNER, poster.id), 'ValidationError');
            const book = await api.add.query(staff(FAM_OWNER, body(family({content: many(101)}))));
            await rejects(pdfJob(FAM_OWNER, book.id), 'ValidationError');
            const ok = await api.add.query(staff(FAM_OWNER, body(family({content: many(100)}))));
            assert.equal((await pdfJob(FAM_OWNER, ok.id)).status, 'queued');
        });

        it('pdf: 見られる人だけ。ready で Post がみな見られれば pdf_key を返す', async function () {
            const album = await api.add.query(staff(FAM_OWNER, body(family({content: photos(POST_A, POST_B)}))));
            const job = await pdfJob(FAM_OWNER, album.id);
            const key = `albums/${album.id}/${job.id}.pdf`;
            await database('social_ai_album_jobs').where({id: job.id}).update({status: 'completed', pdf_key: key, page_count: 3});
            await database('social_photo_albums').where({id: album.id}).update({status: 'ready', pdf_key: key});

            const forMember = await pdf(FAM_MEMBER, album.id);
            assert.equal(forMember.status, 'ready');
            assert.equal(forMember.pdf_key, key);
            assert.equal(forMember.can_make, false);
            // 印刷の依頼は作った人だけ（PR 5）
            assert.equal(forMember.can_order, false);
            assert.equal((await pdf(FAM_OWNER, album.id)).can_order, true);
            assert.equal(forMember.job.page_count, 3);
            assert.equal((await pdf(FAM_OWNER, album.id)).can_make, true);
            // 家族の外の人・ログインしていない人には「無い」
            await rejects(pdf(OUTSIDER, album.id), 'NotFoundError');
            await rejects(pdf(null, album.id), 'NotFoundError');
        });

        it('pdf: 元の Post が非公開（下書き）になったら PDF を渡さず stale にする', async function () {
            const album = await api.add.query(staff(FAM_OWNER, body(family({content: photos(POST_A, POST_B)}))));
            const job = await pdfJob(FAM_OWNER, album.id);
            const key = `albums/${album.id}/${job.id}.pdf`;
            await database('social_ai_album_jobs').where({id: job.id}).update({status: 'completed', pdf_key: key, page_count: 3});
            await database('social_photo_albums').where({id: album.id}).update({status: 'ready', pdf_key: key});
            await database('posts').where({id: POST_B}).update({status: 'draft'});

            const result = await pdf(FAM_MEMBER, album.id);
            assert.equal(result.status, 'stale');
            assert.equal(result.pdf_key, null);
            assert.equal((await database('social_photo_albums').where({id: album.id}).first()).status, 'stale');
            // 消された Post でも同じ
            await database('posts').where({id: POST_B}).update({status: 'published'});
            await database('social_photo_albums').where({id: album.id}).update({status: 'ready'});
            await database('posts').where({id: POST_A}).del();
            assert.equal((await pdf(FAM_OWNER, album.id)).status, 'stale');
        });

        describe('携帯で拡大して見る（§13・PR 8）', function () {
            let dziSeq = 0;
            const dziRow = (albumId, sourcePath, extra = {}) => ({id: `ffffffffffffffffffff${String(dziSeq += 1).padStart(4, '0')}`, album_id: albumId, status: 'completed',
                is_public: false, progress: 100, source_path: sourcePath, publication_name: 'a', edition: '', created_at: '2026-12-13 00:00:00', created_by: FAM_OWNER,
                updated_at: '2026-12-13 00:00:00', updated_by: FAM_OWNER, pages: JSON.stringify([{pageNum: 1, width: 10, height: 20, dziUrl: 'https://cdn.example/deepzoom-jobs/x/dzi/page-1.dzi'}]), ...extra});
            const readyAlbum = async () => {
                const album = await api.add.query(staff(FAM_OWNER, body(family({content: photos(POST_A, POST_B)}))));
                const job = await pdfJob(FAM_OWNER, album.id);
                const key = `albums/${album.id}/${job.id}.pdf`;
                await database('social_ai_album_jobs').where({id: job.id}).update({status: 'completed', pdf_key: key, page_count: 1});
                await database('social_photo_albums').where({id: album.id}).update({status: 'ready', pdf_key: key});
                return {album, key};
            };

            beforeEach(async function () {
                await database('social_ai_dzi_jobs').del();
            });

            it('今の PDF の DZI ができていれば、見られる人に zoom.pages を返す。ほかの人は 404', async function () {
                const {album, key} = await readyAlbum();
                assert.deepEqual((await pdf(FAM_MEMBER, album.id)).zoom, {status: 'none', progress: 0, job_id: null, page_count: 0});
                await database('social_ai_dzi_jobs').insert(dziRow(album.id, `album-pdf:${key}`, {status: 'running', progress: 40, pages: null}));
                const running = (await pdf(FAM_MEMBER, album.id)).zoom;
                assert.equal(running.status, 'running');
                assert.equal(running.pages, undefined);
                await database('social_ai_dzi_jobs').where({album_id: album.id}).update({status: 'completed', progress: 100, pages: dziRow('', '').pages});
                const zoom = (await pdf(FAM_MEMBER, album.id)).zoom;
                assert.equal(zoom.status, 'ready');
                assert.equal(zoom.page_count, 1);
                assert.equal(zoom.pages[0].dziUrl, 'https://cdn.example/deepzoom-jobs/x/dzi/page-1.dzi');
                await rejects(pdf(OUTSIDER, album.id), 'NotFoundError');
                await rejects(pdf(null, album.id), 'NotFoundError');
            });

            it('前の PDF の DZI・removing の DZI は今のものにしない', async function () {
                const {album} = await readyAlbum();
                await database('social_ai_dzi_jobs').insert(dziRow(album.id, `album-pdf:albums/${album.id}/old.pdf`));
                assert.equal((await pdf(FAM_OWNER, album.id)).zoom.status, 'none');
            });

            it('元の Post が見られなくなったら（stale）pages を返さず、DZI を removing にする', async function () {
                const {album, key} = await readyAlbum();
                await database('social_ai_dzi_jobs').insert(dziRow(album.id, `album-pdf:${key}`));
                await database('posts').where({id: POST_B}).update({status: 'draft'});
                const result = await pdf(FAM_MEMBER, album.id);
                assert.equal(result.status, 'stale');
                assert.equal(result.zoom.pages, undefined);
                assert.equal(result.zoom.status, 'none');
                assert.equal((await database('social_ai_dzi_jobs').where({album_id: album.id}).first()).status, 'removing');
            });

            it('PDF を作り直している間（rendering）は、DZI ができていても ready と言わない（pages を返せないので）', async function () {
                const {album, key} = await readyAlbum();
                await database('social_ai_dzi_jobs').insert(dziRow(album.id, `album-pdf:${key}`));
                await database('social_photo_albums').where({id: album.id}).update({status: 'rendering'});
                const result = await pdf(FAM_MEMBER, album.id);
                assert.equal(result.pdf_key, null);
                assert.equal(result.zoom.pages, undefined);
                assert.equal(result.zoom.status, 'none');
            });

            it('browse の zoom_ready: 今の PDF の DZI ができたアルバムだけ真', async function () {
                const {album, key} = await readyAlbum();
                const other = await readyAlbum();
                await database('social_ai_dzi_jobs').insert([dziRow(album.id, `album-pdf:${key}`), dziRow(other.album.id, `album-pdf:albums/${other.album.id}/old.pdf`)]);
                const rows = (await api.browse.query(staff(FAM_MEMBER, {}, {group_id: FAMILY}))).data;
                const ready = Object.fromEntries(rows.map(row => [row.id, row.zoom_ready]));
                assert.equal(ready[album.id], true);
                assert.equal(ready[other.album.id], false);
            });

            it('アルバムを消すと DZI を removing にする（deepzoom worker がタイルを消す）', async function () {
                const {album, key} = await readyAlbum();
                await database('social_ai_dzi_jobs').insert(dziRow(album.id, `album-pdf:${key}`));
                await api.destroy.query(staff(FAM_OWNER, {}, {id: album.id}));
                assert.deepEqual((await database('social_ai_dzi_jobs').where({album_id: album.id})).map(row => row.status), ['removing']);
            });
        });

        it('pdf: 作っている途中は pdf_key を返さない', async function () {
            const album = await api.add.query(staff(FAM_OWNER, body(family({content: photos(POST_A)}))));
            await pdfJob(FAM_OWNER, album.id);
            const result = await pdf(FAM_OWNER, album.id);
            assert.equal(result.status, 'rendering');
            assert.equal(result.pdf_key, null);
            assert.equal(result.job.status, 'queued');
        });

        it('アルバムを消すと、ジョブの行を消して片付けのジョブを置く（PDF は worker が消す）', async function () {
            const album = await api.add.query(staff(FAM_OWNER, body(family({content: photos(POST_A)}))));
            const job = await pdfJob(FAM_OWNER, album.id);
            await database('social_photo_albums').where({id: album.id}).update({status: 'ready', pdf_key: `albums/${album.id}/${job.id}.pdf`});
            await api.destroy.query(staff(FAM_OWNER, {}, {id: album.id}));
            const jobs = await database('social_ai_album_jobs').where({album_id: album.id});
            assert.deepEqual(jobs.map(row => [row.action, row.status]), [['cleanup', 'queued']]);
            // PDF もジョブも無いアルバムは片付けを置かない
            const plain = await api.add.query(staff(FAM_OWNER, body(family())));
            await api.destroy.query(staff(FAM_OWNER, {}, {id: plain.id}));
            assert.equal((await database('social_ai_album_jobs').where({album_id: plain.id})).length, 0);
        });

        describe('カレンダー（album-calendar-plan §5a・PR 0）', function () {
            const CAL = {year: 2027, startMonth: 1, holidays: 'jp', markDate: '2027-05-03'};
            const calPhotos = (n, postId = POST_A, start = 0) => Array.from({length: n}, (_, i) => ({id: `${postId}:${start + i}`, url: `https://cdn.example/${start + i}.jpg`, postId}));
            const calendar = (list, extra = {}) => ({version: 1, template: 'calendar', calendar: CAL, title: '2027 年', photos: list, ...extra});
            const calendarAlbum = (list, extra = {}) => family({template: 'calendar', content: calendar(list), ...extra});
            const edit = (user, id, payload) => api.edit.query(staff(user, body(payload), {id}));
            // 前に保存した（今の画面より前・写真が減った）11 枚のカレンダーの行。add は断るので表に直に置く
            const insertShortCalendar = async (list) => {
                const id = 'cccccccccccccccccccc0001';
                await database('social_photo_albums').insert({
                    id, owner_id: FAM_OWNER, group_id: FAMILY, title: '古いカレンダー', kind: 'book', template: 'calendar', paper: 'a3-portrait',
                    content: JSON.stringify(calendar(list)), status: 'draft', event_published: false, created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00'
                });
                return id;
            };
            const rejectsShort = (promise, missing) => assert.rejects(promise, (error) => {
                assert.equal(error.errorType, 'ValidationError', `${error.errorType}: ${error.message}`);
                assert.equal(error.message, 'A calendar album needs at least 12 photos.');
                assert.equal(error.context, missing);
                return true;
            });

            it('最小の数は 1 か所（CALENDAR_MIN_PHOTOS = 12）', function () {
                const albumJobs = require('../../../../core/server/api/endpoints/utils/photo-album-jobs');
                assert.equal(albumJobs.CALENDAR_MIN_PHOTOS, 12);
            });

            it('add: 11 枚のカレンダーは 422（行を作らない）・12 枚は通る', async function () {
                await rejectsShort(api.add.query(staff(FAM_OWNER, body(calendarAlbum(calPhotos(11))))), 1);
                assert.equal((await database('social_photo_albums')).length, 0);
                const ok = await api.add.query(staff(FAM_OWNER, body(calendarAlbum(calPhotos(12)))));
                assert.equal(JSON.parse(ok.content).photos.length, 12);
            });

            it('add: 見られない Post（ほかの家族・下書き）の写真は数えない', async function () {
                const list = [...calPhotos(10), ...calPhotos(1, POST_OTHER_FAMILY), ...calPhotos(1, POST_DRAFT)];
                await rejectsShort(api.add.query(staff(FAM_OWNER, body(calendarAlbum(list)))), 2);
            });

            it('pdf-job: 11 枚のカレンダーは 422（ジョブを置かない）・12 枚は通る', async function () {
                const id = await insertShortCalendar(calPhotos(11));
                await rejectsShort(pdfJob(FAM_OWNER, id), 1);
                assert.equal((await database('social_ai_album_jobs').where({album_id: id})).length, 0);
                assert.equal((await database('social_photo_albums').where({id}).first()).status, 'draft');
                const ok = await api.add.query(staff(FAM_OWNER, body(calendarAlbum(calPhotos(12)))));
                assert.equal((await pdfJob(FAM_OWNER, ok.id)).status, 'queued');
            });

            it('pdf-job: 12 枚のうち 1 つの Post が非公開になったら 422', async function () {
                const album = await api.add.query(staff(FAM_OWNER, body(calendarAlbum([...calPhotos(11), ...calPhotos(1, POST_B)]))));
                await database('posts').where({id: POST_B}).update({status: 'draft'});
                await rejectsShort(pdfJob(FAM_OWNER, album.id), 1);
                assert.equal((await database('social_ai_album_jobs').where({album_id: album.id})).length, 0);
            });

            it('edit: 12 枚から 11 枚に減らすと 422（行は変えない）', async function () {
                const album = await api.add.query(staff(FAM_OWNER, body(calendarAlbum(calPhotos(12)))));
                await rejectsShort(edit(FAM_OWNER, album.id, {content: calendar(calPhotos(11))}), 1);
                assert.equal(JSON.parse((await database('social_photo_albums').where({id: album.id}).first()).content).photos.length, 12);
            });

            it('edit: ほかの型の 11 枚をカレンダーに変えると 422', async function () {
                const album = await api.add.query(staff(FAM_OWNER, body(family({content: {template: 'classic', photos: calPhotos(11)}}))));
                await rejectsShort(edit(FAM_OWNER, album.id, {template: 'calendar', content: calendar(calPhotos(11))}), 1);
            });

            it('edit: 12 枚のカレンダーへの保存は通る（写真の入れ替え・ほかの型から）', async function () {
                const album = await api.add.query(staff(FAM_OWNER, body(calendarAlbum(calPhotos(12)))));
                const changed = await edit(FAM_OWNER, album.id, {content: calendar(calPhotos(12, POST_B))});
                assert.equal(JSON.parse(changed.content).photos[0].postId, POST_B);
                const other = await api.add.query(staff(FAM_OWNER, body(family({content: {template: 'classic', photos: calPhotos(12)}}))));
                const switched = await edit(FAM_OWNER, other.id, {template: 'calendar', content: calendar(calPhotos(12))});
                assert.equal(JSON.parse(switched.content).template, 'calendar');
            });

            it('edit: 11 枚のまま題名だけを替えた content つきの保存（今の名前だけ保存）と title だけの保存は通る', async function () {
                const list = calPhotos(11);
                const id = await insertShortCalendar(list);
                // front の useAlbumSaveAndPdf の renameOnly と同じ形: {title, content: 保存済みの content の題名だけを替えたもの}
                const renamed = await edit(FAM_OWNER, id, {title: '新しい名前', content: JSON.stringify(calendar(list, {title: '新しい名前'}))});
                assert.equal(renamed.title, '新しい名前');
                assert.equal(JSON.parse(renamed.content).title, '新しい名前');
                // 文字・形の選び直しも写真と型が同じなら通す
                await edit(FAM_OWNER, id, {content: calendar(list, {subtitle: '家族', look: 'warm', calendar: {...CAL, startMonth: 4}})});
                const titleOnly = await edit(FAM_OWNER, id, {title: 'もう 1 回'});
                assert.equal(titleOnly.title, 'もう 1 回');
                // 写真の並びを変えたら断る
                await rejectsShort(edit(FAM_OWNER, id, {content: calendar([...list].reverse())}), 1);
            });

            it('edit: 写真の id を保ったまま元の Post を見られないもの（下書き・ほかの家族・gallery:）に替えると 422', async function () {
                const album = await api.add.query(staff(FAM_OWNER, body(calendarAlbum(calPhotos(12)))));
                const swap = postId => calPhotos(12).map((photo, i) => (i === 11 ? {...photo, postId} : photo));
                await rejectsShort(edit(FAM_OWNER, album.id, {content: calendar(swap(POST_DRAFT))}), 1);
                await rejectsShort(edit(FAM_OWNER, album.id, {content: calendar(swap(POST_OTHER_FAMILY))}), 1);
                await rejectsShort(edit(FAM_OWNER, album.id, {content: calendar(swap('gallery:aaaaaaaaaaaaaaaaaaaaab01'))}), 1);
                assert.ok(JSON.parse((await database('social_photo_albums').where({id: album.id}).first()).content).photos.every(photo => photo.postId === POST_A));
            });

            it('edit: id の無い写真があれば、前と同じ形でも確かめる', async function () {
                const list = calPhotos(11).map(photo => ({url: photo.url, postId: photo.postId}));
                const id = await insertShortCalendar(list);
                await rejectsShort(edit(FAM_OWNER, id, {content: calendar(list, {title: '新しい名前'})}), 1);
                // id のある 11 枚の名前だけ保存は今どおり通る
                const withIds = calPhotos(11);
                await database('social_photo_albums').where({id}).update({content: JSON.stringify(calendar(withIds))});
                const renamed = await edit(FAM_OWNER, id, {title: '新しい名前', content: JSON.stringify(calendar(withIds, {title: '新しい名前'}))});
                assert.equal(renamed.title, '新しい名前');
            });

            describe('1 枚カレンダー（calendar-sheet。§10）', function () {
                const sheet = (list, extra = {}) => calendar(list, {template: 'calendar-sheet', ...extra});
                const sheetAlbum = list => family({kind: 'poster', template: 'calendar-sheet', paper: 'a3-portrait', content: sheet(list)});

                it('型の一覧は 1 か所（CALENDAR_TEMPLATES に calendar と calendar-sheet）', function () {
                    const albumJobs = require('../../../../core/server/api/endpoints/utils/photo-album-jobs');
                    assert.deepEqual([...albumJobs.CALENDAR_TEMPLATES].sort(), ['calendar', 'calendar-sheet']);
                });

                it('add: 11 枚は 422・12 枚は通る', async function () {
                    await rejectsShort(api.add.query(staff(FAM_OWNER, body(sheetAlbum(calPhotos(11))))), 1);
                    assert.equal((await database('social_photo_albums')).length, 0);
                    const ok = await api.add.query(staff(FAM_OWNER, body(sheetAlbum(calPhotos(12)))));
                    assert.equal((await pdfJob(FAM_OWNER, ok.id)).status, 'queued');
                });

                it('pdf-job: 11 枚は 422・21 枚は今の上限（1 枚もの 20 枚）で 422', async function () {
                    const id = await insertShortCalendar(calPhotos(11));
                    await database('social_photo_albums').where({id}).update({kind: 'poster', template: 'calendar-sheet', content: JSON.stringify(sheet(calPhotos(11)))});
                    await rejectsShort(pdfJob(FAM_OWNER, id), 1);
                    const many = await api.add.query(staff(FAM_OWNER, body(sheetAlbum(calPhotos(21)))));
                    await assert.rejects(pdfJob(FAM_OWNER, many.id), error => error.errorType === 'ValidationError' && error.message === 'A poster album can have up to 20 photos.');
                    assert.equal((await database('social_ai_album_jobs')).length, 0);
                });

                it('edit: 12 枚から 11 枚・ほかの型から 11 枚の calendar-sheet は 422、名前だけ保存は通る', async function () {
                    const album = await api.add.query(staff(FAM_OWNER, body(sheetAlbum(calPhotos(12)))));
                    await rejectsShort(edit(FAM_OWNER, album.id, {content: sheet(calPhotos(11))}), 1);
                    const other = await api.add.query(staff(FAM_OWNER, body(family({kind: 'poster', content: {template: 'kinen', photos: calPhotos(11)}}))));
                    await rejectsShort(edit(FAM_OWNER, other.id, {content: sheet(calPhotos(11))}), 1);
                    // 冊子のカレンダーから 1 枚カレンダーへの型の変更も確かめる
                    const id = await insertShortCalendar(calPhotos(11));
                    await rejectsShort(edit(FAM_OWNER, id, {content: sheet(calPhotos(11))}), 1);
                    await database('social_photo_albums').where({id}).update({kind: 'poster', template: 'calendar-sheet', content: JSON.stringify(sheet(calPhotos(11)))});
                    const renamed = await edit(FAM_OWNER, id, {title: '新しい名前', content: JSON.stringify(sheet(calPhotos(11), {title: '新しい名前'}))});
                    assert.equal(renamed.title, '新しい名前');
                });

                it('ほかの 1 枚ものの型（記念の 1 枚）は 1 枚でも今どおり', async function () {
                    const album = await api.add.query(staff(FAM_OWNER, body(family({kind: 'poster', template: 'kinen', paper: 'a3-portrait', content: {template: 'kinen', photos: calPhotos(1)}}))));
                    await edit(FAM_OWNER, album.id, {content: {template: 'kinen', photos: calPhotos(1, POST_B)}});
                    assert.equal((await pdfJob(FAM_OWNER, album.id)).status, 'queued');
                });
            });

            it('ほかの型は 1 枚でも今どおり（add・edit・pdf-job）', async function () {
                const album = await api.add.query(staff(FAM_OWNER, body(family({content: {template: 'classic', photos: calPhotos(1)}}))));
                await edit(FAM_OWNER, album.id, {content: {template: 'nenpyo', photos: calPhotos(1)}});
                assert.equal((await pdfJob(FAM_OWNER, album.id)).status, 'queued');
            });

            it('見るだけの家族の人に返す content にも calendar（markDate を含む）が残る', async function () {
                const album = await api.add.query(staff(FAM_OWNER, body(calendarAlbum(calPhotos(12)))));
                const forMember = JSON.parse((await api.read.query(staff(FAM_MEMBER, {id: album.id}))).content);
                assert.deepEqual(forMember.calendar, CAL);
            });
        });

        it('ジョブの欄（pdf_key・status）は edit から変えられないまま', async function () {
            const album = await api.add.query(staff(FAM_OWNER, body(family())));
            await rejects(api.edit.query(staff(FAM_OWNER, body({pdf_key: 'albums/x.pdf'}), {id: album.id})), 'ValidationError');
            await rejects(api.edit.query(staff(FAM_OWNER, body({status: 'ready'}), {id: album.id})), 'ValidationError');
        });
    });
});
