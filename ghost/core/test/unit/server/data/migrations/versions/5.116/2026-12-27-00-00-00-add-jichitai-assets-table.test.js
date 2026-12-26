const should = require('should');
const knex = require('knex');
const migration = require('../../../../../../../core/server/data/migrations/versions/5.116/2026-12-27-00-00-00-add-jichitai-assets-table');

describe('Migration: 2026-12-27 add jichitai_assets table', function () {
    let db;

    beforeEach(function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
    });

    afterEach(async function () {
        await db.destroy();
    });

    it('表を足す（2 回走っても止まらない）・down で消す', async function () {
        await migration.up({connection: db});
        (await db.schema.hasTable('jichitai_assets')).should.equal(true);
        for (const column of ['kind', 'sort_order', 'acquired', 'name', 'quantity', 'note', 'disposed_on']) {
            (await db.schema.hasColumn('jichitai_assets', column)).should.equal(true);
        }
        await migration.up({connection: db});
        await migration.down({connection: db});
        should.equal(await db.schema.hasTable('jichitai_assets'), false);
    });
});
