const knex = require('knex');
const should = require('should');
const schema = require('../../../../../../../core/server/data/schema/schema');
const migration = require('../../../../../../../core/server/data/migrations/versions/5.116/2026-12-13-00-00-03-add-social-album-print-orders-table');

// 思い出アルバムの印刷の依頼の表（memory-album-plan §8・PR 5）。migration の欄は schema.js と同じ
// （新しいデータベースは schema.js から作られるので、両方で同じ表になる）。
describe('migration: add social_album_print_orders table', function () {
    let db;

    beforeEach(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
    });

    afterEach(async function () {
        await db.destroy();
    });

    it('schema.js と同じ欄の表を作り、2 回目は飛ばし、down で消す', async function () {
        await migration.up({connection: db});
        const columns = Object.keys(await db('social_album_print_orders').columnInfo()).sort();
        columns.should.eql(Object.keys(schema.social_album_print_orders).sort());

        await migration.up({connection: db});
        (await db.schema.hasTable('social_album_print_orders')).should.equal(true);

        await migration.down({connection: db});
        (await db.schema.hasTable('social_album_print_orders')).should.equal(false);
    });
});
