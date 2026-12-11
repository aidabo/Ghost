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
