const should = require('should');
const {authAdminApi} = require('../../../../../core/server/web/api/endpoints/admin/middleware');

// Admin API の notImplemented（統合キーの許可リスト）。/jichitai/... の GET を統合キーでも通す。

const notImplemented = authAdminApi[authAdminApi.length - 1];

function run(url, method, apiKey = {id: 'integration'}) {
    return new Promise((resolve) => {
        const req = {api_key: apiKey, query: {}, url, method};
        notImplemented(req, {}, (error) => resolve(error || null));
    });
}

describe('Unit: admin middleware (jichitai allowlist)', function () {
    it('/jichitai/circulars/:id/reads の GET は統合キーでも通る', async function () {
        should.equal(await run('/jichitai/circulars/' + 'a'.repeat(24) + '/reads', 'GET'), null);
    });

    it('許可していないメソッド（POST）は 501 のエラーにする', async function () {
        const error = await run('/jichitai/circulars/' + 'a'.repeat(24) + '/reads', 'POST');
        should.exist(error);
        should.equal(error.statusCode, 501);
    });

    it('統合キーでなければ（スタッフのセッション）POST でも許可リストに掛からない', async function () {
        should.equal(await run('/jichitai/circulars/' + 'a'.repeat(24) + '/reads', 'POST', null), null);
    });
});
