const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');

const endpointPath = require.resolve('../../../../core/server/api/endpoints/post-media-public');

// ログインなしの Post の写真・ビデオ。tag（slug）で、そのタグの付いた Post の写真だけに絞る。
// docs/planning/event-page-plan.md（front）の PR 1。

const id = (prefix, n) => `${prefix}${String(n).padStart(24 - prefix.length, '0')}`;
const NOW = '2026-12-07 00:00:00';

describe('Unit: post-media-public', function () {
    let database;
    let api;

    const load = () => {
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && parent.filename === endpointPath && request === '../../data/db') {
                return {knex: database};
            }
            return originalLoad.call(this, request, parent, isMain);
        });
        try {
            delete require.cache[endpointPath];
            return require(endpointPath);
        } finally {
            stub.restore();
            delete require.cache[endpointPath];
        }
    };

    const browse = (options = {}) => api.browse.query({options});

    const addPost = async (n, {status = 'published', visibility = 'public', publicPost = true, type = 'post', tags = []} = {}) => {
        const postId = id('a', n);
        await database('posts').insert({
            id: postId,
            uuid: `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`,
            title: `post ${n}`,
            slug: `post-${n}`,
            type,
            status,
            visibility,
            public_post: publicPost,
            published_at: `2026-12-0${n} 00:00:00`,
            email_recipient_filter: 'all',
            created_at: NOW,
            created_by: id('u', 1)
        });
        await database('post_media').insert({
            id: id('m', n),
            post_id: postId,
            media_type: 'image',
            source_url: `https://example.com/${n}.jpg`,
            source_url_hash: `hash-${n}`,
            sort_order: 0,
            created_at: NOW,
            updated_at: NOW
        });
        for (const [index, slug] of tags.entries()) {
            await database('posts_tags').insert({id: id(`t${n}`, index), post_id: postId, tag_id: id('g', slug.length + slug.charCodeAt(slug.length - 1)), sort_order: index});
        }
    };

    before(async function () {
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const table of ['posts', 'tags', 'posts_tags', 'post_media']) {
            await commands.createTable(table, database, schema[table]);
        }
        api = load();
    });

    after(async function () {
        await database.destroy();
    });

    beforeEach(async function () {
        for (const table of ['posts_tags', 'post_media', 'tags', 'posts']) {
            await database(table).del();
        }
        for (const slug of ['hash-event-cruise-2026-12', 'news', 'hash-event-other']) {
            await database('tags').insert({id: id('g', slug.length + slug.charCodeAt(slug.length - 1)), name: slug, slug, visibility: slug.startsWith('hash-') ? 'internal' : 'public', created_at: NOW, created_by: id('u', 1)});
        }
        // 1: イベントのタグが最初 / 2: イベントのタグが 2 番目 / 3: ほかのタグだけ / 4: タグなし / 5: イベントのタグだが下書き
        await addPost(1, {tags: ['hash-event-cruise-2026-12', 'news']});
        await addPost(2, {tags: ['news', 'hash-event-cruise-2026-12']});
        await addPost(3, {tags: ['hash-event-other']});
        await addPost(4);
        await addPost(5, {status: 'draft', tags: ['hash-event-cruise-2026-12']});
    });

    it('tag が無ければ今のまま（公開の Post の写真をすべて）', async function () {
        const result = await browse();
        assert.deepEqual(result.data.map(row => row.post_id).sort(), [id('a', 1), id('a', 2), id('a', 3), id('a', 4)]);
        assert.equal(result.meta.pagination.total, 4);
    });

    it('公開の条件（status / visibility / public_post / type）を満たさない Post の写真は返さない', async function () {
        await addPost(6, {status: 'sent'});
        await addPost(7, {visibility: 'members'});
        await addPost(8, {visibility: 'paid'});
        await addPost(9, {publicPost: false});
        await addPost(10, {type: 'page'});
        // status=draft の Post 5 は beforeEach で入っている
        const result = await browse();
        assert.deepEqual(result.data.map(row => row.post_id).sort(), [id('a', 1), id('a', 2), id('a', 3), id('a', 4)]);
        assert.equal(result.meta.pagination.total, 4);
    });

    it('公開 Post media は group_id / post_id / project_id のスコープを受け付けない', function () {
        for (const option of ['group_id', 'post_id', 'project_id']) {
            assert.equal(api.browse.options.includes(option), false, option);
        }
    });

    it('tag（内部タグの slug）の付いた公開の Post の写真だけ（最初のタグでなくても）', async function () {
        const result = await browse({tag: 'hash-event-cruise-2026-12'});
        assert.deepEqual(result.data.map(row => row.post_id), [id('a', 2), id('a', 1)]);
        assert.equal(result.meta.pagination.total, 2);
    });

    it('どの Post にも付いていないタグなら空', async function () {
        const result = await browse({tag: 'hash-event-none'});
        assert.deepEqual(result.data, []);
        assert.equal(result.meta.pagination.total, 0);
    });

    it('slug の形でない tag は 422（ValidationError）', async function () {
        for (const tag of ['#event-cruise', 'Hash-Event', 'tag:news', 'a b', 'news,other', `x${'a'.repeat(191)}`]) {
            await assert.rejects(browse({tag}), error => error.errorType === 'ValidationError' && error.statusCode === 422, tag);
        }
    });

    it('options に tag がある', function () {
        assert.ok(api.browse.options.includes('tag'));
    });
});
