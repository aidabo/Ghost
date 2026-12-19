const should = require('should');
const errors = require('@tryghost/errors');
const models = require('../../../../core/server/models');
const {assertTagsInGroup, assertPostTagsInGroup} = require('../../../../core/server/models/tag');

// G15（jibunsee-react docs/planning/event-group-plan.md）: グループのイベントのタグは、そのグループの Post・ページにだけ。
// 公開の口（TagPublic）にはグループのイベントのタグを出さない
describe('Unit: models/tag group scope of posts and pages', function () {
    before(function () {
        models.init();
    });

    // knex('tags').select().whereNotNull().where(fn) の形だけをまねる。where(fn) は受けた qb に何を呼んだかを記録する
    function fakeKnex(rows) {
        const calls = {where: []};
        const knex = (table) => {
            calls.table = table;
            const qb = {
                select() {
                    return qb;
                },
                whereNotNull(col) {
                    calls.notNull = col;
                    return qb;
                },
                where(fn) {
                    const inner = {
                        orWhereIn: (col, vals) => calls.where.push(['or', col, vals]),
                        whereIn: (col, sub) => calls.where.push(['in', col, typeof sub])
                    };
                    fn(inner);
                    return Promise.resolve(rows);
                }
            };
            return qb;
        };
        return {knex, calls};
    }

    it('lets a post of the group use the group event tag', async function () {
        const {knex} = fakeKnex([{slug: 'event-cruise', group_id: 'g1'}]);
        await assertTagsInGroup({ids: ['t1']}, 'g1', {transacting: knex});
    });

    it('refuses a public post with a group event tag', async function () {
        const {knex} = fakeKnex([{slug: 'event-cruise', group_id: 'g1'}]);
        const err = await assertTagsInGroup({slugs: ['event-cruise']}, null, {transacting: knex}).then(() => null, e => e);
        should.exist(err);
        (err instanceof errors.ValidationError).should.be.true();
        err.property.should.eql('tags');
        err.message.should.match(/event-cruise/);
    });

    it('refuses a post of another group', async function () {
        const {knex} = fakeKnex([{slug: 'event-cruise', group_id: 'g1'}]);
        const err = await assertTagsInGroup({names: ['#Cruise']}, 'g2', {transacting: knex}).then(() => null, e => e);
        (err instanceof errors.ValidationError).should.be.true();
    });

    it('looks only at tags with a group, by id, slug and name', async function () {
        const {knex, calls} = fakeKnex([]);
        await assertTagsInGroup({ids: ['t1', undefined], slugs: ['event-a'], names: ['A']}, null, {transacting: knex});
        calls.table.should.eql('tags');
        calls.notNull.should.eql('tags.group_id');
        calls.where.should.eql([['or', 'tags.id', ['t1']], ['or', 'tags.slug', ['event-a']], ['or', 'tags.name', ['A']]]);
    });

    it('does not query when no tags are given', async function () {
        const {knex, calls} = fakeKnex([{slug: 'x', group_id: 'g1'}]);
        await assertTagsInGroup({ids: [], slugs: [undefined]}, null, {transacting: knex});
        should.not.exist(calls.table);
    });

    it('checks the tags a post already has when only its group changes', async function () {
        const {knex, calls} = fakeKnex([{slug: 'event-cruise', group_id: 'g1'}]);
        const err = await assertPostTagsInGroup('p1', null, {transacting: knex}).then(() => null, e => e);
        (err instanceof errors.ValidationError).should.be.true();
        calls.where.should.eql([['in', 'tags.id', 'function']]);
    });

    describe('public tag read (findOne)', function () {
        const sinon = require('sinon');
        afterEach(function () {
            sinon.restore();
        });
        const stubRead = groupId => sinon.stub(models.Tag, 'findOne').resolves(models.Tag.forge({id: 't1', slug: 'event-cruise', group_id: groupId}));

        it('does not find a group event tag', async function () {
            stubRead('g1');
            should(await models.TagPublic.findOne({slug: 'event-cruise'}, {context: {public: true}})).be.null();
        });
        it('finds a public tag', async function () {
            stubRead(null);
            (await models.TagPublic.findOne({slug: 'event-cruise'}, {context: {public: true}})).id.should.eql('t1');
        });
        it('reads group_id in the same query even when columns are narrowed', async function () {
            const read = stubRead(null);
            await models.TagPublic.findOne({slug: 'event-cruise'}, {columns: ['id', 'name']});
            read.firstCall.args[1].columns.should.eql(['id', 'name', 'group_id']);
            await models.TagPublic.findOne({slug: 'event-cruise'}, {columns: 'id,group_id'});
            read.secondCall.args[1].columns.should.eql(['id', 'group_id']);
        });
    });

    describe('public tag count', function () {
        const sinon = require('sinon');
        afterEach(function () {
            sinon.restore();
        });

        it('counts with the filter through the same path as the list (group tags left out by enforcedFilters)', async function () {
            const count = sinon.stub().resolves([{count: 3}]);
            const query = sinon.stub(models.TagPublic, 'getFilteredCollectionQuery').returns({count});
            (await models.TagPublic.getCount('slug:news')).should.eql({count: 3});
            query.firstCall.args[0].should.eql({filter: 'slug:news'});
            count.firstCall.args[0].should.eql({count: 'tags.id'});
        });

        it('counts all public tags without a filter', async function () {
            sinon.stub(models.TagPublic, 'getFilteredCollectionQuery').returns({count: async () => [{count: '7'}]});
            (await models.TagPublic.getCount()).should.eql({count: 7});
        });
    });

    describe('bulk add tags (assertTagsOnPosts)', function () {
        const {assertTagsOnPosts} = require('../../../../core/server/models/tag');
        // knex('tags')…whereNotNull() はグループのタグを、knex('posts')…first() は「そのグループでない Post」を返す
        function fakeKnex({groupTags, outsidePost}) {
            const calls = [];
            const knex = (table) => {
                const qb = {
                    select: () => qb,
                    whereIn: (col, vals) => {
                        calls.push([table, col, vals]);
                        return qb;
                    },
                    whereNotNull: async () => groupTags,
                    where: (fn) => {
                        // 「グループが無い、または違うグループ」の条件を記録する
                        const cond = [];
                        const rec = {
                            whereNull: (col) => {
                                cond.push(['null', col]);
                                return rec;
                            },
                            orWhereNot: (col, val) => {
                                cond.push(['or-not', col, val]);
                                return rec;
                            }
                        };
                        fn.call(rec);
                        calls.push([table, 'where', cond]);
                        return qb;
                    },
                    first: async () => outsidePost
                };
                return qb;
            };
            return {knex, calls};
        }

        it('refuses when a target post is outside the tag group (public included)', async function () {
            const {knex} = fakeKnex({groupTags: [{slug: 'event-cruise', group_id: 'g1'}], outsidePost: {id: 'p2'}});
            const err = await assertTagsOnPosts(['t1'], ['p1', 'p2'], {transacting: knex}).then(() => null, e => e);
            (err instanceof errors.ValidationError).should.be.true();
            err.property.should.eql('tags');
        });

        it('looks for posts that are public or of another group', async function () {
            const {knex, calls} = fakeKnex({groupTags: [{slug: 'event-cruise', group_id: 'g1'}], outsidePost: undefined});
            await assertTagsOnPosts(['t1'], ['p1'], {transacting: knex});
            calls.should.containEql(['posts', 'id', ['p1']]);
            calls.should.containEql(['posts', 'where', [['null', 'group_id'], ['or-not', 'group_id', 'g1']]]);
        });

        it('lets all posts of the group get the tag', async function () {
            const {knex} = fakeKnex({groupTags: [{slug: 'event-cruise', group_id: 'g1'}], outsidePost: undefined});
            await assertTagsOnPosts(['t1'], ['p1'], {transacting: knex});
        });

        it('does not look at posts when no tag has a group', async function () {
            const {knex, calls} = fakeKnex({groupTags: [], outsidePost: {id: 'p1'}});
            await assertTagsOnPosts(['t1', undefined], ['p1'], {transacting: knex});
            calls.should.eql([['tags', 'id', ['t1']]]);
        });

        it('is on the Tag model for PostsService', function () {
            models.Tag.assertTagsOnPosts.should.equal(assertTagsOnPosts);
        });
    });

    it('the public tag model never returns group event tags', function () {
        models.TagPublic.forge().enforcedFilters({context: {public: true}}).should.eql('group_id:null');
    });
});
