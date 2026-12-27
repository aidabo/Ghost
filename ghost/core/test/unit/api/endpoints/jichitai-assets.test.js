const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const logging = require('@tryghost/logging');
const assets = require('../../../../core/server/api/endpoints/jichitai-assets');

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

describe('Unit: jichitai-assets', function () {
    before(function () {
        models.init();
    });

    beforeEach(function () {
        sinon.stub(models.JichitaiAsset, 'list').resolves([]);
        sinon.stub(models.JichitaiAsset, 'add').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiAsset, 'edit').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiAsset, 'findOne').resolves({id: ID});
        sinon.stub(models.JichitaiAsset, 'destroy').resolves();
        sinon.stub(models.JichitaiAsset, 'importRows').resolves(2);
        sinon.stub(logging, 'error');
    });

    afterEach(function () {
        sinon.restore();
    });

    describe('validateAsset', function () {
        it('種類・名称は必須。文字の長さ・No.・処分した日を確かめる', function () {
            let result = assets.validateAsset({});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.kind), true);
            should.equal(Boolean(result.details.name), true);

            result = assets.validateAsset({kind: 'equipment', name: 'x', sort_order: -1, acquired: 'a'.repeat(65), disposed_on: '2026-02-30'});
            should.equal(Boolean(result.details.sort_order), true);
            should.equal(Boolean(result.details.acquired), true);
            should.equal(Boolean(result.details.disposed_on), true);

            result = assets.validateAsset({kind: 'property', name: ' 大人神輿 ', sort_order: '1', acquired: 'S22年 7月', quantity: '１基', disposed_on: ''});
            should.equal(result.ok, true);
            result.value.should.eql({kind: 'property', sort_order: 1, acquired: 'S22年 7月', name: '大人神輿', quantity: '１基', note: '', disposed_on: null});
        });

        it('数の No.・数量（数で来ても文字にする）', function () {
            const result = assets.validateAsset({kind: 'equipment', name: '机', sort_order: 3, quantity: 30});
            should.equal(result.value.quantity, '30');
        });
    });

    it('一覧は種類で絞れる。おかしな種類は 400', async function () {
        let res = fakeRes();
        await assets.list({query: {kind: 'property'}}, res);
        should.equal(models.JichitaiAsset.list.firstCall.args[0], 'property');
        res = fakeRes();
        await assets.list({query: {kind: 'x'}}, res);
        should.equal(res.statusCode, 400);
    });

    it('追加は 201・直すは 200・無い id は 404・消すと 204', async function () {
        let res = fakeRes();
        await assets.add({body: {kind: 'equipment', name: '発電機'}, user: {id: 'u1'}}, res);
        should.equal(res.statusCode, 201);
        should.equal(models.JichitaiAsset.add.firstCall.args[0].created_by, undefined);
        models.JichitaiAsset.add.firstCall.args[1].should.eql({context: {user: 'u1'}});

        res = fakeRes();
        await assets.edit({params: {id: ID}, body: {kind: 'equipment', name: '発電機', disposed_on: '2026-02-01'}}, res);
        should.equal(res.statusCode, 200);
        should.equal(models.JichitaiAsset.edit.firstCall.args[0].disposed_on, '2026-02-01');

        res = fakeRes();
        await assets.edit({params: {id: 'x'}, body: {}}, res);
        should.equal(res.statusCode, 404);

        models.JichitaiAsset.findOne.resolves(null);
        res = fakeRes();
        await assets.destroy({params: {id: ID}}, res);
        should.equal(res.statusCode, 404);
        models.JichitaiAsset.findOne.resolves({id: ID});
        res = fakeRes();
        await assets.destroy({params: {id: ID}}, res);
        should.equal(res.statusCode, 204);
    });

    it('一度に入れる: 1 行でも直すところがあれば 400 で何も入れない。409 はそのまま返す', async function () {
        let res = fakeRes();
        await assets.importAssets({body: {kind: 'property', items: [{name: '大人神輿', sort_order: 1}, {name: '', sort_order: 2}]}}, res);
        should.equal(res.statusCode, 400);
        should.equal(Boolean(res.body.errors[0].details['items.1']), true);
        should.equal(models.JichitaiAsset.importRows.called, false);

        res = fakeRes();
        await assets.importAssets({body: {kind: 'property', items: [{name: '大人神輿', sort_order: 1, acquired: 'S22年 7月'}]}, user: {id: 'u1'}}, res);
        should.equal(res.statusCode, 200);
        res.body.should.eql({imported: 2});
        models.JichitaiAsset.importRows.firstCall.args.should.eql(['property', [{sort_order: 1, acquired: 'S22年 7月', name: '大人神輿', quantity: '', note: ''}], {context: {user: 'u1'}}]);

        const conflict = new Error('この一覧にはもう行があります');
        conflict.errorType = 'ConflictError';
        models.JichitaiAsset.importRows.rejects(conflict);
        res = fakeRes();
        await assets.importAssets({body: {kind: 'property', items: [{name: '太鼓'}]}}, res);
        should.equal(res.statusCode, 409);

        res = fakeRes();
        await assets.importAssets({body: {kind: 'property', items: []}}, res);
        should.equal(res.statusCode, 400);
    });

    it('一度に入れる: 処分した日の付いた行・501 行は 400', async function () {
        let res = fakeRes();
        await assets.importAssets({body: {kind: 'equipment', items: [{name: '机', disposed_on: '2026-02-01'}]}}, res);
        should.equal(res.statusCode, 400);
        should.equal(Boolean(res.body.errors[0].details['items.0']), true);

        res = fakeRes();
        await assets.importAssets({body: {kind: 'equipment', items: Array.from({length: 501}, (_, index) => ({name: `机${index}`}))}}, res);
        should.equal(res.statusCode, 400);
        should.equal(models.JichitaiAsset.importRows.called, false);
    });

    it('実在しない id を直すと 404（モデルの NotFoundError）', async function () {
        const missing = new Error('not found');
        missing.errorType = 'NotFoundError';
        models.JichitaiAsset.edit.rejects(missing);
        const res = fakeRes();
        await assets.edit({params: {id: ID}, body: {kind: 'equipment', name: '机'}}, res);
        should.equal(res.statusCode, 404);
    });
});
