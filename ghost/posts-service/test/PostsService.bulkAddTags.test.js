const assert = require('assert/strict');
const PostsService = require('../lib/PostsService');

// 一括でタグを付ける（bulk addTag）は posts_tags に直に入れるので、グループのイベントのタグの確かめ
// （models.Tag.assertTagsOnPosts。jibunsee-react docs/planning/event-group-plan.md G15）をここで呼ぶ
describe('PostsService bulk addTag', function () {
    function setup({postIds, assert: assertImpl}) {
        const inserted = [];
        const transacting = (table) => ({
            insert: async (rows) => {
                inserted.push([table, rows]);
            }
        });
        const calls = [];
        const models = {
            Post: {
                transaction: async fn => fn(transacting),
                getFilteredCollectionQuery: () => ({select: async () => postIds.map(id => ({id}))}),
                addActions: async () => {}
            },
            Tag: {
                add: async () => ({id: 'new-tag'}),
                assertTagsOnPosts: assertImpl
                    ? async (...args) => {
                        calls.push(args);
                        return assertImpl(...args);
                    }
                    : undefined
            }
        };
        const service = new PostsService({models});
        const run = () => service.bulkEdit({action: 'addTag', meta: {tags: [{id: 't1'}, {name: 'new'}]}}, {filter: 'id:[p1]', context: {}});
        return {run, inserted, calls, transacting};
    }

    it('asks the tag model about the tags and the target posts, in the same transaction', async function () {
        const {run, calls, inserted, transacting} = setup({postIds: ['p1', 'p2'], assert: async () => {}});
        await run();
        assert.deepEqual(calls[0][0], ['t1', 'new-tag']);
        assert.deepEqual(calls[0][1], ['p1', 'p2']);
        assert.equal(calls[0][2].transacting, transacting);
        assert.equal(inserted[0][1].length, 4);
    });

    it('inserts nothing when the tag model refuses', async function () {
        const {run, inserted} = setup({postIds: ['p1'], assert: async () => {
            throw new Error('outside the group');
        }});
        await assert.rejects(run(), /outside the group/);
        assert.equal(inserted.length, 0);
    });

    it('does nothing (no empty insert) when no post matches', async function () {
        const {run, inserted} = setup({postIds: [], assert: async () => {}});
        const result = await run();
        assert.equal(inserted.length, 0);
        assert.equal(result.successful, 0);
    });

    it('still works with a Tag model without the check', async function () {
        const {run, inserted} = setup({postIds: ['p1']});
        await run();
        assert.equal(inserted.length, 1);
    });
});
