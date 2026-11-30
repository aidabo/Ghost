const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const membersService = require('../../../../core/server/services/members');
const memberReads = require('../../../../core/server/api/endpoints/member-jichitai-reads');

// 会員の「回覧を読んだ」の口。会員セッション必須・#回覧 の公開 Post だけ・何度送っても 1 行。

function fakePost({status = 'published', visibility = 'public', tags = ['#回覧']} = {}) {
    return {
        id: 'a'.repeat(24),
        get(key) {
            return {status, visibility}[key];
        },
        related() {
            return {models: tags.map(name => ({get: () => name}))};
        }
    };
}

function fakeRes() {
    const res = {statusCode: 200, body: null};
    res.status = (code) => {
        res.statusCode = code;
        return res;
    };
    res.json = (body) => {
        res.body = body;
        return res;
    };
    return res;
}

describe('Unit: member-jichitai-reads', function () {
    before(function () {
        models.init();
    });

    let memberStub;
    let postStub;
    let markStub;
    let originalSsr;

    beforeEach(function () {
        // membersService.ssr はサービス初期化まで null なので、テスト用に差し替える
        originalSsr = membersService.ssr;
        memberStub = sinon.stub().resolves({id: 'b'.repeat(24)});
        membersService.ssr = {getMemberDataFromSession: memberStub};
        postStub = sinon.stub(models.Post, 'findOne').resolves(fakePost());
        markStub = sinon.stub(models.JichitaiCircularDelivery, 'markRead').resolves({id: 'c'.repeat(24)});
    });

    afterEach(function () {
        membersService.ssr = originalSsr;
        sinon.restore();
    });

    const run = async (params) => {
        const res = fakeRes();
        await memberReads.markRead({params}, res);
        return res;
    };

    it('会員が #回覧 の公開 Post に既読を付ける（何度でも 1 行）', async function () {
        const res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 200);
        should.deepEqual(res.body, {read: true});
        should.equal(markStub.args[0][0], 'a'.repeat(24));
        should.equal(markStub.args[0][1], 'b'.repeat(24));
    });

    it('会員セッションが無ければ 403', async function () {
        memberStub.rejects(Object.assign(new Error('no session'), {statusCode: 403}));
        const res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 403);
        should.equal(markStub.called, false);
    });

    it('#回覧 でない・公開でない・id の形が違うときは 404（既読を付けない）', async function () {
        postStub.resolves(fakePost({tags: ['#お知らせ']}));
        let res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 404);

        postStub.resolves(fakePost({visibility: 'members'}));
        res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 404);

        res = await run({post_id: 'not-an-id'});
        should.equal(res.statusCode, 404);

        should.equal(markStub.called, false);
    });

    it('会員セッションが null のときも 403', async function () {
        memberStub.resolves(null);
        const res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 403);
        should.equal(markStub.called, false);
    });

    it('既読の保存が失敗したら 500（中身は出さない）', async function () {
        markStub.rejects(new Error('insert into jichitai_circular_deliveries ... SQLITE_ERROR'));
        const res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 500);
        should.equal(res.body.errors[0].message, 'Failed to record circular read.');
        should.equal(JSON.stringify(res.body).includes('jichitai_circular_deliveries'), false);
    });

    it('Post が無いときは 404', async function () {
        postStub.resolves(null);
        const res = await run({post_id: 'a'.repeat(24)});
        should.equal(res.statusCode, 404);
        should.equal(markStub.called, false);
    });
});
