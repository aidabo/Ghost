const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const logging = require('@tryghost/logging');
const shifts = require('../../../../core/server/api/endpoints/jichitai-event-shifts');

// 行事の当日表。机は全部、公開の口は is_public の行だけ（役割と担当の名前。2026-12-06 の決定）。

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

const POST_ID = 'c'.repeat(24);
const ID = 'a'.repeat(24);
const fakeModel = data => ({id: data.id, toJSON: () => data});

// 公開の判定（isPubliclyReadablePost）は model の get を使う
const fakePost = ({type = 'post', status = 'published', visibility = 'public', publicPost = true} = {}) => ({
    id: POST_ID,
    get: key => ({type, status, visibility, public_post: publicPost}[key])
});

describe('Unit: jichitai-event-shifts', function () {
    before(function () {
        models.init();
    });

    beforeEach(function () {
        sinon.stub(models.Post, 'findOne').resolves(fakePost());
        sinon.stub(models.JichitaiEventShift, 'listForEvent').resolves([]);
        sinon.stub(models.JichitaiEventShift, 'listPublicForEvent').resolves([]);
        sinon.stub(models.JichitaiEventShift, 'add').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiEventShift, 'edit').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiEventShift, 'findOne').resolves({id: ID});
        sinon.stub(models.JichitaiEventShift, 'destroy').resolves();
        sinon.stub(logging, 'error');
    });

    afterEach(function () {
        sinon.restore();
    });

    describe('validateShift', function () {
        it('開始・何をするかは必須。時刻は HH:MM だけ', function () {
            let result = shifts.validateShift({});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.start_time), true);
            should.equal(Boolean(result.details.title), true);

            result = shifts.validateShift({start_time: '9:00', title: '理事集合'});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.start_time), true);
        });

        it('役割は配列で受け、重複を除き、10 個まで', function () {
            let result = shifts.validateShift({start_time: '09:00', title: '山車', roles: ['進行', '進行', '救護']});
            should.equal(result.ok, true);
            should.equal(result.value.roles, JSON.stringify(['進行', '救護']));

            result = shifts.validateShift({start_time: '09:00', title: '山車', roles: Array.from({length: 11}, (_, i) => `役${i}`)});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.roles), true);

            // 重複を除いて 10 個以下なら通る
            result = shifts.validateShift({start_time: '09:00', title: '山車', roles: Array.from({length: 11}, () => '進行')});
            should.equal(result.ok, true);
            should.equal(result.value.roles, JSON.stringify(['進行']));
        });

        it('担当（名前）は配列で受け、重複を除き、10 人・1 人 40 文字まで', function () {
            let result = shifts.validateShift({start_time: '09:00', title: '山車', assignees: ['山田', '山田', '佐藤']});
            should.equal(result.ok, true);
            should.equal(result.value.assignees, JSON.stringify(['山田', '佐藤']));

            result = shifts.validateShift({start_time: '09:00', title: '山車', assignees: Array.from({length: 11}, (_, i) => `人${i}`)});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.assignees), true);

            // 重複を除いて 10 人以下なら通る
            result = shifts.validateShift({start_time: '09:00', title: '山車', assignees: Array.from({length: 11}, () => '山田')});
            should.equal(result.ok, true);
            should.equal(result.value.assignees, JSON.stringify(['山田']));

            result = shifts.validateShift({start_time: '09:00', title: '山車', assignees: ['名'.repeat(41)]});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.assignees), true);
        });

        it('公開は既定で false（明示の true だけ公開）・文字列は 400', function () {
            should.equal(shifts.validateShift({start_time: '09:00', title: '山車'}).value.is_public, false);
            should.equal(shifts.validateShift({start_time: '09:00', title: '山車', is_public: true}).value.is_public, true);
            const bad = shifts.validateShift({start_time: '09:00', title: '山車', is_public: 'true'});
            should.equal(bad.ok, false);
            should.equal(Boolean(bad.details.is_public), true);

            // 担当を送らないと空で置き換える（PUT も同じ）
            should.equal(shifts.validateShift({start_time: '09:00', title: '山車'}).value.assignees, '[]');
        });

        it('終了が開始より前なら 400', function () {
            const result = shifts.validateShift({start_time: '15:10', end_time: '09:00', title: '山車'});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.end_time), true);
        });
    });

    describe('机と公開', function () {
        it('追加: 行事の Post が無ければ 404', async function () {
            models.Post.findOne.resolves(null);
            const res = fakeRes();
            await shifts.add({params: {post_id: POST_ID}, body: {start_time: '09:00', title: '山車'}}, res);
            should.equal(res.statusCode, 404);
            should.equal(models.JichitaiEventShift.add.called, false);
        });

        it('追加: 201 で行を返す', async function () {
            const res = fakeRes();
            await shifts.add({params: {post_id: POST_ID}, body: {start_time: '09:00', title: '山車', roles: ['進行']}}, res);
            should.equal(res.statusCode, 201);
            should.equal(models.JichitaiEventShift.add.args[0][0].event_post_id, POST_ID);
        });

        it('変更: 行事の行でなければ 404', async function () {
            models.JichitaiEventShift.findOne.resolves(null);
            const res = fakeRes();
            await shifts.edit({params: {post_id: POST_ID, id: ID}, body: {start_time: '09:00', title: '山車'}}, res);
            should.equal(res.statusCode, 404);
        });

        it('公開の口: 下書きの行事は 404（行を返さない）', async function () {
            models.Post.findOne.resolves(fakePost({status: 'draft'}));
            const res = fakeRes();
            await shifts.publicList({params: {post_id: POST_ID}}, res);
            should.equal(res.statusCode, 404);
            should.equal(models.JichitaiEventShift.listPublicForEvent.called, false);
        });

        it('公開の口: model の公開の一覧をそのまま返す（役割と担当の名前）', async function () {
            models.JichitaiEventShift.listPublicForEvent.resolves([
                {id: ID, date: null, start_time: '15:10', end_time: null, title: '山車渡行', roles: ['進行', '救護'], assignees: ['山田 太郎', '佐藤 花子']}
            ]);
            const res = fakeRes();
            await shifts.publicList({params: {post_id: POST_ID}}, res);
            should.equal(res.statusCode, 200);
            should.deepEqual(res.body.shifts[0].roles, ['進行', '救護']);
            should.deepEqual(res.body.shifts[0].assignees, ['山田 太郎', '佐藤 花子']);
            should.equal('note' in res.body.shifts[0], false);
        });
    });
});
