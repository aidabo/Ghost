const knex = require('knex');
const should = require('should');
const commands = require('../../../../../../../core/server/data/schema/commands');
const schema = require('../../../../../../../core/server/data/schema/schema');
const migration = require('../../../../../../../core/server/data/migrations/versions/5.116/2026-12-26-00-00-00-add-jichitai-budgets-kind');

// 自治会の予算の収入・支出（kind）。今ある行は支出（expense）になる。
describe('migration: add jichitai_budgets.kind', function () {
    let db;
    const row = (id, extra = {}) => ({
        id, fiscal_year: 2026, category: `科目${id}`, created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00', ...extra
    });

    beforeEach(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        const columns = Object.fromEntries(Object.entries(schema.jichitai_budgets).filter(([key]) => key !== 'kind'));
        await commands.createTable('jichitai_budgets', db, columns);
    });

    afterEach(async function () {
        await db.destroy();
    });

    it('欄を足して今の行を expense にする。欄は schema.js と同じ。2 回目は飛ばす。down で欄だけ消える', async function () {
        await db('jichitai_budgets').insert(row('b1'));

        await migration.up({connection: db});
        Object.keys(await db('jichitai_budgets').columnInfo()).sort()
            .should.eql(Object.keys(schema.jichitai_budgets).filter(key => !key.startsWith('@@')).sort());
        (await db('jichitai_budgets').where({id: 'b1'}).first()).kind.should.equal('expense');

        // 2 回目は飛ばす（収入にした行を支出で上書きしない）
        await db('jichitai_budgets').where({id: 'b1'}).update({kind: 'income'});
        await migration.up({connection: db});
        (await db('jichitai_budgets').where({id: 'b1'}).first()).kind.should.equal('income');

        await db('jichitai_budgets').insert(row('b2'));
        (await db('jichitai_budgets').where({id: 'b2'}).first()).kind.should.equal('expense');

        await migration.down({connection: db});
        should.not.exist((await db('jichitai_budgets').columnInfo()).kind);
        (await db('jichitai_budgets').select('id').orderBy('id')).map(r => r.id).should.eql(['b1', 'b2']);
    });
});
