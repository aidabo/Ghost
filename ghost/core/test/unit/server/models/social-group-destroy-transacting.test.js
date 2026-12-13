const assert = require('assert/strict');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const ghostBookshelf = require('../../../../core/server/models/base');

// グループを消す口（api/endpoints/social-groups.js）は、家族のアルバムの片付けと一緒にトランザクションで消す。
// onDestroying（記事を Trash へ移す）も同じトランザクションで読む・書く（SQLite は接続が 1 つで、外で読むと止まる）。
describe('Unit: models/social-groups onDestroying の transacting', function () {
    before(function () {
        models.init();
    });

    afterEach(function () {
        sinon.restore();
    });

    const group = attrs => ({id: attrs.id, get: key => attrs[key], toJSON: () => attrs});

    it('Trash を探すのも記事を移すのも、呼んだ側のトランザクションで', async function () {
        const trx = {name: 'trx'};
        const findOne = sinon.stub(models.SocialGroup, 'findOne').resolves(group({id: 'trash', group_name: 'Trash'}));
        const calls = {};
        const qb = {
            transacting(value) {
                calls.transacting = value;
                return qb;
            },
            where(...args) {
                calls.where = args;
                return qb;
            },
            update: async (...args) => {
                calls.update = args;
                return 2;
            }
        };
        sinon.stub(ghostBookshelf, 'knex').callsFake((table) => {
            calls.table = table;
            return qb;
        });

        // Bookshelf の destroying は (model, options) で呼ぶ（models/user.js の onDestroying と同じ）
        await models.SocialGroup.prototype.onDestroying(group({id: 'g1', group_name: 'family'}), {transacting: trx});

        assert.equal(findOne.firstCall.args[1].transacting, trx);
        assert.equal(calls.table, 'posts');
        assert.equal(calls.transacting, trx);
        assert.deepEqual(calls.where, ['group_id', 'g1']);
        assert.deepEqual(calls.update, ['group_id', 'trash']);
    });

    it('Trash のグループは消せない', async function () {
        await assert.rejects(models.SocialGroup.prototype.onDestroying(group({id: 'trash', group_name: 'Trash'}), {}), /Trash/);
    });
});
