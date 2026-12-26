const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const logging = require('@tryghost/logging');
const budgets = require('../../../../core/server/api/endpoints/jichitai-budgets');
const {buildReportRows} = require('../../../../core/server/models/jichitai-budget');

// 自治会の予算（行事別）。年度 × 科目 × 行事で 1 行。実績は出納帳から数える
// （docs/planning/jichitai-budget-cleaning-plan.md）。

function fakeRes() {
    const res = {statusCode: 200, body: null, sent: false};
    res.status = (code) => {
        res.statusCode = code;
        return res;
    };
    res.json = (body) => {
        res.body = body;
        return res;
    };
    res.send = () => {
        res.sent = true;
        return res;
    };
    return res;
}

const ID = 'a'.repeat(24);
const fakeModel = data => ({id: data.id || ID, toJSON: () => data});

describe('Unit: jichitai-budgets', function () {
    before(function () {
        models.init();
    });

    beforeEach(function () {
        sinon.stub(models.JichitaiBudget, 'list').resolves([]);
        sinon.stub(models.JichitaiBudget, 'findByKey').resolves(null);
        sinon.stub(models.JichitaiBudget, 'add').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiBudget, 'edit').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiBudget, 'findOne').resolves({id: ID});
        sinon.stub(models.JichitaiBudget, 'destroy').resolves();
        sinon.stub(models.JichitaiBudget, 'copyFromYear').resolves(3);
        sinon.stub(models.JichitaiBudget, 'report').resolves({fiscal_year: 2026, rows: []});
        sinon.stub(logging, 'error');
    });

    afterEach(function () {
        sinon.restore();
    });

    describe('validateBudget', function () {
        it('年度・科目・予算額は必須。予算額は 0 以上の整数（円）', function () {
            let result = budgets.validateBudget({});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.year), true);
            should.equal(Boolean(result.details.category), true);
            should.equal(Boolean(result.details.amount), true);

            result = budgets.validateBudget({year: 2026, category: '夏祭り費用', amount: -1});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.amount), true);

            result = budgets.validateBudget({year: 2026, category: '夏祭り費用', amount: 1.5});
            should.equal(result.ok, false);

            result = budgets.validateBudget({year: 1999, category: '夏祭り費用', amount: 100});
            should.equal(result.ok, false);
        });

        it('予算額の上限は表の欄（integer unsigned）の最大 4294967295 円まで', function () {
            let result = budgets.validateBudget({year: 2026, category: '夏祭り費用', amount: 4294967295});
            should.equal(result.ok, true);

            result = budgets.validateBudget({year: 2026, category: '夏祭り費用', amount: 4294967296});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.amount), true);

            result = budgets.validateBudget({year: 2026, category: '夏祭り費用', amount: 999999999999});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.amount), true);
        });

        it('kind は無ければ支出。収入・支出のほかは断る', function () {
            // 送られなければ値に入れない（追加では支出、編集では今の値のまま）
            should.equal('kind' in budgets.validateBudget({year: 2026, category: '会議費', amount: 100}).value, false);
            should.equal(budgets.validateBudget({year: 2026, category: '自治会費', amount: 100, kind: 'income'}).value.kind, 'income');
            const bad = budgets.validateBudget({year: 2026, category: '自治会費', amount: 100, kind: 'in'});
            should.equal(bad.ok, false);
            should.equal(Boolean(bad.details.kind), true);
        });

        it('行事は空でよい（通年）。メモは 1000 文字まで', function () {
            const result = budgets.validateBudget({year: 2026, category: '防災費用', amount: 1000, event: '', note: 'x'});
            should.equal(result.ok, true);
            should.equal(result.value.event, '');
            should.equal(result.value.amount, 1000);
        });
    });

    describe('list', function () {
        it('年度が無ければ 400', async function () {
            const res = fakeRes();
            await budgets.list({query: {}}, res);
            should.equal(res.statusCode, 400);
        });

        it('年度の予算を返す', async function () {
            models.JichitaiBudget.list.resolves([{id: ID, fiscal_year: 2026, category: '夏祭り費用', event: '', amount: 1000}]);
            const res = fakeRes();
            await budgets.list({query: {year: '2026'}}, res);
            should.equal(res.statusCode, 200);
            should.equal(res.body.year, 2026);
            should.equal(res.body.budgets.length, 1);
        });
    });

    describe('add', function () {
        it('同じ年度・科目・行事があれば 409', async function () {
            models.JichitaiBudget.findByKey.resolves({id: ID});
            const res = fakeRes();
            await budgets.add({body: {year: 2026, category: '夏祭り費用', amount: 1000}, user: {id: 'u1'}}, res);
            should.equal(res.statusCode, 409);
            should.equal(models.JichitaiBudget.add.called, false);
        });

        it('kind を送らなければ支出で足す・送れば収入で足す', async function () {
            await budgets.add({body: {year: 2026, category: '会議費', amount: 100}, user: {id: 'u'}}, fakeRes());
            should.equal(models.JichitaiBudget.add.firstCall.args[0].kind, 'expense');
            await budgets.add({body: {year: 2026, category: '自治会費', amount: 100, kind: 'income'}, user: {id: 'u'}}, fakeRes());
            should.equal(models.JichitaiBudget.add.secondCall.args[0].kind, 'income');
        });

        it('追加すると 201 で行を返す', async function () {
            const res = fakeRes();
            await budgets.add({body: {year: 2026, category: '夏祭り費用', event: '夏祭り', amount: 1000}, user: {id: 'u1'}}, res);
            should.equal(res.statusCode, 201);
            should.equal(Boolean(res.body.budget), true);
            should.equal(models.JichitaiBudget.add.calledOnce, true);
            should.equal(models.JichitaiBudget.add.firstCall.args[0].event, '夏祭り');
        });
    });

    describe('edit / destroy', function () {
        it('id の形が違えば 404', async function () {
            const res = fakeRes();
            await budgets.edit({params: {id: 'x'}, body: {}}, res);
            should.equal(res.statusCode, 404);
        });

        it('編集中の行以外に同じ年度・科目・行事があれば 409', async function () {
            models.JichitaiBudget.findByKey.resolves({id: 'b'.repeat(24)});
            const res = fakeRes();
            await budgets.edit({params: {id: ID}, body: {year: 2026, category: '夏祭り費用', amount: 1000}}, res);
            should.equal(res.statusCode, 409);
            should.equal(models.JichitaiBudget.findByKey.firstCall.args[3], ID);
        });

        it('kind を送らない編集（古い画面）は kind を変えない（収入の予算を支出にしない）', async function () {
            const res = fakeRes();
            await budgets.edit({params: {id: ID}, body: {year: 2026, category: '自治会費', amount: 2880000}}, res);
            should.equal(res.statusCode, 200);
            should.equal('kind' in models.JichitaiBudget.edit.firstCall.args[0], false);
            await budgets.edit({params: {id: ID}, body: {year: 2026, category: '自治会費', amount: 2880000, kind: 'income'}}, fakeRes());
            should.equal(models.JichitaiBudget.edit.secondCall.args[0].kind, 'income');
        });

        it('削除は 204。無ければ 404', async function () {
            let res = fakeRes();
            await budgets.destroy({params: {id: ID}}, res);
            should.equal(res.statusCode, 204);
            should.equal(res.sent, true);

            models.JichitaiBudget.findOne.resolves(null);
            res = fakeRes();
            await budgets.destroy({params: {id: ID}}, res);
            should.equal(res.statusCode, 404);
        });
    });

    describe('copy', function () {
        it('同じ年度は 400', async function () {
            const res = fakeRes();
            await budgets.copy({body: {from_year: 2026, to_year: 2026}}, res);
            should.equal(res.statusCode, 400);
        });

        it('写す先に予算があれば 409', async function () {
            const {ConflictError} = require('@tryghost/errors');
            models.JichitaiBudget.copyFromYear.rejects(new ConflictError({message: 'already'}));
            const res = fakeRes();
            await budgets.copy({body: {from_year: 2025, to_year: 2026}}, res);
            should.equal(res.statusCode, 409);
        });

        it('写した行の数を返す', async function () {
            const res = fakeRes();
            await budgets.copy({body: {from_year: 2025, to_year: 2026}}, res);
            should.equal(res.statusCode, 200);
            should.equal(res.body.copied, 3);
        });
    });

    describe('report', function () {
        it('年度が無ければ 400', async function () {
            const res = fakeRes();
            await budgets.report({query: {}}, res);
            should.equal(res.statusCode, 400);
        });

        it('モデルの対比をそのまま返す', async function () {
            const res = fakeRes();
            await budgets.report({query: {year: '2026'}}, res);
            should.equal(res.statusCode, 200);
            should.equal(res.body.fiscal_year, 2026);
        });
    });

    describe('buildReportRows', function () {
        it('予算と実績を科目 × 行事でまとめ、差と達成率を出す', function () {
            const result = buildReportRows(
                2026,
                [{category: '夏祭り費用', event: '夏祭り', amount: 10000}],
                [{category: '夏祭り費用', event: '夏祭り', total: 8000}],
                [{category: '夏祭り費用', event: '夏祭り', total: 12000}]
            );
            should.equal(result.fiscal_year, 2026);
            should.equal(result.rows.length, 1);
            const row = result.rows[0];
            should.equal(row.budget, 10000);
            should.equal(row.previous, 8000);
            should.equal(row.current, 12000);
            should.equal(row.diff, 2000);
            should.equal(row.rate, 1.2);
        });

        it('収入は income_rows、支出は rows に分ける（rows はこれまでと同じ支出だけ）', function () {
            const result = buildReportRows(
                2026,
                [
                    {kind: 'income', category: '自治会費', event: '', amount: 2880000},
                    {category: '会議費', event: '', amount: 215000}
                ],
                [],
                [
                    {kind: 'income', category: '自治会費', event: null, total: 2700000},
                    {kind: 'expense', category: '会議費', event: null, total: 200000}
                ],
                {opening: 2093016, income: 2704500, expense: 200000}
            );
            result.rows.map(row => row.category).should.eql(['会議費']);
            result.income_rows.map(row => [row.category, row.budget, row.current]).should.eql([['自治会費', 2880000, 2700000]]);
            // 合計は科目の無い行も含めた出納帳の数（ここでは 4,500 円の科目の無い収入がある）
            result.summary.should.eql({
                opening: 2093016,
                budget_income: 2880000,
                budget_expense: 215000,
                income: 2704500,
                expense: 200000,
                closing: 2093016 + 2704500 - 200000
            });
        });

        it('年度の行が無ければ前年度繰越金・次年度繰越金は null。合計を渡さなければ科目の行から数える', function () {
            const result = buildReportRows(2026, [], [], [{kind: 'income', category: '雑収入', event: null, total: 300}]);
            should.equal(result.summary.opening, null);
            should.equal(result.summary.closing, null);
            should.equal(result.summary.income, 300);
            should.equal(result.summary.expense, 0);
        });

        it('予算の無い実績も行に出す（予算 0・達成率 null）', function () {
            const result = buildReportRows(2026, [], [], [{category: '防災費用', event: null, total: 500}]);
            should.equal(result.rows.length, 1);
            should.equal(result.rows[0].event, '');
            should.equal(result.rows[0].budget, 0);
            should.equal(result.rows[0].rate, null);
            should.equal(result.rows[0].diff, 500);
        });

        it('通年（event なし）は同じ行にまとめる', function () {
            const result = buildReportRows(
                2026,
                [{category: '総務費', event: '', amount: 300}],
                [],
                [{category: '総務費', event: null, total: 100}]
            );
            should.equal(result.rows.length, 1);
            should.equal(result.rows[0].current, 100);
        });
    });
});
