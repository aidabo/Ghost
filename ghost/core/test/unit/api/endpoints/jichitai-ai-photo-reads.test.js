const fs = require('fs');
const path = require('path');
const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const logging = require('@tryghost/logging');
const photoReads = require('../../../../core/server/api/endpoints/jichitai-ai-photo-reads');

// AI で読んだ写真の枚数（月ごとの合計）。Host が読み取りの前に予約し、上限を超える予約は 429。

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
    let chain;

    before(function () {
        models.init();
    });

    beforeEach(function () {
        chain = {
            inserted: [],
            updated: null,
            incremented: null,
            locked: false,
            allowUpdate: 1,
            used: 0,
            insert(row) {
                chain.inserted.push(row);
                return {
                    onConflict() {
                        return {
                            ignore() {
                                return Promise.resolve();
                            }
                        };
                    }
                };
            },
            where() {
                return chain;
            },
            andWhereRaw() {
                chain.locked = true;
                return chain;
            },
            first() {
                return Promise.resolve({month: '2026-12', used: chain.used});
            },
            increment(amount) {
                chain.incremented = amount;
                if (chain.allowUpdate && typeof chain.nextUsed === 'number') {
                    chain.used = chain.nextUsed;
                }
                return Promise.resolve(chain.allowUpdate);
            },
            update() {
                return Promise.resolve(1);
            }
        };
        sinon.stub(models.Base, 'knex').returns(chain);
        sinon.stub(logging, 'error');
    });

    afterEach(function () {
        sinon.restore();
    });

    it('ルートの結線: /jichitai/ai-photo-reads の handler が実在する（add のような消えた名前を指さない）', function () {
        const source = fs.readFileSync(
            path.join(__dirname, '../../../../core/server/web/api/endpoints/admin/custom-routes.js'),
            'utf8'
        );
        const names = [...source.matchAll(/jichitaiAiPhotoReads\.(\w+)/g)].map((match) => match[1]);
        should.equal(names.length > 0, true);
        names.forEach((name) => {
            should.equal(typeof photoReads[name], 'function', name);
        });
    });

    describe('deskGet', function () {
        it('month の形を確かめ、その月の合計を返す', async function () {
            let res = fakeRes();
            await photoReads.deskGet({query: {}}, res);
            should.equal(res.statusCode, 400);

            chain.used = 7;
            res = fakeRes();
            await photoReads.deskGet({query: {month: '2026-12'}}, res);
            should.equal(res.statusCode, 200);
            should.equal(res.body.used, 7);
        });
    });

    describe('reserve', function () {
        it('month・count・limit を確かめる', async function () {
            let res = fakeRes();
            await photoReads.reserve({body: {}}, res);
            should.equal(res.statusCode, 422);

            res = fakeRes();
            await photoReads.reserve({body: {month: '2026-12', count: 0, limit: 200}}, res);
            should.equal(res.statusCode, 422);

            res = fakeRes();
            await photoReads.reserve({body: {month: '2026-12', count: 1, limit: -1}}, res);
            should.equal(res.statusCode, 422);

            // 0（無制限）は受けない（上限を外せないように）
            res = fakeRes();
            await photoReads.reserve({body: {month: '2026-12', count: 1, limit: 0}}, res);
            should.equal(res.statusCode, 422);

            res = fakeRes();
            await photoReads.reserve({body: {month: '2026-12', count: 1, limit: 100001}}, res);
            should.equal(res.statusCode, 422);

            res = fakeRes();
            await photoReads.reserve({body: {month: '2026-12', count: 0, limit: 50}}, res);
            should.equal(res.statusCode, 422);
        });

        it('上限の内なら足して 201（残りを返す）', async function () {
            chain.used = 9;
            chain.nextUsed = 11;
            const res = fakeRes();
            await photoReads.reserve({body: {month: '2026-12', count: 2, limit: 50}}, res);
            should.equal(res.statusCode, 201);
            should.equal(res.body.used, 11);
            should.equal(res.body.remaining, 39);
            should.equal(chain.inserted.length, 1);
            should.equal(chain.locked, true); // used + count <= limit を 1 文で見ている
        });

        it('上限を超える予約は 429（足さない）', async function () {
            chain.allowUpdate = 0;
            chain.used = 50;
            const res = fakeRes();
            await photoReads.reserve({body: {month: '2026-12', count: 1, limit: 50}}, res);
            should.equal(res.statusCode, 429);
            should.equal(res.body.used, 50);
            should.equal(res.body.remaining, 0);
        });

        it('負の count は払い戻し（used を 0 未満にしない）', async function () {
            chain.used = 2;
            chain.nextUsed = 1;
            let res = fakeRes();
            await photoReads.reserve({body: {month: '2026-12', count: -1, limit: 50}}, res);
            should.equal(res.statusCode, 201);
            should.equal(res.body.used, 1);

            // 戻しすぎは 409（足さない）
            chain.allowUpdate = 0;
            chain.used = 0;
            res = fakeRes();
            await photoReads.reserve({body: {month: '2026-12', count: -1, limit: 50}}, res);
            should.equal(res.statusCode, 409);
        });

        it('上限の条件はいつも入る（limit は 1 以上だけ）', async function () {
            chain.nextUsed = 3;
            const res = fakeRes();
            await photoReads.reserve({body: {month: '2026-12', count: 3, limit: 5}}, res);
            should.equal(res.statusCode, 201);
            should.equal(chain.locked, true);
            should.equal(res.body.remaining, 2);
        });
    });
});
