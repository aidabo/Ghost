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

    describe('a group with event tags cannot become public', function () {
        const knexWith = tag => () => ({where: () => ({first: async () => tag})});
        const save = (attrs, tag) => {
            sinon.stub(models.User, 'findOne').resolves({id: 'u1'});
            sinon.stub(models.SocialGroup, 'findOne').resolves({status: 'active'});
            const group = models.SocialGroup.forge({id: 'g1', creator_id: 'u1', group_name: 'n', type: 'private', status: 'active'});
            group._previousAttributes = {...group.attributes};
            group.set(attrs);
            return group.validateFields(group, {}, {transacting: knexWith(tag)});
        };

        it('refuses private → public when the group has an event tag', async function () {
            await assert.rejects(save({type: 'public'}, {id: 't1'}), err => err.errorType === 'ValidationError' && err.property === 'type');
        });

        it('lets a group without event tags become public', async function () {
            await save({type: 'public'}, undefined);
        });

        it('does not look at tags when the type does not change', async function () {
            await save({group_name: 'renamed'}, {id: 't1'});
        });
    });
});
