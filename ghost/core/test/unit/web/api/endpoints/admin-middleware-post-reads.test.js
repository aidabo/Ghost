const should = require('should');
const {authAdminApi} = require('../../../../../core/server/web/api/endpoints/admin/middleware');

// Admin API の notImplemented（統合キーの許可リスト）。/post-reads/... の GET を統合キーでも通す。
// run の第 3 引数の既定値は統合キー。null を渡すと「スタッフのセッション」（api_key なし）。

const notImplemented = authAdminApi[authAdminApi.length - 1];

function run(url, method, apiKey = {id: 'integration'}) {
    return new Promise((resolve) => {
        const req = {api_key: apiKey, query: {}, url, method};
        notImplemented(req, {}, (error) => resolve(error || null));
    });
}

describe('Unit: admin middleware (post-reads allowlist)', function () {
    it('/post-reads/:id の GET は統合キーでも通る', async function () {
        should.equal(await run('/post-reads/' + 'a'.repeat(24), 'GET'), null);
    });

    it('許可していないメソッド（POST）は 501 のエラーにする', async function () {
        const error = await run('/post-reads/' + 'a'.repeat(24), 'POST');
        should.exist(error);
        should.equal(error.statusCode, 501);
    });

    it('統合キーでなければ（スタッフのセッション）POST でも許可リストに掛からない', async function () {
        should.equal(await run('/post-reads/' + 'a'.repeat(24), 'POST', null), null);
    });
});
