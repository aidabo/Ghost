const assert = require('assert/strict');
const knex = require('knex');
const commands = require('../../../../../core/server/data/schema/commands');
const schema = require('../../../../../core/server/data/schema/schema');
const albumZoom = require('../../../../../core/server/api/endpoints/utils/album-zoom');

// 携帯で拡大して見る（front docs/planning/memory-album-plan.md §13・PR 8）の決まり。
const ALBUM = 'cccccccccccccccccccccc01';
const OTHER_ALBUM = 'cccccccccccccccccccccc02';
const USER = 'aaaaaaaaaaaaaaaaaaaaaaa1';
const GONE_USER = 'aaaaaaaaaaaaaaaaaaaaaaa9';

describe('utils/album-zoom', function () {
    let db;

    before(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const table of ['users', 'social_ai_dzi_jobs']) {
            const columns = Object.fromEntries(Object.entries(schema[table])
                .map(([key, value]) => [key, value && value.references ? {...value, references: undefined, cascadeDelete: undefined, setNullDelete: undefined} : value]));
            await commands.createTable(table, db, columns);
        }
        await db('users').insert({id: USER, name: 'u', slug: 'u', password: 'x', email: 'u@example.com', status: 'active', created_at: '2026-12-13 00:00:00', created_by: USER});
    });

    beforeEach(async function () {
        await db('social_ai_dzi_jobs').del();
    });

    after(async function () {
        await db.destroy();
    });

    it('album-pdf: の source を見分ける（大文字・前の空白も）', function () {
        assert.equal(albumZoom.albumSourcePath('albums/a/b.pdf'), 'album-pdf:albums/a/b.pdf');
        assert.equal(albumZoom.isAlbumSourcePath(' Album-PDF:x'), true);
        assert.equal(albumZoom.isAlbumSourcePath('https://cdn.example/album-pdf:x'), false);
        assert.equal(albumZoom.isAlbumSourcePath(null), false);
    });

    it('queueAlbumZoom: 新しい行が入らなければ、前の DZI も removing にしない（1 つの transaction）', async function () {
        const first = await albumZoom.queueAlbumZoom(db, {album: {id: ALBUM, title: '夏', owner_id: USER}, pdfKey: 'albums/x/1.pdf'});
        await db('social_ai_dzi_jobs').where({id: first}).update({status: 'completed'});
        // insert が落ちる（publication_name が長すぎるのではなく、id の重複で落とす）
        const ObjectId = require('bson-objectid').default;
        const original = ObjectId.prototype.toHexString;
        ObjectId.prototype.toHexString = function () {
            return first;
        };
        try {
            await assert.rejects(albumZoom.queueAlbumZoom(db, {album: {id: ALBUM, title: '夏', owner_id: USER}, pdfKey: 'albums/x/2.pdf'}));
        } finally {
            ObjectId.prototype.toHexString = original;
        }
        const rows = await db('social_ai_dzi_jobs');
        assert.equal(rows.length, 1);
        assert.equal(rows[0].status, 'completed');
    });

    it('queueAlbumZoom: 前の DZI を removing にして 1 つ作る。作った人は今いる人、いなければ 1', async function () {
        const first = await albumZoom.queueAlbumZoom(db, {album: {id: ALBUM, title: '夏', owner_id: GONE_USER}, pdfKey: 'albums/x/1.pdf', requesterId: GONE_USER});
        assert.equal((await db('social_ai_dzi_jobs').where({id: first}).first()).created_by, '1');
        const second = await albumZoom.queueAlbumZoom(db, {album: {id: ALBUM, title: '', owner_id: USER}, pdfKey: 'albums/x/2.pdf', requesterId: GONE_USER});
        const rows = await db('social_ai_dzi_jobs').orderBy('created_at').orderBy('id');
        const byId = Object.fromEntries(rows.map(row => [row.id, row]));
        assert.equal(byId[first].status, 'removing');
        assert.equal(byId[second].status, 'queued');
        assert.equal(byId[second].created_by, USER);
        assert.equal(byId[second].publication_name, 'Album');
        assert.equal(byId[second].source_path, 'album-pdf:albums/x/2.pdf');
    });

    it('currentZoomRow・formatZoom: 今の PDF の行だけ。pages は withPages で ready のときだけ', async function () {
        await albumZoom.queueAlbumZoom(db, {album: {id: ALBUM, title: 'a'}, pdfKey: 'albums/x/1.pdf'});
        const album = {id: ALBUM, pdf_key: 'albums/x/1.pdf', status: 'ready'};
        assert.equal(albumZoom.formatZoom(await albumZoom.currentZoomRow(db, album)).status, 'queued');
        await db('social_ai_dzi_jobs').update({status: 'completed', pages: JSON.stringify([{pageNum: 1}])});
        const row = await albumZoom.currentZoomRow(db, album);
        assert.deepEqual(albumZoom.formatZoom(row, {withPages: true}).pages, [{pageNum: 1}]);
        assert.equal(albumZoom.formatZoom(row).pages, undefined);
        assert.equal(albumZoom.formatZoom(row).page_count, 1);
        assert.equal(await albumZoom.currentZoomRow(db, {...album, pdf_key: 'albums/x/2.pdf'}), undefined);
        assert.equal(albumZoom.formatZoom(null).status, 'none');
        assert.deepEqual(await albumZoom.zoomReadyAlbumIds(db, [album, {id: OTHER_ALBUM, pdf_key: 'k', status: 'ready'}, {...album, status: 'stale'}]), new Set([ALBUM]));
    });

    it('markAlbumZoomRemoving: そのアルバムだけ', async function () {
        await albumZoom.queueAlbumZoom(db, {album: {id: ALBUM}, pdfKey: 'k1'});
        await albumZoom.queueAlbumZoom(db, {album: {id: OTHER_ALBUM}, pdfKey: 'k2'});
        assert.equal(await albumZoom.markAlbumZoomRemoving(db, [ALBUM, 'bad']), 1);
        assert.deepEqual((await db('social_ai_dzi_jobs').orderBy('album_id')).map(row => [row.album_id, row.status]), [[ALBUM, 'removing'], [OTHER_ALBUM, 'queued']]);
        assert.equal(await albumZoom.markAlbumZoomRemoving(db, []), 0);
    });
});
