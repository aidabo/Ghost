const knex = require('knex');
const should = require('should');
const commands = require('../../../../../../../core/server/data/schema/commands');
const schema = require('../../../../../../../core/server/data/schema/schema');
const migration = require('../../../../../../../core/server/data/migrations/versions/5.116/2026-12-25-00-00-00-add-social-receipts-item-index');

// 領収書の 1 枚の写真の中の番号（item_index）。一意を asset_id から (asset_id, item_index) に変える。
describe('migration: add social_receipts.item_index', function () {
    let db;

    // 前の形の表（item_index が無く、asset_id だけが一意）。外部キーは sqlite の試験では外す。
    const createOldTable = async () => {
        const columns = Object.fromEntries(Object.entries(schema.social_receipts)
            .filter(([key]) => key !== 'item_index')
            .map(([key, value]) => [key, value && value.references ? {...value, references: undefined, setNullDelete: undefined} : value]));
        columns['@@UNIQUE_CONSTRAINTS@@'] = [['asset_id']];
        await commands.createTable('social_receipts', db, columns);
    };
    const row = (id, assetId, extra = {}) => ({
        id, asset_id: assetId, status: 'uploaded', source: 'ai', created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00', ...extra
    });

    beforeEach(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
    });

    afterEach(async function () {
        await db.destroy();
    });

    it('欄を足して今の行を 0 にし、同じ写真の 2 件目を入れられる。欄は schema.js と同じ。2 回目は飛ばす', async function () {
        await createOldTable();
        await db('social_receipts').insert(row('r1', 'a1'));

        await migration.up({connection: db});
        Object.keys(await db('social_receipts').columnInfo()).sort()
            .should.eql(Object.keys(schema.social_receipts).filter(key => !key.startsWith('@@')).sort());
        (await db('social_receipts').where({id: 'r1'}).first()).item_index.should.equal(0);

        await db('social_receipts').insert(row('r2', 'a1', {item_index: 1}));
        await db('social_receipts').insert(row('r3', 'a1', {item_index: 1})).should.be.rejected();

        await migration.up({connection: db});
        (await db('social_receipts').count({count: 'id'}).first()).count.should.equal(2);
    });

    it('down: 2 件目より後の行があれば止める・無ければ前の形に戻す', async function () {
        await createOldTable();
        await migration.up({connection: db});
        await db('social_receipts').insert([row('r1', 'a1', {item_index: 0}), row('r2', 'a1', {item_index: 1})]);
        await migration.down({connection: db}).should.be.rejectedWith(/item_index > 0/);

        await db('social_receipts').where({id: 'r2'}).del();
        await migration.down({connection: db});
        (await db.schema.hasColumn('social_receipts', 'item_index')).should.equal(false);
        await db('social_receipts').insert(row('r3', 'a1')).should.be.rejected();
    });

    it('表が無ければ何もしない', async function () {
        await migration.up({connection: db});
        (await db.schema.hasTable('social_receipts')).should.equal(false);
    });
});
