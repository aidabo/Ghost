const should = require('should');
const knex = require('knex');
const schema = require('../../../../../../../core/server/data/schema/schema');
const migration = require('../../../../../../../core/server/data/migrations/versions/5.116/2026-12-26-00-00-01-add-jichitai-assets-table');

describe('Migration: 2026-12-26 add jichitai_assets table', function () {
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
        // 新しい DB（schema.js）と同じ列を全部作る
        const columns = Object.keys(schema.jichitai_assets).filter(key => !key.startsWith('@@'));
        columns.length.should.equal(11);
        for (const column of columns) {
            (await db.schema.hasColumn('jichitai_assets', column)).should.equal(true);
        }
        await migration.up({connection: db});
        await migration.down({connection: db});
        should.equal(await db.schema.hasTable('jichitai_assets'), false);
    });
});
