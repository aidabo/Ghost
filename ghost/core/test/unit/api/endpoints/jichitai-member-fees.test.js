const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const membersService = require('../../../../core/server/services/members');
const logging = require('@tryghost/logging');
const memberFees = require('../../../../core/server/api/endpoints/jichitai-member-fees');

// 会員の「自分の世帯の会費」。会員セッション必須・自分の世帯の確定した行だけ。

function fakeRes() {
    const res = {statusCode: 200, body: null};
    res.status = (code) => {
        res.statusCode = code;
        return res;
    };
    res.json = (body) => {
        res.body = body;
        return res;
    };
    return res;
}

const MEMBER_ID = 'b'.repeat(24);
const HOUSEHOLD_ID = 'c'.repeat(24);

describe('Unit: jichitai-member-fees', function () {
    before(function () {
        models.init();
    });

    let originalSsr;

    beforeEach(function () {
        originalSsr = membersService.ssr;
        membersService.ssr = {getMemberDataFromSession: sinon.stub().resolves({id: MEMBER_ID})};
        sinon.stub(models.JichitaiMemberHousehold, 'findForMember').resolves({member_id: MEMBER_ID, household_id: HOUSEHOLD_ID});
        sinon.stub(models.JichitaiHousehold, 'findNameById').resolves({id: HOUSEHOLD_ID, name: '1-1'});
        sinon.stub(models.JichitaiFeeRound, 'list').resolves([{id: 'r'.repeat(24), year: 2026, round: 1, name: '前期', amount: 6000, due_on: null}]);
        sinon.stub(models.JichitaiFeePayment, 'listForHousehold').resolves([{id: 'p'.repeat(24), amount: 6000, status: 'confirmed'}]);
        sinon.stub(logging, 'error');
    });

    afterEach(function () {
        membersService.ssr = originalSsr;
        sinon.restore();
    });

    it('会員セッションが無ければ 403（Ghost の 400 ghost-members-ssr も 403 にそろえる）', async function () {
        membersService.ssr.getMemberDataFromSession.rejects(Object.assign(new Error('Cookie ghost-members-ssr not found'), {statusCode: 400}));
        let res = fakeRes();
        await memberFees.mine({}, res);
        should.equal(res.statusCode, 403);

        membersService.ssr.getMemberDataFromSession.rejects(Object.assign(new Error('no session'), {statusCode: 403}));
        res = fakeRes();
        await memberFees.mine({}, res);
        should.equal(res.statusCode, 403);
        should.equal(models.JichitaiFeeRound.list.called, false);
    });

    it('世帯に結ばれていなければ household: null（ほかの情報を出さない）', async function () {
        models.JichitaiMemberHousehold.findForMember.resolves(undefined);
        const res = fakeRes();
        await memberFees.mine({}, res);
        should.equal(res.statusCode, 200);
        should.deepEqual(res.body, {household: null, rounds: [], payments: []});
        should.equal(models.JichitaiFeePayment.listForHousehold.called, false);
    });

    it('自分の世帯の名前・回・確定した行だけを返す', async function () {
        const res = fakeRes();
        await memberFees.mine({}, res);
        should.equal(res.statusCode, 200);
        should.deepEqual(res.body.household, {id: HOUSEHOLD_ID, name: '1-1'});
        should.equal(res.body.rounds.length, 1);
        should.equal(res.body.payments[0].status, 'confirmed');
        // 引くのは自分の世帯の id だけ
        should.equal(models.JichitaiFeePayment.listForHousehold.args[0][0], HOUSEHOLD_ID);
    });

    it('世帯が消えていたら household: null（結び直してもらう）', async function () {
        models.JichitaiHousehold.findNameById.resolves(null);
        const res = fakeRes();
        await memberFees.mine({}, res);
        should.deepEqual(res.body, {household: null, rounds: [], payments: []});
    });

    it('model が落ちたら 500（中身を出さない）', async function () {
        models.JichitaiFeeRound.list.rejects(new Error('table missing: jichitai_fee_rounds'));
        const res = fakeRes();
        await memberFees.mine({}, res);
        should.equal(res.statusCode, 500);
        should.equal(JSON.stringify(res.body).includes('table missing'), false);
    });
});
