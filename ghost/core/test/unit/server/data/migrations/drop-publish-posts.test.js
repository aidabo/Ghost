// 2026-12-05 の drop-publish-posts: publish_posts を（在るときだけ）消し、publishcontent の権限と役割の結び付きも消す。
// 何度流しても同じ。新しい DB（schema.js・fixtures.json）にも publish_posts の表・権限が作られない。
const assert = require('assert/strict');
const knex = require('knex').default;

const migration = require('../../../../../core/server/data/migrations/versions/5.116/2026-12-05-00-00-00-drop-publish-posts');
const schema = require('../../../../../core/server/data/schema/schema');
const fixtures = require('../../../../../core/server/data/schema/fixtures/fixtures.json');

describe('migration: drop-publish-posts', function () {
    let db;

    beforeEach(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        await db.schema.createTable('posts', t => t.string('id').primary());
        await db.schema.createTable('publish_posts', (t) => {
            t.string('id').primary();
            t.string('post_id').references('posts.id');
        });
        await db.schema.createTable('permissions', (t) => {
            t.string('id').primary();
            t.string('object_type');
        });
        await db.schema.createTable('permissions_roles', (t) => {
            t.string('id').primary();
            t.string('role_id');
            t.string('permission_id');
        });
        await db.schema.createTable('permissions_users', (t) => {
            t.string('id').primary();
            t.string('user_id');
            t.string('permission_id');
        });
        await db('posts').insert({id: 'post1'});
        await db('publish_posts').insert({id: 'pp1', post_id: 'post1'});
        await db('permissions').insert([
            {id: 'perm-browse', object_type: 'publishcontent'},
            {id: 'perm-edit', object_type: 'publishcontent'},
            {id: 'perm-post', object_type: 'post'}
        ]);
        await db('permissions_roles').insert([
            {id: 'pr1', role_id: 'admin', permission_id: 'perm-browse'},
            {id: 'pr2', role_id: 'super-editor', permission_id: 'perm-edit'},
            {id: 'pr3', role_id: 'admin', permission_id: 'perm-post'}
        ]);
        await db('permissions_users').insert([
            {id: 'pu1', user_id: 'u1', permission_id: 'perm-browse'},
            {id: 'pu2', user_id: 'u1', permission_id: 'perm-post'}
        ]);
    });

    afterEach(async function () {
        await db.destroy();
    });

    it('publish_posts を消し、publishcontent の権限と結び付き（役割・ユーザー）だけを消す（posts・ほかの権限は残る）', async function () {
        await migration.up({connection: db});
        assert.deepEqual(migration.droppedTables, ['publish_posts']);
        assert.equal(await db.schema.hasTable('publish_posts'), false);
        assert.equal(await db.schema.hasTable('posts'), true);
        assert.deepEqual((await db('posts').select('id')).map(r => r.id), ['post1']);
        assert.deepEqual((await db('permissions').select('id')).map(r => r.id), ['perm-post']);
        assert.deepEqual((await db('permissions_roles').select('id')).map(r => r.id), ['pr3']);
        assert.deepEqual((await db('permissions_users').select('id')).map(r => r.id), ['pu2']);
    });

    it('何度流しても同じ（表・権限が無ければ何もしない）', async function () {
        await migration.up({connection: db});
        await migration.up({connection: db});
        assert.equal(await db.schema.hasTable('publish_posts'), false);
        assert.deepEqual((await db('permissions').select('id')).map(r => r.id), ['perm-post']);
    });

    it('戻せない（irreversible）', function () {
        assert.equal(migration.config.irreversible, true);
    });
});

describe('新しい DB に publish_posts の表・権限が作られない', function () {
    it('schema.js に publish_posts が無い', function () {
        assert.equal(Object.prototype.hasOwnProperty.call(schema, 'publish_posts'), false);
    });

    it('fixtures.json に publishcontent の権限と役割の結び付きが無い', function () {
        const permissions = fixtures.models.find(m => m.name === 'Permission').entries;
        assert.deepEqual(permissions.filter(p => p.object_type === 'publishcontent'), []);
        for (const relation of fixtures.relations) {
            for (const [role, objects] of Object.entries(relation.entries)) {
                if (objects && typeof objects === 'object') {
                    assert.equal(Object.prototype.hasOwnProperty.call(objects, 'publishcontent'), false, role);
                }
            }
        }
    });

    it('消す権限の一覧は、古い migration が足した publishcontent の権限を含む', function () {
        const fs = require('fs');
        const path = require('path');
        const dir = path.join(__dirname, '../../../../../core/server/data/migrations/versions/5.116');
        const added = new Set();
        for (const file of fs.readdirSync(dir).filter(f => /publish/.test(f) && /permissions|publishcontent/.test(f))) {
            for (const m of fs.readFileSync(path.join(dir, file), 'utf8').matchAll(/object: '([a-z]+)'/g)) {
                added.add(m[1]);
            }
        }
        assert.deepEqual([...added], ['publishcontent']);
        assert.deepEqual([...added].filter(type => !migration.removedPermissionObjectTypes.includes(type)), []);
    });
});
