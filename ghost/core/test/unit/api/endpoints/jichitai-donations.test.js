const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const logging = require('@tryghost/logging');
const donations = require('../../../../core/server/api/endpoints/jichitai-donations');

// 花代（寄付）。机は全部の列、公開の口は is_public の行だけ・寄付者名は返さない。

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

describe('Unit: jichitai-donations', function () {
    before(function () {
        models.init();
    });

    beforeEach(function () {
        sinon.stub(models.JichitaiDonation, 'list').resolves([]);
        sinon.stub(models.JichitaiDonation, 'listPublic').resolves([]);
        sinon.stub(models.JichitaiDonation, 'add').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiDonation, 'edit').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiDonation, 'findOne').resolves({id: ID});
        sinon.stub(models.JichitaiDonation, 'destroy').resolves();
        sinon.stub(logging, 'error');
    });

    afterEach(function () {
        sinon.restore();
    });

    describe('validateDonation', function () {
        it('名前は必須・現金は金額が必要・品物は品物の名前が必要', function () {
            let result = donations.validateDonation({donor_name: '  ', amount: 3000});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.donor_name), true);

            result = donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 0});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.amount), true);

            result = donations.validateDonation({donor_name: '山田', kind: 'item'});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.item), true);
        });

        it('品物は金額 0 でよい（金額は 0 にそろえる）', function () {
            const result = donations.validateDonation({donor_name: '山田', kind: 'item', item: '一升瓶', amount: 5000});
            should.equal(result.ok, true);
            should.equal(result.value.amount, 0);
        });

        it('公開は true / false だけ', function () {
            const result = donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 3000, is_public: 'true'});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.is_public), true);
        });

        it('班は前後の空白を落とし、空なら null。191 文字を超えたら断る', function () {
            const trimmed = donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 3000, band_name: '  1班  '});
            should.equal(trimmed.ok, true);
            should.equal(trimmed.value.band_name, '1班');

            const empty = donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 3000, band_name: '   '});
            should.equal(empty.ok, true);
            should.equal(empty.value.band_name, null);

            const long = donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 3000, band_name: '班'.repeat(192)});
            should.equal(long.ok, false);
            should.equal(Boolean(long.details.band_name), true);
        });
    });

    describe('机の口', function () {
        it('追加は created_by を context で渡す', async function () {
            const res = fakeRes();
            await donations.add({body: {donor_name: '山田', event: '夏祭り', kind: 'cash', amount: 3000}, user: {id: USER_ID}}, res);
            should.equal(res.statusCode, 201);
            const [data, options] = models.JichitaiDonation.add.args[0];
            should.equal(data.donor_name, '山田');
            should.equal(options.context.user, USER_ID);
        });

        it('班も一緒に保存する（写真の id は PR 2 まで触らない）', async function () {
            const res = fakeRes();
            await donations.add({body: {donor_name: '山田', event: '夏祭り', kind: 'cash', amount: 3000, band_name: '1班', photo_asset_id: ID}, user: {id: USER_ID}}, res);
            should.equal(res.statusCode, 201);
            const [data] = models.JichitaiDonation.add.args[0];
            should.equal(data.band_name, '1班');
            should.equal('photo_asset_id' in data, false);
        });

        it('削除: 行が無ければ 404、あれば 204', async function () {
            let res = fakeRes();
            await donations.destroy({params: {id: ID}}, res);
            should.equal(res.statusCode, 204);

            models.JichitaiDonation.findOne.resolves(null);
            res = fakeRes();
            await donations.destroy({params: {id: ID}}, res);
            should.equal(res.statusCode, 404);
        });
    });

    describe('公開の口', function () {
        it('model の公開の一覧をそのまま返す（寄付者名はモデルが返さない）', async function () {
            models.JichitaiDonation.listPublic.resolves([{event: '夏祭り', amount: 3000, kind: 'cash', item: null}]);
            const res = fakeRes();
            await donations.publicList({}, res);
            should.equal(res.statusCode, 200);
            should.deepEqual(res.body.donations[0], {event: '夏祭り', amount: 3000, kind: 'cash', item: null});
            should.equal('donor_name' in res.body.donations[0], false);
        });

        it('model が落ちたら 500（中身を出さない）', async function () {
            models.JichitaiDonation.listPublic.rejects(new Error('table missing'));
            const res = fakeRes();
            await donations.publicList({}, res);
            should.equal(res.statusCode, 500);
            should.equal(JSON.stringify(res.body).includes('table missing'), false);
        });
    });
});
