const should = require('should');
const knex = require('knex');
const schema = require('../../../../../../../core/server/data/schema/schema');
const migration = require('../../../../../../../core/server/data/migrations/versions/5.116/2026-12-26-03-00-00-add-jichitai-general-meetings-tables');

describe('Migration: 2026-12-26 add jichitai general meetings tables', function () {
    let db;

    beforeEach(function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
    });

    afterEach(async function () {
        await db.destroy();
    });

    it('2 つの表を足す（schema.js と同じ列。2 回走っても止まらない）・down で消す', async function () {
        await migration.up({connection: db});
        for (const [table, count] of [['jichitai_general_meetings', 8], ['jichitai_meeting_sections', 14]]) {
            (await db.schema.hasTable(table)).should.equal(true);
            const columns = Object.keys(schema[table]).filter(key => !key.startsWith('@@'));
            columns.length.should.equal(count);
            for (const column of columns) {
                (await db.schema.hasColumn(table, column)).should.equal(true);
            }
        }
        // 章の meeting_id は総会の id を指す（総会を消すと章も消える）
        const keys = await db.raw('PRAGMA foreign_key_list(jichitai_meeting_sections)');
        keys.map(key => [key.from, key.table, key.to, key.on_delete]).should.eql([['meeting_id', 'jichitai_general_meetings', 'id', 'CASCADE']]);
        // 総会は 1 年度に 1 件（fiscal_year に一意）
        const now = new Date();
        await db('jichitai_general_meetings').insert({id: 'a'.repeat(24), fiscal_year: 2099, title: 'x', created_at: now, updated_at: now});
        await db('jichitai_general_meetings').insert({id: 'b'.repeat(24), fiscal_year: 2099, title: 'y', created_at: now, updated_at: now})
            .should.be.rejectedWith(/UNIQUE constraint failed/);
        await migration.up({connection: db});
        await migration.down({connection: db});
        should.equal(await db.schema.hasTable('jichitai_general_meetings'), false);
        should.equal(await db.schema.hasTable('jichitai_meeting_sections'), false);
    });
});
