const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');
const errors = require('@tryghost/errors');

const publicPath = require.resolve('../../../../core/server/api/endpoints/social-ai-projects-public');

// 公開 project API は kind=standard の published だけを一覧・gallery に出す。
describe('social-ai-projects-public: standard kind only', function () {
    let db;
    let endpoint;

    const load = () => {
        const stubs = {'../../data/db': {knex: db}};
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && parent.filename === publicPath && Object.prototype.hasOwnProperty.call(stubs, request)) {
                return stubs[request];
            }
            return originalLoad.call(this, request, parent, isMain);
        });
        try {
            delete require.cache[publicPath];
            return require(publicPath);
        } finally {
            stub.restore();
            delete require.cache[publicPath];
        }
    };

    beforeEach(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        await db.schema.createTable('social_groups', (table) => {
            ['id', 'type', 'status'].forEach(column => table.string(column));
        });
        await db.schema.createTable('social_ai_projects', (table) => {
            table.string('id').primary();
            ['name', 'description', 'tags', 'status', 'kind', 'group_id', 'created_at', 'updated_at'].forEach(column => table.string(column));
        });
        await db.schema.createTable('tags', (table) => {
            ['id', 'name', 'slug'].forEach(column => table.string(column));
        });
        await db.schema.createTable('social_media_assets', (table) => {
            table.string('id').primary();
            ['storage_url', 'thumbnail_url', 'original_filename', 'asset_type', 'owner_scope', 'project_id', 'tag_id', 'created_at', 'updated_at']
                .forEach(column => table.string(column));
        });
        await db('social_groups').insert([{id: 'pub', type: 'public', status: 'active'}, {id: 'priv', type: 'private', status: 'active'}]);
        await db('social_ai_projects').insert([
            {id: 'p-pub', name: '公開標準', status: 'published', kind: 'standard', group_id: null, tags: '[]'},
            {id: 'p-pubgroup', name: '公開グループ標準', status: 'published', kind: 'standard', group_id: 'pub', tags: '[]'},
            {id: 'p-system', name: '領収書', status: 'published', kind: 'system', group_id: null, tags: '[]'},
            {id: 'p-family', name: '家族', status: 'published', kind: 'family_workspace', group_id: null, tags: '[]'},
            {id: 'p-legacy', name: '太郎の公開', status: 'published', kind: 'legacy_destination', group_id: null, tags: '[]'},
            {id: 'p-draft', name: '下書き', status: 'draft', kind: 'standard', group_id: null, tags: '[]'},
            {id: 'p-privgroup', name: '非公開グループ', status: 'published', kind: 'standard', group_id: 'priv', tags: '[]'}
        ]);
        await db('social_media_assets').insert({id: 'a1', storage_url: 'https://cdn/a.png', original_filename: 'a.png', asset_type: 'image', owner_scope: 'chart_jobs', project_id: 'p-pub', created_at: '2026-01-01 00:00:00'});
        endpoint = load();
    });

    afterEach(async function () {
        await db.destroy();
    });

    it('lists only published standard projects', async function () {
        const result = await endpoint.browse.query({options: {limit: 10, page: 1}, data: {}});
        assert.deepEqual(result.data.map(row => row.id).sort(), ['p-pub', 'p-pubgroup']);
    });

    it('returns 404 for the gallery of a published internal project', async function () {
        await assert.rejects(endpoint.gallery.query({options: {}, data: {id: 'p-system'}}), (error) => {
            assert.ok(error instanceof errors.NotFoundError || error.errorType === 'NotFoundError');
            return true;
        });
        await assert.rejects(endpoint.gallery.query({options: {}, data: {id: 'p-family'}}), (error) => {
            assert.ok(error instanceof errors.NotFoundError || error.errorType === 'NotFoundError');
            return true;
        });
    });

    it('keeps the gallery of a published standard project', async function () {
        const result = await endpoint.gallery.query({options: {}, data: {id: 'p-pub'}});
        assert.equal(result.data.length, 1);
        assert.equal(result.data[0].project_id, 'p-pub');
    });
});
