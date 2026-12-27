const assert = require('assert/strict');
const knex = require('knex');

// 領収書の「写真ごとのロック」（api/endpoints/social-receipts.js の withPhotoLock）は、
// プールから 1 本借りた接続で GET_LOCK を取り、knex.transaction(fn, {connection}) で
// 同じ接続の上で読み書きする。knex 2.x の transaction は config.connection を受け取り、
// それを使う（lib/execution/transaction.js の acquireConnection）。
// ここでは、プールが 1 本しかなくても止まらず、transaction の中が同じ接続であることを確かめる
// （別の接続を借りようとすると、プールが空でタイムアウトする）。
describe('knex.transaction の {connection}（写真ごとのロックの前提）', function () {
    let db;

    before(function () {
        db = knex({
            client: 'sqlite3',
            connection: {filename: ':memory:'},
            useNullAsDefault: true,
            pool: {min: 1, max: 1},
            acquireConnectionTimeout: 1000
        });
    });

    after(async function () {
        await db.destroy();
    });

    it('渡した接続をそのまま使う（プール 1 本でも止まらない）', async function () {
        const connection = await db.client.acquireConnection();
        try {
            const inside = await db.transaction(async (trx) => {
                await trx.raw('select 1');
                return trx.client.acquireConnection();
            }, {connection});
            assert.equal(inside, connection);
        } finally {
            await db.client.releaseConnection(connection);
        }
    });
});
