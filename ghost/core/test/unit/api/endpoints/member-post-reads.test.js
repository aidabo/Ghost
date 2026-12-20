const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const membersService = require('../../../../core/server/services/members');
const memberReads = require('../../../../core/server/api/endpoints/member-post-reads');

// 会員の「Post を読んだ」の口。会員セッション必須・公開の Post だけ・何度送っても 1 行。

function fakePost({type = 'post', status = 'published', visibility = 'public', publicPost = true} = {}) {
    return {id: 'a'.repeat(24), get: (key) => ({type, status, visibility, public_post: publicPost}[key])};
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

describe('Unit: member-post-reads', function () {
    before(function () {
        models.init();
    });

    let memberStub;
    let postStub;
    let markStub;
    let originalSsr;

    beforeEach(function () {
        originalSsr = membersService.ssr;
        memberStub = sinon.stub().resolves({id: 'b'.repeat(24)});
        membersService.ssr = {getMemberDataFromSession: memberStub};
        postStub = sinon.stub(models.Post, 'findOne').resolves(fakePost());
        markStub = sinon.stub(models.MemberPostRead, 'markRead').resolves({id: 'c'.repeat(24)});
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

    it('会員が公開の Post に既読を付ける（何度でも 1 行）', async function () {
        const res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 200);
        should.deepEqual(res.body, {read: true});
        should.equal(markStub.args[0][0], 'a'.repeat(24));
        should.equal(markStub.args[0][1], 'b'.repeat(24));
    });

    it('会員セッションが無い・null のときは 403', async function () {
        memberStub.rejects(Object.assign(new Error('no session'), {statusCode: 403}));
        let res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 403);

        memberStub.resolves(null);
        res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 403);
        should.equal(markStub.called, false);
    });

    it('Ghost の Cookie 無し（400 ghost-members-ssr）は 403 にそろえる', async function () {
        memberStub.rejects(Object.assign(new Error('Cookie ghost-members-ssr not found'), {statusCode: 400}));
        const res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 403);
        should.equal(markStub.called, false);
    });

    it('400 でも Cookie 名を含まない例外は 400 のまま（条件を広げない）', async function () {
        memberStub.rejects(Object.assign(new Error('Invalid request'), {statusCode: 400}));
        const res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 400);
        should.equal(markStub.called, false);
    });

    it('公開でない・id の形が違う・Post が無いときは 404（既読を付けない）', async function () {
        postStub.resolves(fakePost({visibility: 'members'}));
        let res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 404);

        postStub.resolves(fakePost({type: 'page'}));
        res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 404);

        // 非公開グループの中の記事（public_post=false）も対象外
        postStub.resolves(fakePost({publicPost: false}));
        res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 404);

        res = await run({post_id: 'not-an-id'});
        should.equal(res.statusCode, 404);

        postStub.resolves(null);
        res = await run({post_id: 'a'.repeat(24)});
        should.equal(res.statusCode, 404);

        should.equal(markStub.called, false);
    });

    it('既読の保存が失敗したら 500（中身は出さない）', async function () {
        markStub.rejects(new Error('insert into members_post_reads ... SQLITE_ERROR'));
        const res = await run({post_id: fakePost().id});
        should.equal(res.statusCode, 500);
        should.equal(res.body.errors[0].message, 'Failed to record post read.');
        should.equal(JSON.stringify(res.body).includes('members_post_reads'), false);
    });
});
