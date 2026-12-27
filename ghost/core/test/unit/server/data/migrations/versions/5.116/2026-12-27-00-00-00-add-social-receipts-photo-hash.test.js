const knex = require('knex');
const should = require('should');
const commands = require('../../../../../../../core/server/data/schema/commands');
const schema = require('../../../../../../../core/server/data/schema/schema');
const migration = require('../../../../../../../core/server/data/migrations/versions/5.116/2026-12-27-00-00-00-add-social-receipts-photo-hash');

const stripRefs = spec => Object.fromEntries(Object.entries(spec)
    .map(([key, value]) => [key, value && value.references ? {...value, references: undefined, setNullDelete: undefined} : value]));

// 写真の中身のハッシュ（photo_sha256）。索引つき・一意ではない。
describe('migration: add social_receipts.photo_sha256', function () {
    let db;

    const indexNames = async () => (await db.raw(`PRAGMA index_list('social_receipts')`)).map(row => row.name);

    beforeEach(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
    });

    afterEach(async function () {
        await db.destroy();
    });

    it('欄と索引を足す。欄は schema.js と同じ。今の行は null。2 回目は飛ばす。down で消える', async function () {
        const old = stripRefs(schema.social_receipts);
        delete old.photo_sha256;
        await commands.createTable('social_receipts', db, old);
        await db('social_receipts').insert({id: 'r1', asset_id: 'a1', status: 'uploaded', source: 'ai', created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00'});

        await migration.up({connection: db});
        Object.keys(await db('social_receipts').columnInfo()).sort()
            .should.eql(Object.keys(schema.social_receipts).filter(key => !key.startsWith('@@')).sort());
        should.not.exist((await db('social_receipts').where({id: 'r1'}).first()).photo_sha256);
        (await indexNames()).should.containEql('social_receipts_photo_sha256_index');

        // 一意ではない（1 枚の写真から 2 行）
        const hash = 'a'.repeat(64);
        await db('social_receipts').insert([
            {id: 'r2', asset_id: 'a2', item_index: 0, photo_sha256: hash, status: 'uploaded', source: 'ai', created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00'},
            {id: 'r3', asset_id: 'a2', item_index: 1, photo_sha256: hash, status: 'uploaded', source: 'ai', created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00'}
        ]);

        await migration.up({connection: db});

        await migration.down({connection: db});
        should.not.exist((await db('social_receipts').columnInfo()).photo_sha256);
        (await db('social_receipts').select('id').orderBy('id')).map(r => r.id).should.eql(['r1', 'r2', 'r3']);
    });

    it('新しい DB（schema.js から作る）にも欄と索引がある', async function () {
        await commands.createTable('social_receipts', db, stripRefs(schema.social_receipts));
        should.exist((await db('social_receipts').columnInfo()).photo_sha256);
        (await indexNames()).should.containEql('social_receipts_photo_sha256_index');
    });
});
