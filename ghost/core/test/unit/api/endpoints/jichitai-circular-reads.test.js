const should = require('should');
const sinon = require('sinon');
const mockKnex = require('mock-knex');
const db = require('../../../../core/server/data/db');
const models = require('../../../../core/server/models');
const summaryEndpoint = require('../../../../core/server/api/endpoints/jichitai-circular-reads');

// 回覧の既読の集計（役員の机）。返すのは人数だけ。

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

function fakePost(tags = ['#回覧']) {
    return {
        related() {
            return {models: tags.map(name => ({get: () => name}))};
        }
    };
}

describe('Unit: jichitai-circular-reads', function () {
    const tracker = mockKnex.getTracker();

    before(function () {
        models.init();
        mockKnex.mock(db.knex);
        tracker.install();
    });

    after(function () {
        tracker.uninstall();
        mockKnex.unmock(db.knex);
    });

    it('既読の人数と会員の人数だけを返す', async function () {
        tracker.on('query', (query) => {
            if (String(query.sql).includes('jichitai_circular_deliveries')) {
                query.response([{count: 3}]);
            } else {
                query.response([{count: 10}]);
            }
        });

        const postStub = sinon.stub(models.Post, 'findOne').resolves(fakePost());
        const res = fakeRes();
        await summaryEndpoint.summary({params: {post_id: 'a'.repeat(24)}}, res);
        postStub.restore();
        should.equal(res.statusCode, 200);
        should.equal(res.body.read, 3);
        should.equal(res.body.members, 10);
        should.equal(res.body.rate, 30);
        should.equal(typeof res.body.as_of, 'string');
        should.equal(Object.keys(res.body).includes('member_id'), false);
    });

    it('会員が 0 人なら rate は 0（0 除算しない）', async function () {
        // 既読はあるのに会員が 0 人（0 で割らないこと）
        tracker.on('query', (query) => {
            if (String(query.sql).includes('jichitai_circular_deliveries')) {
                query.response([{count: 3}]);
            } else {
                query.response([{count: 0}]);
            }
        });
        const postStub = sinon.stub(models.Post, 'findOne').resolves(fakePost());
        const res = fakeRes();
        await summaryEndpoint.summary({params: {post_id: 'a'.repeat(24)}}, res);
        postStub.restore();
        should.equal(res.statusCode, 200);
        should.equal(res.body.read, 3);
        should.equal(res.body.members, 0);
        should.equal(res.body.rate, 0);
    });

    it('#回覧 でない Post は 404（0 人と誤表示しない）', async function () {
        const postStub = sinon.stub(models.Post, 'findOne').resolves(fakePost(['#お知らせ']));
        let queried = false;
        tracker.on('query', (query) => {
            queried = true;
            query.response([]);
        });
        const res = fakeRes();
        await summaryEndpoint.summary({params: {post_id: 'a'.repeat(24)}}, res);
        postStub.restore();
        should.equal(res.statusCode, 404);
        should.equal(queried, false);
    });

    it('id の形が違うときは 404（DB を引かない）', async function () {
        let queried = false;
        tracker.on('query', (query) => {
            queried = true;
            query.response([]);
        });
        const res = fakeRes();
        await summaryEndpoint.summary({params: {post_id: 'not-an-id'}}, res);
        should.equal(res.statusCode, 404);
        should.equal(queried, false);
    });
});
