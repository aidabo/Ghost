const should = require('should');
const sinon = require('sinon');
const errors = require('@tryghost/errors');
const models = require('../../../../core/server/models');
const ghostBookshelf = require('../../../../core/server/models/base');

// tags.group_id（イベントの見られる範囲）の決め: jibunsee-react docs/planning/event-group-plan.md G1・G10
function assertGroupLocked(err) {
    should.exist(err);
    (err instanceof errors.ValidationError).should.be.true();
    err.property.should.eql('group_id');
    err.message.should.match(/posts, pages or albums use the tag/);
}

describe('Unit: models/tag group_id', function () {
    before(function () {
        models.init();
    });

    beforeEach(function () {
        // 新しいタグの slug 作り（DB を読む）はここでは見ない
        sinon.stub(ghostBookshelf.Model, 'generateSlug').callsFake(async (Model, base) => base);
    });

    afterEach(function () {
        sinon.restore();
    });

    /** 表ごとに first() が返す行を決める、knex の代わり */
    function fakeKnex(rows) {
        const calls = [];
        const knex = (table) => ({
            where(column, value) {
                calls.push({table, column, value});
                return {first: async () => rows[table] || undefined};
            }
        });
        knex.calls = calls;
        return knex;
    }

    /** DB から読んだ行（id あり）として作り、そこから group_id を変える（fetch と同じく _previousAttributes を持つ） */
    function existingTag(attrs, nextGroupId) {
        const tag = models.Tag.forge(Object.assign({name: 'Cruise', slug: 'event-cruise'}, attrs));
        tag._previousAttributes = Object.assign({}, tag.attributes);
        tag._reset();
        tag.set('group_id', nextGroupId);
        return tag;
    }

    async function save(tag, knex) {
        return tag.onSaving(tag, tag.attributes, {context: {internal: true}, transacting: knex});
    }

    it('creates a public tag without reading groups', async function () {
        const knex = fakeKnex({});
        const tag = models.Tag.forge({name: 'Cruise', slug: 'event-cruise'});
        await save(tag, knex);
        knex.calls.should.eql([]);
    });

    it('creates a group tag when the group exists', async function () {
        const knex = fakeKnex({social_groups: {id: 'g1'}});
        const tag = models.Tag.forge({name: 'Cruise', slug: 'event-cruise', group_id: 'g1'});
        await save(tag, knex);
        knex.calls.map(c => c.table).should.eql(['social_groups']);
    });

    it('refuses a group that does not exist', async function () {
        const knex = fakeKnex({});
        const tag = models.Tag.forge({name: 'Cruise', slug: 'event-cruise', group_id: 'missing'});
        const err = await save(tag, knex).then(() => null, e => e);
        should.exist(err);
        (err instanceof errors.ValidationError).should.be.true();
        err.property.should.eql('group_id');
    });

    it('treats an empty group_id as public', async function () {
        const knex = fakeKnex({});
        const tag = models.Tag.forge({name: 'Cruise', slug: 'event-cruise', group_id: ''});
        await save(tag, knex);
        should(tag.get('group_id')).be.null();
        knex.calls.should.eql([]);
    });

    it('changes the group while no post or page uses the tag', async function () {
        const knex = fakeKnex({social_groups: {id: 'g2'}});
        const tag = existingTag({id: 't1', group_id: 'g1'}, 'g2');
        await save(tag, knex);
        knex.calls.map(c => c.table).sort().should.eql(['posts_tags', 'social_components', 'social_groups', 'social_photo_albums']);
    });

    it('refuses to change the group once a post uses the tag', async function () {
        const knex = fakeKnex({social_groups: {id: 'g1'}, posts_tags: {id: 'pt1'}});
        const tag = existingTag({id: 't1', group_id: null}, 'g1');
        const err = await save(tag, knex).then(() => null, e => e);
        should.exist(err);
        assertGroupLocked(err);
    });

    it('refuses to make it public once a page uses the tag', async function () {
        const knex = fakeKnex({social_components: {id: 'c1'}});
        const tag = existingTag({id: 't1', group_id: 'g1'}, null);
        const err = await save(tag, knex).then(() => null, e => e);
        should.exist(err);
        assertGroupLocked(err);
    });

    it('refuses to change the group once an album uses the tag', async function () {
        const knex = fakeKnex({social_groups: {id: 'g2'}, social_photo_albums: {id: 'a1'}});
        const tag = existingTag({id: 't1', group_id: 'g1'}, 'g2');
        const err = await save(tag, knex).then(() => null, e => e);
        should.exist(err);
        assertGroupLocked(err);
    });

    it('does not check anything when other fields change', async function () {
        const knex = fakeKnex({posts_tags: {id: 'pt1'}});
        const tag = existingTag({id: 't1', group_id: 'g1'}, 'g1');
        tag.set('description', 'new');
        await save(tag, knex);
        knex.calls.should.eql([]);
    });

    describe('write permission on the group', function () {
        const asUser = {context: {user: 'u1'}};
        async function saveAs(tag, knex, options) {
            return tag.onSaving(tag, tag.attributes, Object.assign({transacting: knex}, options));
        }
        function stubGroups(allowedIds) {
            sinon.stub(models.SocialGroup, 'findOne').callsFake(async ({id}) => ({id, get: () => id}));
            return sinon.stub(models.SocialGroup, 'canAccessGroup').callsFake(async (group, userId, mode) => {
                mode.should.eql('write');
                return allowedIds.includes(group.id);
            });
        }

        it('lets a user set a group they can write to', async function () {
            const canAccess = stubGroups(['g1']);
            const tag = models.Tag.forge({name: 'Cruise', slug: 'event-cruise', group_id: 'g1'});
            await saveAs(tag, fakeKnex({social_groups: {id: 'g1'}}), asUser);
            canAccess.calledOnce.should.be.true();
        });

        it('refuses a group the user cannot write to', async function () {
            stubGroups([]);
            const tag = models.Tag.forge({name: 'Cruise', slug: 'event-cruise', group_id: 'g1'});
            const err = await saveAs(tag, fakeKnex({social_groups: {id: 'g1'}}), asUser).then(() => null, e => e);
            (err instanceof errors.NoPermissionError).should.be.true();
        });

        it('refuses a request without a user', async function () {
            stubGroups(['g1']);
            const tag = models.Tag.forge({name: 'Cruise', slug: 'event-cruise', group_id: 'g1'});
            const err = await saveAs(tag, fakeKnex({social_groups: {id: 'g1'}}), {context: {}}).then(() => null, e => e);
            (err instanceof errors.NoPermissionError).should.be.true();
        });

        it('refuses making public a group event of a group the user cannot write to', async function () {
            stubGroups(['g2']);
            const tag = existingTag({id: 't1', group_id: 'g1'}, null);
            const err = await saveAs(tag, fakeKnex({}), asUser).then(() => null, e => e);
            (err instanceof errors.NoPermissionError).should.be.true();
        });

        it('does not ask about the group when only other fields change', async function () {
            const canAccess = stubGroups([]);
            const tag = existingTag({id: 't1', group_id: 'g1'}, 'g1');
            tag.set('description', 'new');
            await saveAs(tag, fakeKnex({}), asUser);
            canAccess.called.should.be.false();
        });
    });

    describe('toJSON', function () {
        it('drops group_id from a tag that comes as a relation (public social components)', function () {
            const page = models.SocialComponent.forge({id: 'c1', title: 'p', tag: 't1'});
            page.relations.tag = models.Tag.forge({id: 't1', name: 'Cruise', slug: 'event-cruise', group_id: 'g1'});
            should(page.toJSON({context: {public: true}}).tag.group_id).be.undefined();
            should(page.toJSON({context: {api_key: {id: 'k', type: 'content'}}}).tag.group_id).be.undefined();
            page.toJSON({context: {user: 'u1'}}).tag.group_id.should.eql('g1');
        });

        const json = options => models.Tag.forge({id: 't1', name: 'Cruise', slug: 'event-cruise', group_id: 'g1'}).toJSON(options);

        it('shows group_id to a signed-in staff user, internal calls and the Admin API key', function () {
            json({context: {user: 'u1'}}).group_id.should.eql('g1');
            json({context: {internal: true}}).group_id.should.eql('g1');
            json({context: {api_key: {id: 'k', type: 'admin'}}}).group_id.should.eql('g1');
        });

        it('hides group_id from the Content API key, public calls and calls without a context', function () {
            should(json({context: {api_key: {id: 'k', type: 'content'}, public: true}}).group_id).be.undefined();
            should(json({context: {public: true}}).group_id).be.undefined();
            should(json().group_id).be.undefined();
        });
    });

    it('refuses a public group (its posts are public, so the event would be too)', async function () {
        const knex = fakeKnex({social_groups: {id: 'g1', type: 'public'}});
        const tag = models.Tag.forge({name: 'Cruise', slug: 'event-cruise', group_id: 'g1'});
        const err = await save(tag, knex).then(() => null, e => e);
        should.exist(err);
        (err instanceof errors.ValidationError).should.be.true();
        err.property.should.eql('group_id');
        err.message.should.match(/public group/);
    });

    it('does not treat null and empty as a change', async function () {
        const knex = fakeKnex({posts_tags: {id: 'pt1'}});
        const tag = existingTag({id: 't1', group_id: null}, '');
        await save(tag, knex);
        knex.calls.should.eql([]);
    });
});
