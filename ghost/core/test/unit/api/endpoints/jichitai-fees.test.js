const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const logging = require('@tryghost/logging');
const fees = require('../../../../core/server/api/endpoints/jichitai-fees');

// 自治会の会費（世帯・回・支払い）の机の口。
// お金は draft → submitted → confirmed。確定は消さず、訂正は金額が負の取り消しの行（計画 5.4）。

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
const HOUSEHOLD_ID = 'b'.repeat(24);
const ROUND_ID = 'c'.repeat(24);
const USER_ID = 'd'.repeat(24);

const paymentRow = (overrides = {}) => ({
    id: ID,
    round_id: ROUND_ID,
    household_id: HOUSEHOLD_ID,
    amount: 6000,
    method: 'cash',
    paid_on: null,
    band_name: null,
    memo: '',
    status: 'draft',
    reversal_of: null,
    reversed_at: null,
    created_by_kind: 'staff',
    created_by_id: USER_ID,
    confirmed_by_kind: null,
    confirmed_by_id: null,
    confirmed_at: null,
    ...overrides
});

const fakeModel = data => ({id: data.id, toJSON: () => data});

describe('Unit: jichitai-fees', function () {
    before(function () {
        models.init();
    });

    beforeEach(function () {
        sinon.stub(models.JichitaiHousehold, 'list').resolves([]);
        sinon.stub(models.JichitaiHousehold, 'add').resolves(fakeModel({id: HOUSEHOLD_ID, name: '1-1'}));
        sinon.stub(models.JichitaiHousehold, 'edit').resolves(fakeModel({id: HOUSEHOLD_ID, name: '1-1'}));
        sinon.stub(models.JichitaiHousehold, 'findOne').resolves({id: HOUSEHOLD_ID});
        sinon.stub(models.JichitaiHousehold, 'destroy').resolves();

        sinon.stub(models.JichitaiFeeRound, 'list').resolves([]);
        sinon.stub(models.JichitaiFeeRound, 'add').resolves(fakeModel({id: ROUND_ID, year: 2026, round: 1, name: '第1回'}));
        sinon.stub(models.JichitaiFeeRound, 'edit').resolves(fakeModel({id: ROUND_ID, year: 2026, round: 1, name: '第1回'}));
        sinon.stub(models.JichitaiFeeRound, 'findOne').resolves({id: ROUND_ID});

        sinon.stub(models.JichitaiFeePayment, 'listAll').resolves([]);
        sinon.stub(models.JichitaiFeePayment, 'add').resolves(fakeModel(paymentRow()));
        sinon.stub(models.JichitaiFeePayment, 'edit').resolves(fakeModel(paymentRow()));
        sinon.stub(models.JichitaiFeePayment, 'findById').resolves(paymentRow());
        sinon.stub(models.JichitaiFeePayment, 'updateIfStatus').resolves(paymentRow({status: 'submitted'}));
        sinon.stub(models.JichitaiFeePayment, 'reverse').resolves(paymentRow({id: 'e'.repeat(24), amount: -6000, status: 'reversal'}));
        sinon.stub(models.JichitaiFeePayment, 'countForHousehold').resolves(0);

        sinon.stub(models.Member, 'findOne').resolves({id: 'f'.repeat(24)});
        sinon.stub(models.JichitaiMemberHousehold, 'listWithMembers').resolves({members: [], total: 0, limit: 500});
        sinon.stub(models.JichitaiMemberHousehold, 'countForHousehold').resolves(0);
        sinon.stub(models.JichitaiMemberHousehold, 'setForMember').resolves({member_id: 'f'.repeat(24), household_id: HOUSEHOLD_ID});
        sinon.stub(models.JichitaiMemberHousehold, 'removeForMember').resolves(1);

        sinon.stub(logging, 'error');
    });

    afterEach(function () {
        sinon.restore();
    });

    describe('validateRoundInput', function () {
        it('年度・回・名前は必須。金額と期日は任意', function () {
            let result = fees.validateRoundInput({});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.year), true);
            should.equal(Boolean(result.details.round), true);
            should.equal(Boolean(result.details.name), true);

            result = fees.validateRoundInput({year: 2026, round: 1, name: '第1回'});
            should.equal(result.ok, true);
            should.equal(result.value.amount, null);
            should.equal(result.value.due_on, null);
        });

        it('ありえない日付（2026-02-31）は通さない', function () {
            const result = fees.validateRoundInput({year: 2026, round: 1, name: '第1回', due_on: '2026-02-31'});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.due_on), true);
        });
    });

    describe('validatePaymentInput', function () {
        it('金額は 1 以上の整数（0・負・小数は不可）', function () {
            for (const amount of [0, -100, 1.5, '6000']) {
                const result = fees.validatePaymentInput({round_id: ROUND_ID, household_id: HOUSEHOLD_ID, amount}, {withRefs: true});
                should.equal(result.ok, false);
                should.equal(Boolean(result.details.amount), true);
            }
        });

        it('現金か振込だけ・日付の形を確かめる', function () {
            let result = fees.validatePaymentInput({round_id: ROUND_ID, household_id: HOUSEHOLD_ID, amount: 6000, method: 'card'}, {withRefs: true});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.method), true);

            result = fees.validatePaymentInput({round_id: ROUND_ID, household_id: HOUSEHOLD_ID, amount: 6000, paid_on: '2026/11/28'}, {withRefs: true});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.paid_on), true);
        });

        it('回・世帯の id は withRefs のときだけ確かめる', function () {
            const withRefs = fees.validatePaymentInput({amount: 6000}, {withRefs: true});
            should.equal(withRefs.ok, false);
            should.equal(Boolean(withRefs.details.round_id), true);

            const withoutRefs = fees.validatePaymentInput({amount: 6000}, {withRefs: false});
            should.equal(withoutRefs.ok, true);
            should.equal(withoutRefs.value.round_id, undefined);
        });
    });

    describe('世帯', function () {
        it('同じ名前は 409', async function () {
            models.JichitaiHousehold.add.rejects(Object.assign(new Error('UNIQUE constraint failed'), {code: 'ER_DUP_ENTRY'}));
            const res = fakeRes();
            await fees.householdAdd({body: {name: '1-1'}}, res);
            should.equal(res.statusCode, 409);
        });

        it('追加は名前を返す（toJSON）', async function () {
            const res = fakeRes();
            await fees.householdAdd({body: {name: '1-1'}}, res);
            should.equal(res.statusCode, 201);
            should.equal(res.body.household.name, '1-1');
        });

        it('支払いのある世帯は消せない（409）・無ければ 204', async function () {
            models.JichitaiFeePayment.countForHousehold.resolves(2);
            let res = fakeRes();
            await fees.householdDestroy({params: {id: HOUSEHOLD_ID}}, res);
            should.equal(res.statusCode, 409);
            should.equal(models.JichitaiHousehold.destroy.called, false);

            models.JichitaiFeePayment.countForHousehold.resolves(0);
            res = fakeRes();
            await fees.householdDestroy({params: {id: HOUSEHOLD_ID}}, res);
            should.equal(res.statusCode, 204);
        });

        it('会員が結ばれている世帯も消せない（結びが黙って外れない）', async function () {
            models.JichitaiMemberHousehold.countForHousehold.resolves(2);
            const res = fakeRes();
            await fees.householdDestroy({params: {id: HOUSEHOLD_ID}}, res);
            should.equal(res.statusCode, 409);
            should.equal(models.JichitaiHousehold.destroy.called, false);
        });
    });

    describe('回', function () {
        it('追加は created_by を context で渡す（データ側で指定しない。行の id が入らないように）', async function () {
            const res = fakeRes();
            await fees.roundAdd({body: {year: 2026, round: 1, name: '第1回'}, user: {id: USER_ID}}, res);
            should.equal(res.statusCode, 201);
            const [data, options] = models.JichitaiFeeRound.add.args[0];
            should.equal(data.created_by, undefined);
            should.equal(options.context.user, USER_ID);
        });

        it('同じ年度・回は 409', async function () {
            models.JichitaiFeeRound.add.rejects(Object.assign(new Error('ER_DUP_ENTRY'), {code: 'ER_DUP_ENTRY'}));
            const res = fakeRes();
            await fees.roundAdd({body: {year: 2026, round: 1, name: '第1回'}}, res);
            should.equal(res.statusCode, 409);
        });
    });

    describe('会員と世帯', function () {
        it('一覧は会員と世帯の名前・全員の数を返す（未結びも household_id: null で出る）', async function () {
            models.JichitaiMemberHousehold.listWithMembers.resolves({
                members: [{member_id: 'f'.repeat(24), member_name: '山田', member_email: 'a@example.com', household_id: null, household_name: null}],
                total: 700,
                limit: 500
            });
            const res = fakeRes();
            await fees.memberHouseholdsList({}, res);
            should.equal(res.statusCode, 200);
            should.equal(res.body.members[0].household_id, null);
            // 上限で切ったことが分かる
            should.equal(res.body.total, 700);
            should.equal(res.body.limit, 500);
        });

        it('結ぶ: 会員・世帯の id を確かめ、無ければ 404', async function () {
            let res = fakeRes();
            await fees.memberHouseholdSet({params: {member_id: 'bad'}, body: {household_id: HOUSEHOLD_ID}}, res);
            should.equal(res.statusCode, 404);

            res = fakeRes();
            await fees.memberHouseholdSet({params: {member_id: 'f'.repeat(24)}, body: {household_id: 'bad'}}, res);
            should.equal(res.statusCode, 400);

            models.JichitaiHousehold.findOne.resolves(null);
            res = fakeRes();
            await fees.memberHouseholdSet({params: {member_id: 'f'.repeat(24)}, body: {household_id: HOUSEHOLD_ID}}, res);
            should.equal(res.statusCode, 404);

            models.JichitaiHousehold.findOne.resolves({id: HOUSEHOLD_ID});
            models.Member.findOne.resolves(null);
            res = fakeRes();
            await fees.memberHouseholdSet({params: {member_id: 'f'.repeat(24)}, body: {household_id: HOUSEHOLD_ID}}, res);
            should.equal(res.statusCode, 404);
            should.equal(models.JichitaiMemberHousehold.setForMember.called, false);
        });

        it('結ぶ: 1 人 1 世帯で上書きする', async function () {
            const res = fakeRes();
            await fees.memberHouseholdSet({params: {member_id: 'f'.repeat(24)}, body: {household_id: HOUSEHOLD_ID}}, res);
            should.equal(res.statusCode, 200);
            should.equal(models.JichitaiMemberHousehold.setForMember.args[0][0], 'f'.repeat(24));
            should.equal(models.JichitaiMemberHousehold.setForMember.args[0][1], HOUSEHOLD_ID);
        });

        it('結びを外す: 204', async function () {
            const res = fakeRes();
            await fees.memberHouseholdDelete({params: {member_id: 'f'.repeat(24)}}, res);
            should.equal(res.statusCode, 204);
            should.equal(models.JichitaiMemberHousehold.removeForMember.args[0][0], 'f'.repeat(24));
        });
    });

    describe('支払い', function () {
        it('追加: 回・世帯が無ければ 404', async function () {
            models.JichitaiFeeRound.findOne.resolves(null);
            let res = fakeRes();
            await fees.paymentAdd({body: {round_id: ROUND_ID, household_id: HOUSEHOLD_ID, amount: 6000}, user: {id: USER_ID}}, res);
            should.equal(res.statusCode, 404);
            should.equal(models.JichitaiFeePayment.add.called, false);

            models.JichitaiFeeRound.findOne.resolves({id: ROUND_ID});
            models.JichitaiHousehold.findOne.resolves(null);
            res = fakeRes();
            await fees.paymentAdd({body: {round_id: ROUND_ID, household_id: HOUSEHOLD_ID, amount: 6000}, user: {id: USER_ID}}, res);
            should.equal(res.statusCode, 404);
        });

        it('追加: 下書きで作り、作った人を残す', async function () {
            const res = fakeRes();
            await fees.paymentAdd({body: {round_id: ROUND_ID, household_id: HOUSEHOLD_ID, amount: 6000, method: 'transfer'}, user: {id: USER_ID}}, res);
            should.equal(res.statusCode, 201);
            const inserted = models.JichitaiFeePayment.add.args[0][0];
            should.equal(inserted.status, 'draft');
            should.equal(inserted.created_by_kind, 'staff');
            should.equal(inserted.created_by_id, USER_ID);
            should.equal(inserted.method, 'transfer');
        });

        it('変更: 下書き以外は 409（提出した行は差し戻す。条件付き更新で競合も防ぐ）', async function () {
            models.JichitaiFeePayment.updateIfStatus.resolves(null);
            models.JichitaiFeePayment.findById.resolves(paymentRow({status: 'submitted'}));
            const res = fakeRes();
            await fees.paymentEdit({params: {id: ID}, body: {amount: 7000}}, res);
            should.equal(res.statusCode, 409);
            should.deepEqual(models.JichitaiFeePayment.updateIfStatus.args[0][1], ['draft']);
            // 状態を見ずに上書きする edit は使わない（確かめてから書くまでの競合を作らない）
            should.equal(models.JichitaiFeePayment.edit.called, false);
        });

        it('変更: 下書きなら直せる（条件付き更新で draft のときだけ）', async function () {
            models.JichitaiFeePayment.updateIfStatus.resolves(paymentRow({amount: 7000}));
            const res = fakeRes();
            await fees.paymentEdit({params: {id: ID}, body: {amount: 7000}}, res);
            should.equal(res.statusCode, 200);
            should.equal(models.JichitaiFeePayment.updateIfStatus.args[0][2].amount, 7000);
            should.equal(res.body.payment.amount, 7000);
        });

        it('変更: 行が無ければ 404', async function () {
            models.JichitaiFeePayment.updateIfStatus.resolves(null);
            models.JichitaiFeePayment.findById.resolves(undefined);
            const res = fakeRes();
            await fees.paymentEdit({params: {id: ID}, body: {amount: 7000}}, res);
            should.equal(res.statusCode, 404);
        });

        it('提出・差し戻し・確定: 状態が合わなければ 409、合えば 200', async function () {
            models.JichitaiFeePayment.updateIfStatus.resolves(null);
            let res = fakeRes();
            await fees.paymentSubmit({params: {id: ID}}, res);
            should.equal(res.statusCode, 409);

            models.JichitaiFeePayment.updateIfStatus.resolves(paymentRow({status: 'confirmed'}));
            res = fakeRes();
            await fees.paymentConfirm({params: {id: ID}, user: {id: USER_ID}}, res);
            should.equal(res.statusCode, 200);
            const confirmCall = models.JichitaiFeePayment.updateIfStatus.lastCall;
            const fields = confirmCall.args[2];
            should.equal(fields.status, 'confirmed');
            should.equal(fields.confirmed_by_id, USER_ID);
            should.equal(fields.confirmed_by_kind, 'staff');
        });

        it('確定: 下書きと提出だけ（from に draft と submitted）', async function () {
            const res = fakeRes();
            await fees.paymentConfirm({params: {id: ID}, user: {id: USER_ID}}, res);
            should.deepEqual(models.JichitaiFeePayment.updateIfStatus.args[0][1], ['draft', 'submitted']);
        });

        it('取り消し: model の 404 / 409 をそのまま返す', async function () {
            models.JichitaiFeePayment.reverse.rejects(Object.assign(new Error('not found'), {statusCode: 404}));
            let res = fakeRes();
            await fees.paymentReverse({params: {id: ID}, user: {id: USER_ID}}, res);
            should.equal(res.statusCode, 404);

            models.JichitaiFeePayment.reverse.rejects(Object.assign(new Error('この行はすでに取り消してあります。'), {statusCode: 409}));
            res = fakeRes();
            await fees.paymentReverse({params: {id: ID}, user: {id: USER_ID}}, res);
            should.equal(res.statusCode, 409);
            should.equal(res.body.errors[0].message, 'この行はすでに取り消してあります。');
        });

        it('取り消し: 成功は 201 で取り消しの行を返す', async function () {
            const res = fakeRes();
            await fees.paymentReverse({params: {id: ID}, user: {id: USER_ID}}, res);
            should.equal(res.statusCode, 201);
            should.equal(res.body.payment.status, 'reversal');
            should.equal(models.JichitaiFeePayment.reverse.args[0][1].byId, USER_ID);
        });
    });
});
