const assert = require('assert/strict');
const sinon = require('sinon');
const models = require('../../../../core/server/models');

// 保存（Post・タグ）の中から canAccessGroup を呼ぶときは、同じトランザクションで読む。
// SQLite は接続が 1 つなので、外で読むとトランザクションを待って止まる（グループの Post が保存できない）
describe('Unit: models/social-groups canAccessGroup の transacting', function () {
    before(function () {
        models.init();
    });

    afterEach(function () {
        sinon.restore();
    });

    const group = {id: 'g1', get: key => ({id: 'g1', status: 'active'})[key]};
    const user = roles => ({related: () => roles.map(name => ({get: () => name}))});

    it('reads the user and the membership in the caller transaction', async function () {
        const trx = {name: 'trx'};
        const userFind = sinon.stub(models.User, 'findOne').resolves(user(['Contributor']));
        const memberFind = sinon.stub(models.SocialGroupMember, 'findOne').resolves({get: key => ({status: 'active', role_id: 'r'})[key]});

        await models.SocialGroup.canAccessGroup(group, 'u1', 'read', {transacting: trx});

        assert.equal(userFind.firstCall.args[1].transacting, trx);
        assert.deepEqual(userFind.firstCall.args[1].withRelated, ['roles']);
        assert.equal(memberFind.firstCall.args[1].transacting, trx);
    });

    it('works as before without options', async function () {
        const userFind = sinon.stub(models.User, 'findOne').resolves(user(['Administrator']));
        assert.equal(await models.SocialGroup.canAccessGroup(group, 'u1', 'write'), true);
        assert.equal(userFind.firstCall.args[1].transacting, undefined);
    });
});
