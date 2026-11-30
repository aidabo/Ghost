const should = require('should');
const mockKnex = require('mock-knex');
const db = require('../../../../core/server/data/db');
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

describe('Unit: jichitai-circular-reads', function () {
    const tracker = mockKnex.getTracker();

    before(function () {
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

        const res = fakeRes();
        await summaryEndpoint.summary({params: {post_id: 'a'.repeat(24)}}, res);
        should.equal(res.statusCode, 200);
        should.deepEqual(res.body, {read: 3, members: 10});
        should.equal(Object.keys(res.body).includes('member_id'), false);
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
