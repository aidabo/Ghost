const should = require('should');
const sinon = require('sinon');
const mockKnex = require('mock-knex');
const db = require('../../../../core/server/data/db');
const models = require('../../../../core/server/models');
const summaryEndpoint = require('../../../../core/server/api/endpoints/post-reads');

// Post の既読の集計（人数だけ）。

function fakePost({type = 'post', status = 'published', visibility = 'public', publicPost = true} = {}) {
    return {id: 'a'.repeat(24), get: (key) => ({type, status, visibility, public_post: publicPost}[key]), visibility};
}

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

describe('Unit: post-reads', function () {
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

    afterEach(function () {
        sinon.restore();
    });

    it('既読の人数と会員の人数だけを返す（率・時刻つき）', async function () {
        tracker.on('query', (query) => {
            if (String(query.sql).includes('members_post_reads')) {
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
        tracker.on('query', (query) => {
            if (String(query.sql).includes('members_post_reads')) {
                query.response([{count: 3}]);
            } else {
                query.response([{count: 0}]);
            }
        });
        const postStub = sinon.stub(models.Post, 'findOne').resolves(fakePost());
        const res = fakeRes();
        await summaryEndpoint.summary({params: {post_id: 'a'.repeat(24)}}, res);
        postStub.restore();
        should.equal(res.body.read, 3);
        should.equal(res.body.members, 0);
        should.equal(res.body.rate, 0);
    });

    it('Post が無い・id の形が違うときは 404（DB を引かない）', async function () {
        let queried = false;
        tracker.on('query', (query) => {
            queried = true;
            query.response([]);
        });
        const postStub = sinon.stub(models.Post, 'findOne').resolves(null);
        let res = fakeRes();
        await summaryEndpoint.summary({params: {post_id: 'a'.repeat(24)}}, res);
        should.equal(res.statusCode, 404);

        // Page は対象外
        postStub.resolves(fakePost({type: 'page'}));
        res = fakeRes();
        await summaryEndpoint.summary({params: {post_id: 'a'.repeat(24)}}, res);
        should.equal(res.statusCode, 404);

        // 非公開グループの中の記事も対象外
        postStub.resolves(fakePost({publicPost: false}));
        res = fakeRes();
        await summaryEndpoint.summary({params: {post_id: 'a'.repeat(24)}}, res);
        should.equal(res.statusCode, 404);

        res = fakeRes();
        await summaryEndpoint.summary({params: {post_id: 'not-an-id'}}, res);
        postStub.restore();
        should.equal(res.statusCode, 404);
        should.equal(queried, false);
    });
});
