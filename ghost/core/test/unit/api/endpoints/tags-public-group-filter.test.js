const should = require('should');
const errors = require('@tryghost/errors');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const tagsPublic = require('../../../../core/server/api/endpoints/tags-public');

// ログインなしのタグの口では tags.group_id で絞らせない（jibunsee-react docs/planning/event-group-plan.md G6）
describe('Unit: endpoints/tags-public group_id filter', function () {
    before(function () {
        models.init();
    });

    afterEach(function () {
        sinon.restore();
    });

    for (const filter of ["group_id:'abc'", 'slug:event-a+group_id:abc', 'group_id:-null', "GROUP_ID:'abc'", 'Group_Id:abc', 'tags.group_id:abc', "(visibility:public,group_id:['a','b'])", 'slug:[unparsable']) {
        it(`refuses filter ${filter}`, async function () {
            const findPage = sinon.stub(models.TagPublic, 'findPage').resolves({data: [], meta: {}});
            const err = await tagsPublic.browse.query({options: {filter}}).then(() => null, e => e);
            should.exist(err);
            (err instanceof errors.BadRequestError).should.be.true();
            findPage.called.should.be.false();
        });
    }

    for (const filter of ['visibility:public', "slug:'group_id'", "name:'GROUP_ID の会'"]) {
        it(`still lists tags with filter ${filter}`, async function () {
            const findPage = sinon.stub(models.TagPublic, 'findPage').resolves({data: [], meta: {}});
            await tagsPublic.browse.query({options: {filter}});
            findPage.calledOnce.should.be.true();
        });
    }
});
