const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const logging = require('@tryghost/logging');
const photoReads = require('../../../../core/server/api/endpoints/jichitai-ai-photo-reads');

// AI で読んだ写真の回数（費用の歯止め）。1 行 = 1 枚。上限は Host の環境変数。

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

describe('Unit: jichitai-ai-photo-reads', function () {
    let inserted;
    let chain;

    before(function () {
        models.init();
    });

    beforeEach(function () {
        inserted = [];
        chain = {
            where() {
                return chain;
            },
            andWhere() {
                return chain;
            },
            count() {
                return Promise.resolve([{count: 5}]);
            },
            insert(rows) {
                inserted.push(...rows);
                return Promise.resolve();
            }
        };
        sinon.stub(models.Base, 'knex').returns(chain);
        sinon.stub(logging, 'error');
    });

    afterEach(function () {
        sinon.restore();
    });

    describe('deskCount', function () {
        it('from と to が無い・逆なら 400', async function () {
            let res = fakeRes();
            await photoReads.deskCount({query: {}}, res);
            should.equal(res.statusCode, 400);

            res = fakeRes();
            await photoReads.deskCount({query: {from: '2026-12-01T00:00:00Z', to: '2026-11-01T00:00:00Z'}}, res);
            should.equal(res.statusCode, 400);
        });

        it('その間の枚数を返す', async function () {
            const res = fakeRes();
            await photoReads.deskCount({query: {from: '2026-12-01T00:00:00Z', to: '2027-01-01T00:00:00Z'}}, res);
            should.equal(res.statusCode, 200);
            should.equal(res.body.count, 5);
        });
    });

    describe('add', function () {
        it('kind と count を確かめる', async function () {
            let res = fakeRes();
            await photoReads.add({body: {kind: 'unknown', count: 1}}, res);
            should.equal(res.statusCode, 422);

            res = fakeRes();
            await photoReads.add({body: {kind: 'donation', count: 0}}, res);
            should.equal(res.statusCode, 422);

            res = fakeRes();
            await photoReads.add({body: {kind: 'donation', count: 51}}, res);
            should.equal(res.statusCode, 422);
        });

        it('count の行を足す（24 桁の id・kind・作成者）', async function () {
            const res = fakeRes();
            await photoReads.add({body: {kind: 'donation', count: 2}, user: {id: 'u'.repeat(24)}}, res);
            should.equal(res.statusCode, 201);
            should.equal(res.body.added, 2);
            should.equal(inserted.length, 2);
            inserted.forEach((row) => {
                should.equal(/^[0-9a-f]{24}$/.test(row.id), true);
                should.equal(row.kind, 'donation');
                should.equal(row.created_by, 'u'.repeat(24));
                should.equal(row.created_at instanceof Date, true);
            });
        });
    });
});
