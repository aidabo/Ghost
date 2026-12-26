const should = require('should');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');
const models = require('../../../../core/server/models');
const ghostBookshelf = require('../../../../core/server/models/base');

// 予算対比・決算の数を、実 DB（sqlite）の出納帳から数える（モデルの問い合わせそのものの試験）。
describe('Unit: JichitaiBudget.report（実 DB）', function () {
    let database;
    const now = '2026-12-26 00:00:00';
    const ACCOUNT_FEE = 'bbbbbbbbbbbbbbbbbbbbbbb1';
    const ACCOUNT_MEETING = 'bbbbbbbbbbbbbbbbbbbbbbb2';
    let next = 0;
    const entry = (extra) => {
        next += 1;
        return {id: `e${String(next).padStart(23, '0')}`, fiscal_year: 2026, entry_date: '2026-05-01', source: 'manual', updated_by: 'u', created_at: now, updated_at: now, ...extra};
    };

    before(async function () {
        models.init();
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const table of ['users', 'social_receipts', 'social_ledger_accounts', 'social_ledger_fiscal_years', 'social_ledger_entries', 'jichitai_budgets']) {
            await commands.createTable(table, database, schema[table]);
        }
        sinon.stub(ghostBookshelf, 'knex').value(database);
        await database('social_ledger_fiscal_years').insert({id: 'f'.repeat(24), fiscal_year: 2026, start_month: 3, opening_balance: 2093016, created_at: now, updated_at: now});
        await database('social_ledger_accounts').insert([
            {id: ACCOUNT_FEE, name: '自治会費', fiscal_year: 2026, sort_order: 1, created_at: now, updated_at: now},
            {id: ACCOUNT_MEETING, name: '会議費', fiscal_year: 2026, sort_order: 2, created_at: now, updated_at: now}
        ]);
        await database('jichitai_budgets').insert([
            {id: 'a'.repeat(24), fiscal_year: 2026, kind: 'income', category: '自治会費', event: '', amount: 2880000, note: '', created_at: now, updated_at: now},
            {id: 'c'.repeat(24), fiscal_year: 2026, kind: 'expense', category: '会議費', event: '', amount: 215000, note: '', created_at: now, updated_at: now}
        ]);
        await database('social_ledger_entries').insert([
            entry({kind: 'income', account_id: ACCOUNT_FEE, amount: 2700000}),
            entry({kind: 'expense', account_id: ACCOUNT_MEETING, amount: 14608}),
            entry({kind: 'expense', account_id: ACCOUNT_MEETING, amount: 5000}),
            // 科目の無い（科目を消した）収入: 科目の行には出ないが、決算の合計には入る
            entry({kind: 'income', account_id: null, amount: 4500})
        ]);
    });

    after(async function () {
        sinon.restore();
        await database.destroy();
    });

    it('支出は rows・収入は income_rows。合計と繰越金は出納帳から（科目の無い行も含む）', async function () {
        const report = await models.JichitaiBudget.report(2026);
        report.rows.map(row => [row.category, row.budget, row.current]).should.eql([['会議費', 215000, 19608]]);
        report.income_rows.map(row => [row.category, row.budget, row.current]).should.eql([['自治会費', 2880000, 2700000]]);
        report.summary.should.eql({
            opening: 2093016,
            budget_income: 2880000,
            budget_expense: 215000,
            income: 2704500,
            expense: 19608,
            closing: 2093016 + 2704500 - 19608
        });
    });

    it('年度の行が無い年は繰越金が null', async function () {
        const report = await models.JichitaiBudget.report(2027);
        should.equal(report.summary.opening, null);
        should.equal(report.summary.closing, null);
    });
});
