const models = require('../../../../core/server/models');
const should = require('should');
const sinon = require('sinon');

describe('Unit: models/jichitai_circular_delivery', function () {
    before(models.init);

    afterEach(function () {
        sinon.restore();
    });

    it('markRead: post_id・member_id・read_at・created_at を付けて insert する', async function () {
        const save = sinon.stub().resolves({id: 'new-row'});
        const forge = sinon.stub(models.JichitaiCircularDelivery, 'forge').returns({save});

        const result = await models.JichitaiCircularDelivery.markRead('p'.repeat(24), 'm'.repeat(24));

        should.equal(result.id, 'new-row');
        const attributes = forge.args[0][0];
        should.equal(attributes.post_id, 'p'.repeat(24));
        should.equal(attributes.member_id, 'm'.repeat(24));
        should.exist(attributes.read_at);
        should.exist(attributes.created_at);
        should.deepEqual(save.args[0][1], {method: 'insert'});
    });

    it('markRead: 一意制約で弾かれたら（既読）既存の行を返す', async function () {
        const save = sinon.stub().rejects(Object.assign(new Error('duplicate'), {code: 'ER_DUP_ENTRY'}));
        sinon.stub(models.JichitaiCircularDelivery, 'forge').returns({save});
        const findOne = sinon.stub(models.JichitaiCircularDelivery, 'findOne').resolves({id: 'existing-row'});

        const result = await models.JichitaiCircularDelivery.markRead('p', 'm');

        should.equal(result.id, 'existing-row');
        should.deepEqual(findOne.args[0][0], {post_id: 'p', member_id: 'm'});
    });

    it('markRead: SQLite の一意制約（SQLITE_CONSTRAINT_UNIQUE）も既読として既存行を返す', async function () {
        const save = sinon.stub().rejects(Object.assign(new Error('UNIQUE constraint failed: post_id, member_id'), {code: 'SQLITE_CONSTRAINT_UNIQUE'}));
        sinon.stub(models.JichitaiCircularDelivery, 'forge').returns({save});
        sinon.stub(models.JichitaiCircularDelivery, 'findOne').resolves({id: 'existing-row'});

        const result = await models.JichitaiCircularDelivery.markRead('p', 'm');

        should.equal(result.id, 'existing-row');
    });

    it('markRead: 実物の SQLite の形（code は SQLITE_CONSTRAINT・メッセージに UNIQUE constraint failed）も既読として扱う', async function () {
        const save = sinon.stub().rejects(Object.assign(new Error('SQLITE_CONSTRAINT: UNIQUE constraint failed: jichitai_circular_deliveries.post_id, jichitai_circular_deliveries.member_id'), {code: 'SQLITE_CONSTRAINT'}));
        sinon.stub(models.JichitaiCircularDelivery, 'forge').returns({save});
        sinon.stub(models.JichitaiCircularDelivery, 'findOne').resolves({id: 'existing-row'});

        const result = await models.JichitaiCircularDelivery.markRead('p', 'm');

        should.equal(result.id, 'existing-row');
    });

    it('markRead: 外部キー違反（存在しない post_id / member_id）は投げる', async function () {
        const save = sinon.stub().rejects(Object.assign(new Error('FOREIGN KEY constraint failed'), {code: 'SQLITE_CONSTRAINT'}));
        sinon.stub(models.JichitaiCircularDelivery, 'forge').returns({save});
        const findOne = sinon.stub(models.JichitaiCircularDelivery, 'findOne').resolves(null);

        try {
            await models.JichitaiCircularDelivery.markRead('p', 'm');
            should.fail('エラーになるはず');
        } catch (error) {
            should.equal(error.message, 'FOREIGN KEY constraint failed');
        }
        // 重複と決めつけて findOne に来ていない
        should.equal(findOne.called, false);
    });

    it('markRead: それ以外のエラーは投げる（飲み込まない）', async function () {
        sinon.stub(models.JichitaiCircularDelivery, 'forge').returns({save: sinon.stub().rejects(new Error('boom'))});

        try {
            await models.JichitaiCircularDelivery.markRead('p', 'm');
            should.fail('エラーになるはず');
        } catch (error) {
            should.equal(error.message, 'boom');
        }
    });
});
