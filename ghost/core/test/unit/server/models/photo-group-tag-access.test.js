const assert = require('assert/strict');
const sinon = require('sinon');
const errors = require('@tryghost/errors');
const models = require('../../../../core/server/models');
const ghostBookshelf = require('../../../../core/server/models/base');
const {assertPhotoGroupTagsAccess, assertPhotoGroupTagsOnPostSave, photoGroupIdOfTagName} = require('../../../../core/server/models/tag');
const {hasPublicPostFields, PUBLISHING_POST_STATUSES} = require('../../../../core/server/lib/public-post');

// 行事の写真グループのタグ（#写真グループ:<id>、Ghost PR #228）。
// このタグを付けた Post が公開されていると、その公開グループの写真が匿名の読者面に返る。
// グループに書けない人（Author 等）がタグを付けられないよう、Post の保存とタグの新規作成・改名で
// そのグループへの write（canAccessGroup）を確かめる。

const GROUP_A = 'a'.repeat(24);
const GROUP_B = 'b'.repeat(24);

describe('Unit: photo group tag access', function () {
    before(function () {
        models.init();
    });

    afterEach(function () {
        sinon.restore();
    });

    function fakeKnex(rows = []) {
        const calls = {tables: [], where: null};
        const knex = (table) => {
            calls.tables.push(table);
            return {
                select() {
                    return {
                        where(fn) {
                            const cond = [];
                            fn({
                                orWhereIn(col, vals) {
                                    cond.push([col, vals]);
                                }
                            });
                            calls.where = cond;
                            return Promise.resolve(rows);
                        }
                    };
                }
            };
        };
        knex.calls = calls;
        return knex;
    }

    it('treats scheduled posts with the public fields as publishing for the tag check', function () {
        const state = status => ({type: 'post', status, visibility: 'public', public_post: true});
        assert.equal(hasPublicPostFields(state('scheduled'), PUBLISHING_POST_STATUSES), true);
        assert.equal(hasPublicPostFields(state('published'), PUBLISHING_POST_STATUSES), true);
        assert.equal(hasPublicPostFields(state('draft'), PUBLISHING_POST_STATUSES), false);
        assert.equal(hasPublicPostFields({...state('published'), visibility: 'members'}, PUBLISHING_POST_STATUSES), false);
        assert.equal(hasPublicPostFields({...state('published'), public_post: false}, PUBLISHING_POST_STATUSES), false);
    });

    it('parses photo group tag names (half/full-width colon, spaces, uppercase id)', function () {
        assert.equal(photoGroupIdOfTagName(`#写真グループ:${GROUP_A}`), GROUP_A);
        assert.equal(photoGroupIdOfTagName(`  #写真グループ：${GROUP_A.toUpperCase()}  `), GROUP_A);
        assert.equal(photoGroupIdOfTagName('#写真グループ:short'), null);
        assert.equal(photoGroupIdOfTagName(`写真グループ:${GROUP_A}`), null);
        assert.equal(photoGroupIdOfTagName(''), null);
    });

    it('allows a user who can write the group', async function () {
        const findOne = sinon.stub(models.SocialGroup, 'findOne').resolves({id: GROUP_A});
        const canAccess = sinon.stub(models.SocialGroup, 'canAccessGroup').resolves(true);
        await assertPhotoGroupTagsAccess(
            {names: [`#写真グループ:${GROUP_A}`]},
            {context: {user: 'u1'}, transacting: fakeKnex()}
        );
        assert.equal(findOne.firstCall.args[0].id, GROUP_A);
        assert.equal(canAccess.firstCall.args[1], 'u1');
        assert.equal(canAccess.firstCall.args[2], 'write');
    });

    it('refuses a user who cannot write the group (NoPermissionError)', async function () {
        sinon.stub(models.SocialGroup, 'findOne').resolves({id: GROUP_A});
        sinon.stub(models.SocialGroup, 'canAccessGroup').resolves(false);
        await assert.rejects(
            assertPhotoGroupTagsAccess(
                {names: [`#写真グループ:${GROUP_A}`]},
                {context: {user: 'u1'}, transacting: fakeKnex()}
            ),
            err => err instanceof errors.NoPermissionError && err.message.includes(GROUP_A)
        );
    });

    it('refuses when the referenced group does not exist', async function () {
        sinon.stub(models.SocialGroup, 'findOne').resolves(null);
        sinon.stub(models.SocialGroup, 'canAccessGroup').resolves(false);
        await assert.rejects(
            assertPhotoGroupTagsAccess(
                {names: [`#写真グループ:${GROUP_A}`]},
                {context: {user: 'u1'}, transacting: fakeKnex()}
            ),
            err => err instanceof errors.NoPermissionError
        );
    });

    it('looks up existing tags by id and slug and checks their names', async function () {
        const knex = fakeKnex([{name: `#写真グループ:${GROUP_A}`}]);
        const findOne = sinon.stub(models.SocialGroup, 'findOne').resolves({id: GROUP_A});
        const canAccess = sinon.stub(models.SocialGroup, 'canAccessGroup').resolves(true);
        await assertPhotoGroupTagsAccess(
            {ids: ['t1'], slugs: ['hash-photo']},
            {context: {user: 'u1'}, transacting: knex}
        );
        assert.deepEqual(knex.calls.where, [['tags.id', ['t1']], ['tags.slug', ['hash-photo']]]);
        assert.equal(findOne.firstCall.args[0].id, GROUP_A);
        assert.equal(canAccess.calledOnce, true);
    });

    it('checks every photo group referenced by the tags, and ignores other tags', async function () {
        const findOne = sinon.stub(models.SocialGroup, 'findOne').callsFake(async ({id}) => ({id}));
        const canAccess = sinon.stub(models.SocialGroup, 'canAccessGroup').resolves(true);
        await assertPhotoGroupTagsAccess(
            {names: [`#写真グループ:${GROUP_A}`, `#写真グループ：${GROUP_B}`, '#行事', 'news']},
            {context: {user: 'u1'}, transacting: fakeKnex()}
        );
        assert.deepEqual(findOne.getCalls().map(call => call.args[0].id), [GROUP_A, GROUP_B]);
        assert.equal(canAccess.callCount, 2);
    });

    it('does not check for internal, importing, migrating, or calls without a staff user', async function () {
        const findOne = sinon.stub(models.SocialGroup, 'findOne').rejects(new Error('must not be called'));
        const canAccess = sinon.stub(models.SocialGroup, 'canAccessGroup').rejects(new Error('must not be called'));
        const refs = {names: [`#写真グループ:${GROUP_A}`]};
        await assertPhotoGroupTagsAccess(refs, {context: {internal: true}});
        await assertPhotoGroupTagsAccess(refs, {context: {user: 'u1'}, importing: true});
        await assertPhotoGroupTagsAccess(refs, {context: {user: 'u1'}, migrating: true});
        await assertPhotoGroupTagsAccess(refs, {context: {}});
        await assertPhotoGroupTagsAccess(refs, {});
        assert.equal(findOne.called, false);
        assert.equal(canAccess.called, false);
    });

    it('ignores tags that are not photo group tags', async function () {
        const findOne = sinon.stub(models.SocialGroup, 'findOne').rejects(new Error('must not be called'));
        const canAccess = sinon.stub(models.SocialGroup, 'canAccessGroup').rejects(new Error('must not be called'));
        await assertPhotoGroupTagsAccess(
            {names: ['#行事', 'news', `#写真グループ:${GROUP_A}0`]},
            {context: {user: 'u1'}, transacting: fakeKnex()}
        );
        assert.equal(findOne.called, false);
        assert.equal(canAccess.called, false);
    });

    describe('assertPhotoGroupTagsOnPostSave', function () {
        function fakePostKnex({refRows = [], existingRows = []} = {}) {
            const calls = {refsQuery: 0, existingQuery: 0};
            const knex = (table) => {
                assert.equal(table, 'tags');
                return {
                    select() {
                        return {
                            where(fn) {
                                const cond = [];
                                fn({orWhereIn(col, vals) {
                                    cond.push([col, vals]);
                                }});
                                calls.refsQuery += 1;
                                return Promise.resolve(refRows);
                            }
                        };
                    },
                    join() {
                        return {
                            where() {
                                return {
                                    select() {
                                        calls.existingQuery += 1;
                                        return Promise.resolve(existingRows);
                                    }
                                };
                            }
                        };
                    }
                };
            };
            knex.calls = calls;
            return knex;
        }

        it('does not check already attached photo group tags on a normal edit (archived or non-member stays editable)', async function () {
            const findOne = sinon.stub(models.SocialGroup, 'findOne').resolves({id: GROUP_A});
            const canAccess = sinon.stub(models.SocialGroup, 'canAccessGroup').resolves(false);
            const knex = fakePostKnex({existingRows: [{name: `#写真グループ:${GROUP_A}`}]});
            await assertPhotoGroupTagsOnPostSave({
                postId: 'p1',
                refs: {names: [`#写真グループ:${GROUP_A}`, '#行事']},
                isNew: false,
                wasPubliclyReadable: true,
                isPubliclyReadable: true,
                options: {context: {user: 'u1'}, transacting: knex}
            });
            assert.equal(findOne.called, false);
            assert.equal(canAccess.called, false);
            assert.equal(knex.calls.existingQuery, 1);
        });

        it('checks only newly attached photo group tags', async function () {
            const findOne = sinon.stub(models.SocialGroup, 'findOne').callsFake(async ({id}) => ({id}));
            const canAccess = sinon.stub(models.SocialGroup, 'canAccessGroup').resolves(true);
            const knex = fakePostKnex({existingRows: [{name: `#写真グループ:${GROUP_A}`}]});
            await assertPhotoGroupTagsOnPostSave({
                postId: 'p1',
                refs: {names: [`#写真グループ:${GROUP_A}`, `#写真グループ:${GROUP_B}`]},
                isNew: false,
                wasPubliclyReadable: false,
                isPubliclyReadable: false,
                options: {context: {user: 'u1'}, transacting: knex}
            });
            assert.deepEqual(findOne.getCalls().map(call => call.args[0].id), [GROUP_B]);
            assert.equal(canAccess.callCount, 1);
        });

        it('checks all attached photo group tags when the post becomes publicly readable (no tags sent)', async function () {
            const findOne = sinon.stub(models.SocialGroup, 'findOne').resolves({id: GROUP_A});
            const canAccess = sinon.stub(models.SocialGroup, 'canAccessGroup').resolves(false);
            const knex = fakePostKnex({existingRows: [{name: `#写真グループ:${GROUP_A}`}]});
            await assert.rejects(
                assertPhotoGroupTagsOnPostSave({
                    postId: 'p1',
                    refs: null,
                    isNew: false,
                    wasPubliclyReadable: false,
                    isPubliclyReadable: true,
                    options: {context: {user: 'u1'}, transacting: knex}
                }),
                err => err instanceof errors.NoPermissionError
            );
            assert.equal(findOne.firstCall.args[0].id, GROUP_A);
            assert.equal(canAccess.firstCall.args[2], 'write');
        });

        it('checks all attached photo group tags when a draft with the tag is published (tags sent)', async function () {
            const findOne = sinon.stub(models.SocialGroup, 'findOne').callsFake(async ({id}) => ({id}));
            const canAccess = sinon.stub(models.SocialGroup, 'canAccessGroup').resolves(true);
            const knex = fakePostKnex({existingRows: [{name: `#写真グループ:${GROUP_A}`}]});
            await assertPhotoGroupTagsOnPostSave({
                postId: 'p1',
                refs: {names: [`#写真グループ:${GROUP_A}`]},
                isNew: false,
                wasPubliclyReadable: false,
                isPubliclyReadable: true,
                options: {context: {user: 'u1'}, transacting: knex}
            });
            assert.deepEqual(findOne.getCalls().map(call => call.args[0].id), [GROUP_A]);
            assert.equal(canAccess.callCount, 1);
        });

        it('does not check when a post goes from publicly readable to draft without tags', async function () {
            const findOne = sinon.stub(models.SocialGroup, 'findOne').rejects(new Error('must not be called'));
            const canAccess = sinon.stub(models.SocialGroup, 'canAccessGroup').rejects(new Error('must not be called'));
            const knex = fakePostKnex({existingRows: [{name: `#写真グループ:${GROUP_A}`}]});
            await assertPhotoGroupTagsOnPostSave({
                postId: 'p1',
                refs: null,
                isNew: false,
                wasPubliclyReadable: true,
                isPubliclyReadable: false,
                options: {context: {user: 'u1'}, transacting: knex}
            });
            assert.equal(findOne.called, false);
            assert.equal(canAccess.called, false);
            assert.equal(knex.calls.existingQuery, 0);
        });

        it('checks all photo group tags on a new published post', async function () {
            const findOne = sinon.stub(models.SocialGroup, 'findOne').callsFake(async ({id}) => ({id}));
            const canAccess = sinon.stub(models.SocialGroup, 'canAccessGroup').resolves(true);
            const knex = fakePostKnex();
            await assertPhotoGroupTagsOnPostSave({
                postId: null,
                refs: {names: [`#写真グループ:${GROUP_A}`]},
                isNew: true,
                wasPubliclyReadable: false,
                isPubliclyReadable: true,
                options: {context: {user: 'u1'}, transacting: knex}
            });
            assert.deepEqual(findOne.getCalls().map(call => call.args[0].id), [GROUP_A]);
            assert.equal(canAccess.callCount, 1);
        });
    });

    describe('Tag.onSaving', function () {
        beforeEach(function () {
            sinon.stub(ghostBookshelf.Model, 'generateSlug').callsFake(async (Model, base) => base);
        });

        it('refuses creating a photo group tag without write access', async function () {
            sinon.stub(models.SocialGroup, 'findOne').resolves({id: GROUP_A});
            sinon.stub(models.SocialGroup, 'canAccessGroup').resolves(false);
            const tag = models.Tag.forge({name: `#写真グループ:${GROUP_A}`, slug: 'hash-photo'});
            const err = await tag.onSaving(tag, tag.attributes, {context: {user: 'u1'}}).then(() => null, e => e);
            assert.ok(err instanceof errors.NoPermissionError);
        });

        it('allows creating a photo group tag with write access', async function () {
            sinon.stub(models.SocialGroup, 'findOne').resolves({id: GROUP_A});
            sinon.stub(models.SocialGroup, 'canAccessGroup').resolves(true);
            const tag = models.Tag.forge({name: `#写真グループ:${GROUP_A}`, slug: 'hash-photo'});
            await tag.onSaving(tag, tag.attributes, {context: {user: 'u1'}});
            assert.equal(tag.get('visibility'), 'internal');
        });

        it('refuses renaming an existing tag to a photo group tag without write access', async function () {
            sinon.stub(models.SocialGroup, 'findOne').resolves({id: GROUP_A});
            sinon.stub(models.SocialGroup, 'canAccessGroup').resolves(false);
            const tag = models.Tag.forge({id: 't1', name: '#行事', slug: 'hash-event'});
            tag._previousAttributes = {...tag.attributes};
            tag._reset();
            tag.set('name', `#写真グループ:${GROUP_A}`);
            const err = await tag.onSaving(tag, tag.attributes, {context: {user: 'u1'}}).then(() => null, e => e);
            assert.ok(err instanceof errors.NoPermissionError);
        });

        it('does not check when only another field changes', async function () {
            const findOne = sinon.stub(models.SocialGroup, 'findOne').rejects(new Error('must not be called'));
            const tag = models.Tag.forge({id: 't1', name: `#写真グループ:${GROUP_A}`, slug: 'hash-photo', description: 'old'});
            tag._previousAttributes = {...tag.attributes};
            tag._reset();
            tag.set('description', 'new');
            await tag.onSaving(tag, tag.attributes, {context: {user: 'u1'}});
            assert.equal(findOne.called, false);
        });
    });
});
