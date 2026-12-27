const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');

const endpointPath = require.resolve('../../../../core/server/api/endpoints/social-gallery-group-public');

// 公開グループの読者向けギャラリー（GET /social/groups/:id/gallery）。
// 共有前の写真（下書き・未添付）は返さず、公開済みの公開 Post に添付された画像と、
// 行事の写真グループ（#写真グループ:<id>）として公開済み Post に付いているグループの画像だけを返す。

const id = (prefix, n) => `${prefix}${String(n).padStart(24 - prefix.length, '0')}`;
const NOW = '2026-12-07 00:00:00';
const assetUrl = n => `https://cdn.example.com/${n}.jpg`;

describe('Unit: social-gallery-group-public', function () {
    let database;
    let api;

    const load = () => {
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && parent.filename === endpointPath && request === '../../data/db') {
                return {knex: database};
            }
            return originalLoad.call(this, request, parent, isMain);
        });
        try {
            delete require.cache[endpointPath];
            return require(endpointPath);
        } finally {
            stub.restore();
            delete require.cache[endpointPath];
        }
    };

    const gallery = (groupId, options = {}) => api.groupGallery.query({
        data: {id: groupId},
        options
    });

    const addGroup = async (n, {type = 'public', status = 'active'} = {}) => {
        const groupId = id('b', n);
        await database('social_groups').insert({
            id: groupId,
            creator_id: id('c', 1),
            group_name: `group ${n}`,
            type,
            status,
            created_at: NOW,
            updated_at: NOW,
            created_by: id('c', 1)
        });
        return groupId;
    };

    const addAsset = async (n, groupId, {assetType = 'image', ownerScope = 'group', createdAt = NOW} = {}) => {
        const assetId = id('a', n);
        await database('social_media_assets').insert({
            id: assetId,
            storage_key: `gallery/groups/${groupId}/${n}.jpg`,
            storage_key_hash: String(n).padStart(64, '0'),
            storage_url: assetUrl(n),
            thumbnail_url: `https://cdn.example.com/${n}-thumb.jpg`,
            original_filename: `${n}.jpg`,
            display_name: null,
            asset_type: assetType,
            owner_scope: ownerScope,
            user_id: id('c', 1),
            group_id: groupId,
            created_at: createdAt,
            updated_at: createdAt
        });
        return assetId;
    };

    const addPost = async (n, {groupId = null, status = 'published', visibility = 'public', publicPost = true, type = 'post'} = {}) => {
        const postId = id('d', n);
        await database('posts').insert({
            id: postId,
            uuid: `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`,
            title: `post ${n}`,
            slug: `post-${n}`,
            type,
            status,
            visibility,
            public_post: publicPost,
            group_id: groupId,
            email_recipient_filter: 'all',
            created_at: NOW,
            created_by: id('c', 1),
            updated_at: NOW,
            published_at: status === 'published' ? NOW : null
        });
        return postId;
    };

    const addPostMedia = async (n, postId, assetN, {mediaId = id('a', assetN)} = {}) => {
        const sourceUrl = assetUrl(assetN);
        await database('post_media').insert({
            id: id('9', n),
            post_id: postId,
            media_id: mediaId,
            media_type: 'image',
            source_url: sourceUrl,
            source_url_hash: `hash-${n}`,
            role: 'content',
            sort_order: 0,
            created_at: NOW,
            updated_at: NOW
        });
    };

    const addTag = async (n, name) => {
        const tagId = id('e', n);
        await database('tags').insert({
            id: tagId,
            name,
            slug: `tag-${n}`,
            visibility: 'internal',
            created_at: NOW,
            created_by: id('c', 1)
        });
        return tagId;
    };

    const addPostTag = async (n, postId, tagId) => {
        await database('posts_tags').insert({
            id: id('f', n),
            post_id: postId,
            tag_id: tagId,
            sort_order: 0
        });
    };

    before(async function () {
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const table of ['social_groups', 'social_media_assets', 'tags', 'posts', 'posts_tags', 'post_media']) {
            await commands.createTable(table, database, schema[table]);
        }
        api = load();
    });

    after(async function () {
        await database.destroy();
    });

    beforeEach(async function () {
        for (const table of ['post_media', 'posts_tags', 'posts', 'social_media_assets', 'tags', 'social_groups']) {
            await database(table).del();
        }
    });

    it('公開のグループの、公開済みの公開 Post に添付された画像だけを返す（新しい順）', async function () {
        const groupId = await addGroup(1);
        const olderId = await addAsset(1, groupId, {createdAt: '2026-11-01 00:00:00'});
        const newerId = await addAsset(2, groupId, {createdAt: '2026-11-20 00:00:00'});
        const postId = await addPost(1, {groupId});
        await addPostMedia(1, postId, 1);
        await addPostMedia(2, postId, 2);

        const result = await gallery(groupId);
        assert.deepEqual(result.data.map(row => row.id), [newerId, olderId]);
        assert.equal(result.meta.pagination.limit, 12);
        assert.equal(result.meta.pagination.total, 2);
        assert.deepEqual(Object.keys(result.data[0]).sort(), ['created_at', 'id', 'name', 'thumbnail_url', 'url']);
    });

    it('共有前の写真（未添付・下書き・会員限定・非公開扱い・page・別グループ）は返さない', async function () {
        const groupId = await addGroup(1);
        const otherGroupId = await addGroup(2);
        const sharedId = await addAsset(1, groupId);
        const unsharedId = await addAsset(2, groupId); // 未添付
        const draftId = await addAsset(3, groupId);
        const membersId = await addAsset(4, groupId);
        const notPublicPostId = await addAsset(5, groupId);
        const pageId = await addAsset(6, groupId);
        const otherGroupAssetId = await addAsset(7, otherGroupId);

        const sharedPostId = await addPost(1, {groupId});
        await addPostMedia(1, sharedPostId, 1);
        const draftPostId = await addPost(2, {groupId, status: 'draft'});
        await addPostMedia(2, draftPostId, 3);
        const membersPostId = await addPost(3, {groupId, visibility: 'members'});
        await addPostMedia(3, membersPostId, 4);
        const notPublicPostPostId = await addPost(4, {groupId, publicPost: false});
        await addPostMedia(4, notPublicPostPostId, 5);
        const pagePostId = await addPost(5, {groupId, type: 'page'});
        await addPostMedia(5, pagePostId, 6);
        const otherGroupPostId = await addPost(6, {groupId: otherGroupId});
        await addPostMedia(6, otherGroupPostId, 7);

        const result = await gallery(groupId);
        assert.deepEqual(result.data.map(row => row.id), [sharedId]);
        for (const hiddenId of [unsharedId, draftId, membersId, notPublicPostId, pageId, otherGroupAssetId]) {
            assert.ok(!result.data.some(row => row.id === hiddenId), hiddenId);
        }
        assert.equal(result.meta.pagination.total, 1);
    });

    it('post_media の media_id が無くても、storage_url が一致すれば共有済みとして返す', async function () {
        const groupId = await addGroup(1);
        const assetId = await addAsset(1, groupId);
        const postId = await addPost(1, {groupId});
        await addPostMedia(1, postId, 1, {mediaId: null});

        const result = await gallery(groupId);
        assert.deepEqual(result.data.map(row => row.id), [assetId]);
    });

    it('行事の写真グループ（#写真グループ:<id>）は、公開済み Post に付いていれば Post に添付していない画像も返す', async function () {
        const groupId = await addGroup(1);
        const draftOnlyGroupId = await addGroup(2);
        const photoId = await addAsset(1, groupId);
        const otherPhotoId = await addAsset(2, groupId);
        await addAsset(3, draftOnlyGroupId);

        const tagId = await addTag(1, `#写真グループ:${groupId}`);
        const draftPostId = await addPost(1, {status: 'draft'});
        await addPostTag(1, draftPostId, tagId);
        assert.deepEqual((await gallery(groupId)).data, []);

        const publishedPostId = await addPost(2);
        await addPostTag(2, publishedPostId, tagId);
        const result = await gallery(groupId);
        assert.deepEqual(result.data.map(row => row.id), [otherPhotoId, photoId]);

        const draftTagId = await addTag(2, `#写真グループ：${draftOnlyGroupId}`);
        const draftOnlyPostId = await addPost(3, {status: 'draft'});
        await addPostTag(3, draftOnlyPostId, draftTagId);
        assert.deepEqual((await gallery(draftOnlyGroupId)).data, []);
    });

    it('全角コロンの #写真グループ：<id> タグでも、公開済み Post に付いていれば返す', async function () {
        const groupId = await addGroup(1);
        const photoId = await addAsset(1, groupId);
        const tagId = await addTag(1, `#写真グループ：${groupId}`);
        const postId = await addPost(1);
        await addPostTag(1, postId, tagId);

        const result = await gallery(groupId);
        assert.deepEqual(result.data.map(row => row.id), [photoId]);
    });

    it('公開でない・active でないグループは 404（NotFoundError）', async function () {
        const privateGroupId = await addGroup(1, {type: 'private'});
        const archivedGroupId = await addGroup(2, {status: 'archived'});

        for (const groupId of [privateGroupId, archivedGroupId]) {
            await assert.rejects(gallery(groupId), error => error.errorType === 'NotFoundError' && error.statusCode === 404);
        }
    });

    it('画像だけを返し、user の行は混ぜない・ページ送りが合う', async function () {
        const groupId = await addGroup(1);
        const imageIds = [
            await addAsset(1, groupId, {createdAt: '2026-11-02 00:00:00'}),
            await addAsset(2, groupId, {createdAt: '2026-11-03 00:00:00'}),
            await addAsset(3, groupId)
        ];
        const videoN = 4;
        const fileN = 5;
        const userN = 6;
        await addAsset(videoN, groupId, {assetType: 'video'});
        await addAsset(fileN, groupId, {assetType: 'file'});
        await addAsset(userN, groupId, {ownerScope: 'user'});
        const postId = await addPost(1, {groupId});
        for (const n of [1, 2, 3, videoN, fileN, userN]) {
            await addPostMedia(n, postId, n);
        }

        const first = await gallery(groupId, {limit: '2', page: '1'});
        assert.equal(first.data.length, 2);
        assert.equal(first.meta.pagination.total, 3);
        assert.equal(first.meta.pagination.pages, 2);
        assert.equal(first.meta.pagination.next, 2);
        for (const row of first.data) {
            assert.ok(imageIds.includes(row.id));
        }

        const second = await gallery(groupId, {limit: '2', page: '2'});
        assert.equal(second.data.length, 1);
        assert.equal(second.meta.pagination.prev, 1);
        assert.equal(second.meta.pagination.next, null);
    });

    it('limit は 60 で頭打ちにする', async function () {
        const groupId = await addGroup(1);
        const result = await gallery(groupId, {limit: '999'});
        assert.equal(result.meta.pagination.limit, 60);
    });
});
