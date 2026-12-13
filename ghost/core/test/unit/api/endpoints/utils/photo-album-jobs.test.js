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
        for (const table of ['posts', 'posts_tags']) {
            const columns = Object.fromEntries(Object.entries(schema[table])
                .map(([key, value]) => [key, value && value.references ? {...value, references: undefined, cascadeDelete: undefined} : value]));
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
        await db('posts_tags').insert([tag(1, P_EVENT_PUBLIC, EVENT_TAG), tag(2, P_EVENT_MEMBERS, EVENT_TAG), tag(3, P_PUBLIC_OTHER_TAG, OTHER_TAG), tag(4, P_EVENT_PRIVATE_GROUP, EVENT_TAG), tag(5, P_EVENT_PAGE, EVENT_TAG)]);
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

    it('範囲の無いアルバム（プロジェクト・壊れた行）は何も読ませない（PR 6c で決める）', async function () {
        assert.deepEqual(await ids({project_id: PROJECT}), []);
        assert.deepEqual(await ids({}), []);
    });
});
