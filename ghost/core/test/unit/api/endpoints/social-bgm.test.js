// 図解動画の BGM の口（/social/gallery/bgm）の応答と送る形は Ghost の決まりどおり {socialbgm: [曲, ...]}
// （2026-12-06 のユーザーの決め。前は {socialbgm: [{bgm: [...]}]} と二重に包んでいた）。
const assert = require('assert/strict');
const sinon = require('sinon');
const knex = require('knex');
const models = require('../../../../core/server/models');
const serializer = require('../../../../core/server/api/endpoints/utils/serializers/output/default');

const bgmPath = require.resolve('../../../../core/server/api/endpoints/social-bgm');
const staffScopePath = require.resolve('../../../../core/server/api/endpoints/utils/staff-scope');
const bgm = require('../../../../core/server/api/endpoints/utils/bgm-tracks');

const ME = '00000000000000000000aa01';
const A = '00000000000000000000ab01';
const B = '00000000000000000000ab02';

describe('Social BGM: the API shape is {socialbgm: [track, ...]}', function () {
    let db;
    let originalKnex;
    let endpoint;

    before(async function () {
        models.init();
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        await db.schema.createTable('social_media_assets', (t) => {
            ['id', 'storage_key', 'storage_url', 'original_filename', 'display_name', 'asset_type', 'owner_scope', 'user_id'].forEach(c => t.string(c));
            t.dateTime('created_at');
        });
        await db.schema.createTable('social_bgm_tracks', (t) => {
            ['id', 'asset_id', 'title', 'author', 'source_url', 'license', 'checked_at', 'created_by'].forEach(c => t.string(c));
            t.boolean('credit_required');
            t.float('seconds');
            t.float('lufs');
            t.dateTime('created_at');
            t.dateTime('updated_at');
        });
        originalKnex = models.Base.knex;
        models.Base.knex = db;
    });

    after(async function () {
        models.Base.knex = originalKnex;
        await db.destroy();
    });

    beforeEach(async function () {
        delete require.cache[bgmPath];
        const staffScope = require(staffScopePath);
        sinon.stub(staffScope, 'isEditorOrAbove').resolves(true);
        sinon.stub(staffScope, 'isOwnerOrAdmin').resolves(false);
        endpoint = require(bgmPath);
        await db('social_media_assets').del();
        await db('social_bgm_tracks').del();
        await db('social_media_assets').insert([
            {id: A, storage_key: 'g/bgm/a.mp3', storage_url: 'https://cdn/a.mp3', original_filename: 'a.mp3', asset_type: 'audio', owner_scope: 'bgm', user_id: ME, created_at: '2026-12-06 00:00:00'},
            {id: B, storage_key: 'g/bgm/b.mp3', storage_url: 'https://cdn/b.mp3', original_filename: 'b.mp3', asset_type: 'audio', owner_scope: 'bgm', user_id: ME, created_at: '2026-12-06 00:00:01'}
        ]);
        await db('social_bgm_tracks').insert({id: 'c'.repeat(24), asset_id: A, title: '夏の霧', author: '甘茶の音楽工房', source_url: 'https://example.com', license: 'ok', credit_required: false, checked_at: '2026-12-06', created_at: '2026-12-06 00:00:00'});
    });

    afterEach(function () {
        sinon.restore();
    });

    const serialize = (result, method) => {
        const frame = {options: {}};
        serializer.all(result, {docName: 'socialbgm', method}, frame);
        return frame.response;
    };

    it('the tenant list is the tracks themselves (complete ones only)', async function () {
        const response = serialize(await endpoint.browse.query({options: {context: {user: ME}}}), 'browse');
        assert.deepEqual(Object.keys(response).sort(), ['meta', 'socialbgm']);
        assert.equal(response.socialbgm.length, 1);
        assert.equal(response.socialbgm[0].asset_id, A);
        assert.equal(response.socialbgm[0].title, '夏の霧');
        assert.equal(response.socialbgm[0].bgm, undefined);
    });

    it('mine=1 also lists the tracks themselves, incomplete ones too', async function () {
        const response = serialize(await endpoint.browse.query({options: {mine: '1', context: {user: ME}}}), 'browse');
        assert.deepEqual(response.socialbgm.map(row => row.asset_id).sort(), [A, B]);
        assert.equal(response.socialbgm.find(row => row.asset_id === B).complete, false);
    });

    it('saving takes {socialbgm: [{...}]} and answers {socialbgm: [track]}', async function () {
        const result = await endpoint.edit.query({
            options: {id: B, context: {user: ME}},
            data: {socialbgm: [{title: '深く暗い井戸', author: '甘茶の音楽工房', source_url: 'https://example.com', license: 'ok', credit_required: true, checked_at: '2026-12-06'}]}
        });
        const response = serialize(result, 'edit');
        assert.equal(response.socialbgm.length, 1);
        assert.equal(response.socialbgm[0].asset_id, B);
        assert.equal(response.socialbgm[0].title, '深く暗い井戸');
        assert.equal(response.socialbgm[0].complete, true);
    });

    // 出典（URL）は任意（2026-12-08 のユーザーの決め）。民謡・自分の録音・AI で作った曲には URL が無い。
    it('a track without source_url is complete, listed for everyone and usable by a job', async function () {
        const result = await endpoint.edit.query({
            options: {id: B, context: {user: ME}},
            data: {socialbgm: [{title: 'ソーラン節', author: '作者不詳（北海道民謡）／演奏: 山田', source_url: '', license: '自分で録音', credit_required: false, checked_at: '2026-12-08'}]}
        });
        const saved = serialize(result, 'edit').socialbgm[0];
        assert.equal(saved.source_url, null);
        assert.equal(saved.complete, true);
        const list = serialize(await endpoint.browse.query({options: {context: {user: ME}}}), 'browse');
        assert.deepEqual(list.socialbgm.map(row => row.asset_id).sort(), [A, B]);
        const usable = await bgm.loadUsableBgm(db, B);
        assert.equal(usable.id, B);
        assert.equal(usable.source_url, null);
    });

    it('a source_url that is given must still be http(s)', async function () {
        for (const source_url of ['example.com', 'ftp://example.com/a.mp3', 'javascript:alert(1)']) {
            await assert.rejects(endpoint.edit.query({
                options: {id: B, context: {user: ME}},
                data: {socialbgm: [{title: 't', author: 'a', source_url, license: 'ok', credit_required: false, checked_at: '2026-12-08'}]}
            }), {errorType: 'ValidationError'}, source_url);
        }
    });

    it('a body that is not {socialbgm: [{...}]} or has nothing to save is refused (422)', async function () {
        const edit = data => endpoint.edit.query({options: {id: B, context: {user: ME}}, data});
        for (const data of [{}, {socialbgm: []}, {socialbgm: ['x']}, {socialbgm: [[1]]}, {title: '直置き'}, {socialbgm: [{}]}]) {
            await assert.rejects(edit(data), {errorType: 'ValidationError'}, JSON.stringify(data));
        }
    });
});
