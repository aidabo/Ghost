const crypto = require('crypto');
const should = require('should');
const supertest = require('supertest');
const ObjectId = require('bson-objectid').default;
const config = require('../../../core/shared/config');
const testUtils = require('../../utils');
const localUtils = require('./utils');

// 行事の写真の公開の口（GET /social/groups/:id/gallery）。
//
// 自治会の読者面は、ログインなしでこの口から写真を読む。守る決まり:
// - グループが `type='public'` かつ `status='active'` のときだけ返す（他は 404）
// - 返すのは URL・サムネイル・名前・created_at だけ（storage_key・上げた人は返さない）
// - 既定 12 件・上限 60 件、新しい順。id の形が違うときも 404
// - 共有前の写真（下書き・未添付）は返さない。返すのは、公開済みの公開 Post に添付された画像か、
//   行事の写真グループ（#写真グループ:<id>）として公開済みの公開 Post に付いているグループの画像だけ
describe('Social Gallery group (public) Content API', function () {
    let request;
    let ownerId;

    before(async function () {
        await localUtils.startGhost();
        request = supertest.agent(config.get('url'));
        await testUtils.initFixtures('users', 'user:inactive', 'tags:extra', 'api_keys');
        ownerId = testUtils.DataGenerator.Content.users[0].id;
    });

    const validKey = localUtils.getValidKey();

    const createGroup = async ({name, type = 'public', status = 'active'}) => {
        const id = ObjectId().toHexString();
        const now = new Date();
        await testUtils.knex('social_groups').insert({
            id,
            creator_id: ownerId,
            group_name: name,
            type,
            status,
            max_members: 100,
            created_at: now,
            updated_at: now,
            created_by: ownerId,
            updated_by: ownerId
        });
        return id;
    };

    const createAsset = async ({groupId, name = 'photo.jpg', createdAt = new Date(), assetType = 'image', ownerScope = 'group'}) => {
        const id = ObjectId().toHexString();
        await testUtils.knex('social_media_assets').insert({
            id,
            storage_key: `gallery/groups/${groupId}/${id}.jpg`,
            storage_key_hash: id.padEnd(64, '0').slice(0, 64),
            storage_url: `https://cdn.example.com/${id}.jpg`,
            thumbnail_url: `https://cdn.example.com/${id}-thumb.jpg`,
            original_filename: name,
            display_name: null,
            asset_type: assetType,
            owner_scope: ownerScope,
            user_id: ownerId,
            group_id: groupId,
            created_at: createdAt,
            updated_at: createdAt
        });
        return id;
    };

    const assetUrl = id => `https://cdn.example.com/${id}.jpg`;

    const createPost = async ({groupId = null, status = 'published', visibility = 'public', publicPost = true, type = 'post'} = {}) => {
        const id = ObjectId().toHexString();
        const now = new Date();
        await testUtils.knex('posts').insert({
            id,
            uuid: crypto.randomUUID(),
            title: `post ${id}`,
            slug: `post-${id}`,
            type,
            status,
            visibility,
            public_post: publicPost,
            email_recipient_filter: 'all',
            group_id: groupId,
            created_at: now,
            created_by: ownerId,
            updated_at: now,
            published_at: status === 'published' ? now : null
        });
        return id;
    };

    const attachMedia = async (postId, assetId, {mediaId = assetId} = {}) => {
        const sourceUrl = assetUrl(assetId);
        await testUtils.knex('post_media').insert({
            id: ObjectId().toHexString(),
            post_id: postId,
            media_id: mediaId,
            media_type: 'image',
            source_url: sourceUrl,
            source_url_hash: crypto.createHash('sha256').update(sourceUrl).digest('hex'),
            role: 'content',
            sort_order: 0,
            created_at: new Date(),
            updated_at: new Date()
        });
    };

    const shareAssets = async (assetIds, postOptions) => {
        const postId = await createPost(postOptions);
        for (const assetId of assetIds) {
            await attachMedia(postId, assetId);
        }
        return postId;
    };

    const createPhotoGroupTag = async (groupId, {colon = ':'} = {}) => {
        const id = ObjectId().toHexString();
        const now = new Date();
        await testUtils.knex('tags').insert({
            id,
            name: `#写真グループ${colon}${groupId}`,
            slug: `photo-group-${id}`,
            visibility: 'internal',
            created_at: now,
            created_by: ownerId
        });
        return id;
    };

    const attachTag = async (postId, tagId) => {
        await testUtils.knex('posts_tags').insert({
            id: ObjectId().toHexString(),
            post_id: postId,
            tag_id: tagId,
            sort_order: 0
        });
    };

    const fetchGallery = async (groupId, query = '') => request
        .get(localUtils.API.getApiQuery(`social/groups/${groupId}/gallery/?key=${validKey}${query}`))
        .set('Origin', testUtils.API.getURL())
        .expect('Content-Type', /json/)
        .expect(200);

    it('公開のグループの写真だけを、許可した列で返す（新しい順）', async function () {
        const name = `gallery-${ObjectId().toHexString()}`;
        const publicGroupId = await createGroup({name});
        const privateGroupId = await createGroup({name: `${name}-private`, type: 'private'});
        const olderId = await createAsset({groupId: publicGroupId, createdAt: new Date('2026-11-01T00:00:00Z')});
        const newerId = await createAsset({groupId: publicGroupId, name: 'newer.jpg', createdAt: new Date('2026-11-20T00:00:00Z')});
        await createAsset({groupId: privateGroupId, name: 'private.jpg'});
        await shareAssets([olderId, newerId], {groupId: publicGroupId});

        const res = await fetchGallery(publicGroupId);

        const data = res.body.socialgallerypublic;
        should.exist(data);
        data.should.have.length(2);
        data.map(row => row.id).should.eql([newerId, olderId]);
        // 許可した列だけ（storage_key や上げた人は返さない）
        data[0].should.have.properties('id', 'url', 'thumbnail_url', 'name', 'created_at');
        data[0].should.not.have.property('storage_key');
        data[0].should.not.have.property('thumbnail_storage_key');
        data[0].should.not.have.property('job_id');
        data[0].should.not.have.property('user_id');
        res.body.meta.pagination.limit.should.equal(12);
    });

    it('共有前の写真（下書き・未添付・会員限定・非公開扱い）は返さない', async function () {
        const groupId = await createGroup({name: `g-${ObjectId().toHexString()}`});
        const otherGroupId = await createGroup({name: `g-${ObjectId().toHexString()}`});
        const sharedId = await createAsset({groupId});
        const unsharedId = await createAsset({groupId, name: 'unshared.jpg'});
        const draftId = await createAsset({groupId, name: 'draft.jpg'});
        const membersId = await createAsset({groupId, name: 'members.jpg'});
        const notPublicPostId = await createAsset({groupId, name: 'not-public-post.jpg'});
        const pageId = await createAsset({groupId, name: 'page.jpg'});
        const otherGroupIdAsset = await createAsset({groupId: otherGroupId, name: 'other.jpg'});

        const publishedPostId = await createPost({groupId});
        await attachMedia(publishedPostId, sharedId);
        const draftPostId = await createPost({groupId, status: 'draft'});
        await attachMedia(draftPostId, draftId);
        const membersPostId = await createPost({groupId, visibility: 'members'});
        await attachMedia(membersPostId, membersId);
        const notPublicPostPostId = await createPost({groupId, publicPost: false});
        await attachMedia(notPublicPostPostId, notPublicPostId);
        const pagePostId = await createPost({groupId, type: 'page'});
        await attachMedia(pagePostId, pageId);
        // 別グループの投稿に添付された画像は、このグループの公開ギャラリーには出さない
        await shareAssets([otherGroupIdAsset], {groupId: otherGroupId});

        const res = await fetchGallery(groupId);
        const ids = res.body.socialgallerypublic.map(row => row.id);
        ids.should.eql([sharedId]);
        res.body.meta.pagination.total.should.equal(1);
        ids.should.not.containEql(unsharedId);
    });

    it('post_media の media_id が無くても、storage_url が一致すれば共有済みとして返す', async function () {
        const groupId = await createGroup({name: `g-${ObjectId().toHexString()}`});
        const assetId = await createAsset({groupId});
        const postId = await createPost({groupId});
        await attachMedia(postId, assetId, {mediaId: null});

        const res = await fetchGallery(groupId);
        res.body.socialgallerypublic.map(row => row.id).should.eql([assetId]);
    });

    it('行事の写真グループ（#写真グループ:<id>）は、公開済み Post に付いていれば Post に添付していない画像も返す', async function () {
        const groupId = await createGroup({name: `g-${ObjectId().toHexString()}`});
        const draftOnlyGroupId = await createGroup({name: `g-${ObjectId().toHexString()}`});
        const photoId = await createAsset({groupId, createdAt: new Date('2026-11-01T00:00:00Z')});
        const otherPhotoId = await createAsset({groupId, createdAt: new Date('2026-11-05T00:00:00Z')});
        await createAsset({groupId: draftOnlyGroupId, name: 'draft-only.jpg'});

        const tagId = await createPhotoGroupTag(groupId);
        // 下書きの Post に付いているだけでは共有されていない
        const draftPostId = await createPost({groupId: null, status: 'draft'});
        await attachTag(draftPostId, tagId);
        (await fetchGallery(groupId)).body.socialgallerypublic.should.have.length(0);

        const publishedPostId = await createPost({groupId: null});
        await attachTag(publishedPostId, tagId);
        const ids = (await fetchGallery(groupId)).body.socialgallerypublic.map(row => row.id);
        ids.should.eql([otherPhotoId, photoId]);

        // 下書きの Post に付いたタグだけのグループは返さない
        const draftTagId = await createPhotoGroupTag(draftOnlyGroupId, {colon: '：'});
        await attachTag(await createPost({groupId: null, status: 'draft'}), draftTagId);
        (await fetchGallery(draftOnlyGroupId)).body.socialgallerypublic.should.have.length(0);
    });

    it('タグの付いた公開 Post を下書き・会員限定・非公開扱いにすると、そのグループの写真は返らなくなる', async function () {
        const groupId = await createGroup({name: `g-${ObjectId().toHexString()}`});
        const photoId = await createAsset({groupId});
        const tagId = await createPhotoGroupTag(groupId);
        const postId = await createPost({groupId: null});
        await attachTag(postId, tagId);
        (await fetchGallery(groupId)).body.socialgallerypublic.map(row => row.id).should.eql([photoId]);

        await testUtils.knex('posts').where('id', postId).update({status: 'draft'});
        (await fetchGallery(groupId)).body.socialgallerypublic.should.have.length(0);

        await testUtils.knex('posts').where('id', postId).update({status: 'published', visibility: 'members'});
        (await fetchGallery(groupId)).body.socialgallerypublic.should.have.length(0);

        await testUtils.knex('posts').where('id', postId).update({visibility: 'public', public_post: false});
        (await fetchGallery(groupId)).body.socialgallerypublic.should.have.length(0);
    });

    it('全角コロンの #写真グループ：<id> タグでも、公開済み Post に付いていれば返す', async function () {
        const groupId = await createGroup({name: `g-${ObjectId().toHexString()}`});
        const photoId = await createAsset({groupId});
        const tagId = await createPhotoGroupTag(groupId, {colon: '：'});
        await attachTag(await createPost({groupId: null}), tagId);

        const res = await fetchGallery(groupId);
        res.body.socialgallerypublic.map(row => row.id).should.eql([photoId]);
    });

    it('公開でない・active でないグループは 404', async function () {
        const privateGroupId = await createGroup({name: `g-${ObjectId().toHexString()}`, type: 'private'});
        const archivedGroupId = await createGroup({name: `g-${ObjectId().toHexString()}`, status: 'archived'});
        const familyGroupId = await createGroup({name: `g-${ObjectId().toHexString()}`, type: 'family'});
        const secretGroupId = await createGroup({name: `g-${ObjectId().toHexString()}`, type: 'secret'});
        const companyGroupId = await createGroup({name: `g-${ObjectId().toHexString()}`, type: 'company'});

        for (const groupId of [privateGroupId, archivedGroupId, familyGroupId, secretGroupId, companyGroupId]) {
            await request.get(localUtils.API.getApiQuery(`social/groups/${groupId}/gallery/?key=${validKey}`))
                .set('Origin', testUtils.API.getURL())
                .expect(404);
        }
    });

    it('id の形が違う・存在しない id は 404', async function () {
        for (const groupId of ['not-an-id', ObjectId().toHexString()]) {
            await request.get(localUtils.API.getApiQuery(`social/groups/${groupId}/gallery/?key=${validKey}`))
                .set('Origin', testUtils.API.getURL())
                .expect(404);
        }
    });

    it('画像だけを返し、user の行は混ぜない・ページ送りが合う', async function () {
        const groupId = await createGroup({name: `g-${ObjectId().toHexString()}`});
        const imageIds = [];
        imageIds.push(await createAsset({groupId, createdAt: new Date('2026-11-02T00:00:00Z')}));
        const videoId = await createAsset({groupId, assetType: 'video', name: 'clip.mp4'});
        const fileId = await createAsset({groupId, assetType: 'file', name: 'flyer.pdf'});
        const userAssetId = await createAsset({groupId, ownerScope: 'user', name: 'mine.jpg'}); // 個人の gallery
        imageIds.push(await createAsset({groupId, createdAt: new Date('2026-11-03T00:00:00Z')}));
        imageIds.push(await createAsset({groupId}));
        await shareAssets([...imageIds, videoId, fileId, userAssetId], {groupId});

        const res = await fetchGallery(groupId, '&limit=2&page=1');
        res.body.socialgallerypublic.should.have.length(2);
        res.body.meta.pagination.total.should.equal(3); // 画像だけ（video/file/user は除く）
        res.body.meta.pagination.pages.should.equal(2);
        res.body.meta.pagination.next.should.equal(2);
        res.body.meta.pagination.prev.should.equal(null);
        for (const row of res.body.socialgallerypublic) {
            imageIds.should.containEql(row.id);
            row.id.should.not.equal(videoId);
            row.id.should.not.equal(fileId);
            row.id.should.not.equal(userAssetId);
        }

        const page2 = await fetchGallery(groupId, '&limit=2&page=2');
        page2.body.socialgallerypublic.should.have.length(1);
        page2.body.meta.pagination.prev.should.equal(1);
        page2.body.meta.pagination.next.should.equal(null);
    });

    it('created_at が同じ写真でも、ページをまたいで重ならない', async function () {
        const groupId = await createGroup({name: `g-${ObjectId().toHexString()}`});
        const sameTime = new Date('2026-11-10T00:00:00Z');
        const createdIds = [];
        for (let i = 0; i < 3; i += 1) {
            createdIds.push(await createAsset({groupId, name: `same-${i}.jpg`, createdAt: sameTime}));
        }
        await shareAssets(createdIds, {groupId});
        const first = await fetchGallery(groupId, '&limit=2&page=1');
        const second = await fetchGallery(groupId, '&limit=2&page=2');
        const ids = [...first.body.socialgallerypublic, ...second.body.socialgallerypublic].map(row => row.id);
        ids.should.have.length(3);
        new Set(ids).size.should.equal(3); // 3 枚がちょうど 1 回ずつ
        // 並びも固定: 同じ時刻なので、第 2 キーの id desc で決まる（消すと落ちる）
        ids.should.eql([...createdIds].sort().reverse());
    });

    it('limit は 60 で頭打ちにする', async function () {
        const groupId = await createGroup({name: `g-${ObjectId().toHexString()}`});
        const res = await fetchGallery(groupId, '&limit=999');
        res.body.meta.pagination.limit.should.equal(60);
    });
});
