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

    it('公開のグループの写真だけを、許可した列で返す（新しい順）', async function () {
        const name = `gallery-${ObjectId().toHexString()}`;
        const publicGroupId = await createGroup({name});
        const privateGroupId = await createGroup({name: `${name}-private`, type: 'private'});
        const olderId = await createAsset({groupId: publicGroupId, createdAt: new Date('2026-11-01T00:00:00Z')});
        const newerId = await createAsset({groupId: publicGroupId, name: 'newer.jpg', createdAt: new Date('2026-11-20T00:00:00Z')});
        await createAsset({groupId: privateGroupId, name: 'private.jpg'});

        const res = await request.get(localUtils.API.getApiQuery(`social/groups/${publicGroupId}/gallery/?key=${validKey}`))
            .set('Origin', testUtils.API.getURL())
            .expect('Content-Type', /json/)
            .expect(200);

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

        const res = await request.get(localUtils.API.getApiQuery(`social/groups/${groupId}/gallery/?key=${validKey}&limit=2&page=1`))
            .set('Origin', testUtils.API.getURL())
            .expect(200);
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

        const page2 = await request.get(localUtils.API.getApiQuery(`social/groups/${groupId}/gallery/?key=${validKey}&limit=2&page=2`))
            .set('Origin', testUtils.API.getURL())
            .expect(200);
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
        const first = await request.get(localUtils.API.getApiQuery(`social/groups/${groupId}/gallery/?key=${validKey}&limit=2&page=1`))
            .set('Origin', testUtils.API.getURL())
            .expect(200);
        const second = await request.get(localUtils.API.getApiQuery(`social/groups/${groupId}/gallery/?key=${validKey}&limit=2&page=2`))
            .set('Origin', testUtils.API.getURL())
            .expect(200);
        const ids = [...first.body.socialgallerypublic, ...second.body.socialgallerypublic].map(row => row.id);
        ids.should.have.length(3);
        new Set(ids).size.should.equal(3); // 3 枚がちょうど 1 回ずつ
        // 並びも固定: 同じ時刻なので、第 2 キーの id desc で決まる（消すと落ちる）
        ids.should.eql([...createdIds].sort().reverse());
    });

    it('limit は 60 で頭打ちにする', async function () {
        const groupId = await createGroup({name: `g-${ObjectId().toHexString()}`});
        const res = await request.get(localUtils.API.getApiQuery(`social/groups/${groupId}/gallery/?key=${validKey}&limit=999`))
            .set('Origin', testUtils.API.getURL())
            .expect(200);
        res.body.meta.pagination.limit.should.equal(60);
    });
});
