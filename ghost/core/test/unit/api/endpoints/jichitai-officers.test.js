const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const ghostBookshelf = require('../../../../core/server/models/base');
const membersService = require('../../../../core/server/services/members');
const logging = require('@tryghost/logging');
const officers = require('../../../../core/server/api/endpoints/jichitai-officers');
const {requireDeskRole} = require('../../../../core/server/api/endpoints/utils/jichitai-desk-role');

// 自治会の役員の窓口。未ログインは役職・名前だけ、会員は同意（tel_consent）の行だけ電話つき。
// 電話は my_config に置かない（Content API の公開の settings に出るため。2026-12-01 決定）。

function fakeRes() {
    const res = {statusCode: 200, body: null, sent: false};
    res.status = (code) => {
        res.statusCode = code;
        return res;
    };
    res.json = (body) => {
        res.body = body;
        return res;
    };
    res.send = () => {
        res.sent = true;
        return res;
    };
    return res;
}

const row = (overrides = {}) => ({
    id: 'a'.repeat(24),
    role: '会長',
    name: '山田',
    tel: '090-0000-0000',
    tel_consent: true,
    note: '総務も兼ねる',
    term: '2026年度',
    sort_order: 0,
    ...overrides
});

// bookshelf のモデルは値をプロパティとして持たない（id 以外）。応答に使うときは toJSON() を通す。
const fakeModel = data => ({id: data.id, toJSON: () => data});

describe('Unit: jichitai-officers', function () {
    before(function () {
        models.init();
    });

    let originalSsr;

    beforeEach(function () {
        originalSsr = membersService.ssr;
        membersService.ssr = {getMemberDataFromSession: sinon.stub().rejects(Object.assign(new Error('Cookie ghost-members-ssr not found'), {statusCode: 400}))};
        sinon.stub(models.JichitaiOfficer, 'listForReader').resolves([]);
        sinon.stub(models.JichitaiOfficer, 'listForDesk').resolves([]);
        sinon.stub(models.JichitaiOfficer, 'add').resolves(fakeModel(row()));
        sinon.stub(models.JichitaiOfficer, 'edit').resolves(fakeModel(row()));
        sinon.stub(models.JichitaiOfficer, 'findOne').resolves({id: row().id});
        sinon.stub(models.JichitaiOfficer, 'destroy').resolves();
        // 500 のテストが意図的に出すログを黙らせる（出力を汚さない）
        sinon.stub(logging, 'error');
    });

    afterEach(function () {
        membersService.ssr = originalSsr;
        sinon.restore();
    });

    describe('publicList（読者面）', function () {
        it('未ログインは withTel:false で引く（応答に電話を足さない）', async function () {
            models.JichitaiOfficer.listForReader.resolves([{id: row().id, role: '会長', name: '山田', tel: ''}]);
            const res = fakeRes();
            await officers.publicList({}, res);
            should.equal(res.statusCode, 200);
            should.equal(models.JichitaiOfficer.listForReader.args[0][0].withTel, false);
            should.deepEqual(res.body, {officers: [{id: row().id, role: '会長', name: '山田', tel: ''}]});
        });

        it('会員セッションがあれば withTel:true（同意の行だけ電話が入るのは model の役目）', async function () {
            membersService.ssr.getMemberDataFromSession.resolves({id: 'b'.repeat(24)});
            const res = fakeRes();
            await officers.publicList({}, res);
            should.equal(res.statusCode, 200);
            should.equal(models.JichitaiOfficer.listForReader.args[0][0].withTel, true);
        });

        it('Cookie 無し（400）・セッションの失敗は未ログインとして扱う（面を落とさない）', async function () {
            membersService.ssr.getMemberDataFromSession.rejects(Object.assign(new Error('no session'), {statusCode: 403}));
            const res = fakeRes();
            await officers.publicList({}, res);
            should.equal(res.statusCode, 200);
            should.equal(models.JichitaiOfficer.listForReader.args[0][0].withTel, false);
        });

        it('model が落ちたら 500（中身を出さない）', async function () {
            models.JichitaiOfficer.listForReader.rejects(new Error('table missing: jichitai_officers'));
            const res = fakeRes();
            await officers.publicList({}, res);
            should.equal(res.statusCode, 500);
            should.equal(JSON.stringify(res.body).includes('table missing'), false);
        });
    });

    describe('机の口（staff）', function () {
        it('一覧は電話・同意・メモも返す', async function () {
            models.JichitaiOfficer.listForDesk.resolves([row()]);
            const res = fakeRes();
            await officers.deskList({}, res);
            should.equal(res.statusCode, 200);
            should.deepEqual(res.body.officers[0], {
                id: row().id,
                role: '会長',
                name: '山田',
                tel: '090-0000-0000',
                tel_consent: true,
                note: '総務も兼ねる',
                term: '2026年度',
                sort_order: 0
            });
        });

        it('追加は名前が無いと 400（モデルを呼ばない）', async function () {
            const res = fakeRes();
            await officers.add({body: {role: '会長', name: '  '}}, res);
            should.equal(res.statusCode, 400);
            should.equal(res.body.errors[0].details.name.startsWith('名前'), true);
            should.equal(models.JichitaiOfficer.add.called, false);
        });

        it('同意は true / false だけ（文字列 true・1 は 400）', async function () {
            for (const value of ['true', 1, 'yes']) {
                const res = fakeRes();
                await officers.add({body: {name: '山田', tel: '090-0000-0000', tel_consent: value}}, res);
                should.equal(res.statusCode, 400);
                should.equal(Boolean(res.body.errors[0].details.tel_consent), true);
            }
            should.equal(models.JichitaiOfficer.add.called, false);
        });

        it('電話が空なら同意は立てない（空の番号を「同意あり」にしない）', async function () {
            const res = fakeRes();
            await officers.add({body: {name: '山田', tel: '', tel_consent: true}}, res);
            should.equal(res.statusCode, 201);
            should.equal(models.JichitaiOfficer.add.args[0][0].tel_consent, false);
        });

        it('並び順は 0〜100000 の整数だけ', async function () {
            const res = fakeRes();
            await officers.add({body: {name: '山田', sort_order: 1.5}}, res);
            should.equal(res.statusCode, 400);
            should.equal(Boolean(res.body.errors[0].details.sort_order), true);
        });

        it('任期は 191 文字まで', async function () {
            const res = fakeRes();
            await officers.add({body: {name: '山田', term: 'あ'.repeat(192)}}, res);
            should.equal(res.statusCode, 400);
            should.equal(Boolean(res.body.errors[0].details.term), true);
        });

        it('追加の応答は、保存した値（toJSON）を返す', async function () {
            models.JichitaiOfficer.add.resolves(fakeModel(row({role: '会計', name: '佐藤', term: '2027年度', sort_order: 2})));
            const res = fakeRes();
            await officers.add({body: {name: '佐藤', role: '会計', term: '2027年度', sort_order: 2}}, res);
            should.equal(res.statusCode, 201);
            should.equal(models.JichitaiOfficer.add.args[0][0].term, '2027年度');
            should.deepEqual(res.body.officer, {
                id: row().id,
                role: '会計',
                name: '佐藤',
                tel: '090-0000-0000',
                tel_consent: true,
                note: '総務も兼ねる',
                term: '2027年度',
                sort_order: 2
            });
        });

        it('変更: id の形が違う・行が無い（model の 404）ときは 404', async function () {
            let res = fakeRes();
            await officers.edit({params: {id: 'not-an-id'}, body: {name: '山田'}}, res);
            should.equal(res.statusCode, 404);

            // model の edit が行を見つけられないとき（Ghost の NotFoundError）
            models.JichitaiOfficer.edit.rejects(Object.assign(new Error('NotFoundError'), {statusCode: 404, errorType: 'NotFoundError'}));
            res = fakeRes();
            await officers.edit({params: {id: row().id}, body: {name: '山田'}}, res);
            should.equal(res.statusCode, 404);
            should.equal(res.body.errors[0].message, 'Officer not found.');
        });

        it('変更: 入力が正しければ編集して返す', async function () {
            const res = fakeRes();
            await officers.edit({params: {id: row().id}, body: {name: '山田', role: '会長'}}, res);
            should.equal(res.statusCode, 200);
            should.equal(models.JichitaiOfficer.edit.args[0][1].id, row().id);
            should.equal(res.body.officer.name, '山田');
        });

        it('削除: 行が無いときは 404、あれば消して 204', async function () {
            let res = fakeRes();
            await officers.destroy({params: {id: row().id}}, res);
            should.equal(res.statusCode, 204);
            should.equal(res.sent, true);
            should.equal(models.JichitaiOfficer.destroy.args[0][0].id, row().id);

            models.JichitaiOfficer.findOne.resolves(null);
            res = fakeRes();
            await officers.destroy({params: {id: row().id}}, res);
            should.equal(res.statusCode, 404);
        });
    });

    describe('requireDeskRole（staff の役割）', function () {
        const nextSpy = () => {
            const next = sinon.stub();
            return next;
        };
        const userWithRoles = (...names) => ({
            related: () => names.map(name => ({get: () => name}))
        });

        beforeEach(function () {
            sinon.stub(models.User, 'findOne');
        });

        it('Editor・Administrator などの役割は通す', async function () {
            for (const name of ['Owner', 'Administrator', 'Super Editor', 'Editor']) {
                models.User.findOne.resolves(userWithRoles(name));
                const next = nextSpy();
                await requireDeskRole({user: {id: 'u'.repeat(24)}}, {}, next);
                should.equal(next.calledOnce, true);
                should.equal(next.firstCall.args.length, 0);
            }
        });

        it('Contributor・Author・ログイン無しは 403（通さない）', async function () {
            for (const name of ['Contributor', 'Author']) {
                models.User.findOne.resolves(userWithRoles(name));
                const next = nextSpy();
                await requireDeskRole({user: {id: 'u'.repeat(24)}}, {}, next);
                should.equal(next.firstCall.args[0].statusCode, 403);
            }
            const next = nextSpy();
            await requireDeskRole({}, {}, next);
            should.equal(next.firstCall.args[0].statusCode, 403);
        });

        it('確かめられないときは 500 で通さない', async function () {
            models.User.findOne.rejects(new Error('db down'));
            const next = nextSpy();
            await requireDeskRole({user: {id: 'u'.repeat(24)}}, {}, next);
            should.equal(next.firstCall.args[0].message, 'db down');
        });
    });

    describe('model: listForReader', function () {
        let originalKnex;

        // 外側の beforeEach が listForReader をスタブしている。ここは本物を呼ぶので先に戻す。
        beforeEach(function () {
            sinon.restore();
        });
        const rows = [
            row(),
            row({id: 'c'.repeat(24), role: '会計', name: '佐藤', tel: '090-1111-1111', tel_consent: false}),
            row({id: 'd'.repeat(24), role: '広報', name: '  '})
        ];

        const stubKnex = () => {
            const chain = {
                select: () => chain,
                orderBy: () => chain,
                then: (resolve, reject) => Promise.resolve(rows).then(resolve, reject)
            };
            originalKnex = ghostBookshelf.knex;
            ghostBookshelf.knex = () => chain;
        };

        afterEach(function () {
            ghostBookshelf.knex = originalKnex;
        });

        it('未ログイン（withTel:false）は電話を返さない（同意の行も）', async function () {
            stubKnex();
            const list = await models.JichitaiOfficer.listForReader({withTel: false});
            should.equal(list.length, 2);
            should.deepEqual(list.map(officer => officer.tel), ['', '']);
            should.deepEqual(list.map(officer => officer.name), ['山田', '佐藤']);
        });

        it('会員（withTel:true）は同意（tel_consent）の行だけ電話を返す', async function () {
            stubKnex();
            const list = await models.JichitaiOfficer.listForReader({withTel: true});
            should.deepEqual(list.map(officer => officer.tel), ['090-0000-0000', '']);
        });

        it('メモ（note）は返さない', async function () {
            stubKnex();
            const list = await models.JichitaiOfficer.listForReader({withTel: true});
            should.equal(list.some(officer => 'note' in officer), false);
        });
    });
});
