const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const logging = require('@tryghost/logging');
const deposits = require('../../../../core/server/api/endpoints/jichitai-deposits');

// 会費の入金（計画 5.3）。回ごと・日付・金額・手数料・メモ。差額の理由はメモに残す。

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
const USER_ID = 'u'.repeat(24);
const fakeModel = data => ({id: data.id, toJSON: () => data});

describe('Unit: jichitai-deposits', function () {
    before(function () {
        models.init();
    });

    beforeEach(function () {
        sinon.stub(models.JichitaiDeposit, 'list').resolves([]);
        sinon.stub(models.JichitaiDeposit, 'add').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiDeposit, 'edit').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiDeposit, 'findOne').resolves({id: ID});
        sinon.stub(models.JichitaiDeposit, 'destroy').resolves();
        sinon.stub(models.JichitaiFeeRound, 'findOne').resolves({id: ID});
        sinon.stub(logging, 'error');
    });

    afterEach(function () {
        sinon.restore();
    });

    describe('validateDeposit', function () {
        it('回・日付・金額は必須。手数料とメモは任意', function () {
            let result = deposits.validateDeposit({});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.round_id), true);
            should.equal(Boolean(result.details.received_on), true);
            should.equal(Boolean(result.details.amount), true);

            result = deposits.validateDeposit({round_id: ID, received_on: '2026-12-05', amount: 30000});
            should.equal(result.ok, true);
            should.equal(result.value.fee, 0);
            should.equal(result.value.memo, '');
        });

        it('金額は 1 以上・手数料は 0 以上・日付の形・メモの長さ', function () {
            should.equal(Boolean(deposits.validateDeposit({round_id: ID, received_on: '2026-12-05', amount: 0}).details.amount), true);
            should.equal(Boolean(deposits.validateDeposit({round_id: ID, received_on: '2026-12-05', amount: 1000, fee: -1}).details.fee), true);
            should.equal(Boolean(deposits.validateDeposit({round_id: ID, received_on: '2026/12/05', amount: 1000}).details.received_on), true);
            should.equal(Boolean(deposits.validateDeposit({round_id: ID, received_on: '2026-12-05', amount: 1000, memo: 'メ'.repeat(1001)}).details.memo), true);
        });
    });

    describe('口', function () {
        it('一覧は回が要る', async function () {
            let res = fakeRes();
            await deposits.deskList({query: {}}, res);
            should.equal(res.statusCode, 400);

            res = fakeRes();
            await deposits.deskList({query: {round_id: ID}}, res);
            should.equal(res.statusCode, 200);
            should.equal(models.JichitaiDeposit.list.lastCall.args[0], ID);
        });

        it('追加は回の実在を見て、created_by を context で渡す', async function () {
            const res = fakeRes();
            await deposits.add({body: {round_id: ID, received_on: '2026-12-05', amount: 30000, fee: 440, memo: '振込手数料'}, user: {id: USER_ID}}, res);
            should.equal(res.statusCode, 201);
            const [data, options] = models.JichitaiDeposit.add.lastCall.args;
            should.equal(data.amount, 30000);
            should.equal(data.fee, 440);
            should.equal(options.context.user, USER_ID);

            models.JichitaiFeeRound.findOne.resolves(null);
            const missing = fakeRes();
            await deposits.add({body: {round_id: ID, received_on: '2026-12-05', amount: 30000}, user: {id: USER_ID}}, missing);
            should.equal(missing.statusCode, 400);
            should.equal(Boolean(missing.body.errors[0].details.round_id), true);
        });

        it('削除: 行が無ければ 404、あれば 204', async function () {
            let res = fakeRes();
            await deposits.destroy({params: {id: ID}}, res);
            should.equal(res.statusCode, 204);

            models.JichitaiDeposit.findOne.resolves(null);
            res = fakeRes();
            await deposits.destroy({params: {id: ID}}, res);
            should.equal(res.statusCode, 404);
        });
    });
});
