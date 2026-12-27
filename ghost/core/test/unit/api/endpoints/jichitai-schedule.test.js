const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const logging = require('@tryghost/logging');
const errors = require('@tryghost/errors');
const schedule = require('../../../../core/server/api/endpoints/jichitai-schedule');

// 年間予定・ToDo・理事会の出欠（机）と、公開の口（is_public の行だけ）。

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

const ID = 'a'.repeat(24);
const USER_ID = 'u'.repeat(24);

const fakeModel = data => ({id: data.id, toJSON: () => data});

describe('Unit: jichitai-schedule', function () {
    before(function () {
        models.init();
    });

    beforeEach(function () {
        sinon.stub(models.JichitaiScheduleEntry, 'list').resolves([]);
        sinon.stub(models.JichitaiScheduleEntry, 'listPublic').resolves([]);
        sinon.stub(models.JichitaiScheduleEntry, 'add').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiScheduleEntry, 'edit').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiScheduleEntry, 'findOne').resolves({id: ID});
        sinon.stub(models.JichitaiScheduleEntry, 'destroy').resolves();
        sinon.stub(models.JichitaiScheduleEntry, 'copyFromYear').resolves(3);

        sinon.stub(models.JichitaiTodo, 'list').resolves([]);
        sinon.stub(models.JichitaiTodo, 'add').resolves(fakeModel({id: ID, status: 'open'}));
        sinon.stub(models.JichitaiTodo, 'edit').resolves(fakeModel({id: ID, status: 'done'}));
        sinon.stub(models.JichitaiTodo, 'findOne').resolves({id: ID});
        sinon.stub(models.JichitaiTodo, 'destroy').resolves();

        sinon.stub(models.Post, 'findOne').resolves({id: ID});
        sinon.stub(models.JichitaiOfficer, 'findOne').resolves({id: ID});
        sinon.stub(models.JichitaiMeetingAttendance, 'listForMeeting').resolves([]);
        sinon.stub(models.JichitaiMeetingAttendance, 'setFor').resolves();

        sinon.stub(logging, 'error');
    });

    afterEach(function () {
        sinon.restore();
    });

    describe('validateEntry', function () {
        it('年度・日付・題名は必須。時刻は HH:MM だけ', function () {
            let result = schedule.validateEntry({});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.year), true);
            should.equal(Boolean(result.details.date), true);
            should.equal(Boolean(result.details.title), true);

            result = schedule.validateEntry({year: 2026, date: '2026-11-28', title: '理事会', start_time: '9:30'});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.start_time), true);

            result = schedule.validateEntry({year: 2026, date: '2026-02-31', title: '理事会'});
            should.equal(result.ok, false);
        });

        it('公開は true / false だけ（文字列は不可）', function () {
            const result = schedule.validateEntry({year: 2026, date: '2026-11-28', title: 'どんど焼き', is_public: 'true'});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.is_public), true);
        });
    });

    describe('年間予定（机）', function () {
        it('追加は created_by を context で渡す（行の id が入らないように）', async function () {
            const res = fakeRes();
            await schedule.entryAdd({body: {year: 2026, date: '2026-11-28', title: '理事会', start_time: '19:30', kind: '理事会'}, user: {id: USER_ID}}, res);
            should.equal(res.statusCode, 201);
            const [data, options] = models.JichitaiScheduleEntry.add.args[0];
            should.equal(data.fiscal_year, 2026);
            should.equal(data.start_time, '19:30');
            should.equal(options.context.user, USER_ID);
        });

        it('前年度から写す: 年度（両方・2000〜2100）と from≠to を確かめ、写した行の数を返す', async function () {
            let res = fakeRes();
            await schedule.entriesCopy({body: {from_year: '2025', to_year: 2026}}, res);
            should.equal(res.statusCode, 400);

            res = fakeRes();
            await schedule.entriesCopy({body: {from_year: 2026, to_year: 2026}}, res);
            should.equal(res.statusCode, 400);
            should.equal(Boolean(res.body.errors[0].details.year), true);

            res = fakeRes();
            await schedule.entriesCopy({body: {from_year: 1990, to_year: 2200}}, res);
            should.equal(res.statusCode, 400);

            res = fakeRes();
            await schedule.entriesCopy({body: {from_year: 2025, to_year: 2026}}, res);
            should.equal(res.statusCode, 200);
            should.equal(res.body.copied, 3);
        });

        it('前年度から写す: 写す先の年度に予定があれば 409', async function () {
            models.JichitaiScheduleEntry.copyFromYear.rejects(new errors.ConflictError({message: '2026年度にはもう予定があります。'}));
            const res = fakeRes();
            await schedule.entriesCopy({body: {from_year: 2025, to_year: 2026}}, res);
            should.equal(res.statusCode, 409);
            should.equal(res.body.errors[0].message, '2026年度にはもう予定があります。');
        });

        it('削除: 行が無ければ 404、あれば 204', async function () {
            const res = fakeRes();
            await schedule.entryDestroy({params: {id: ID}}, res);
            should.equal(res.statusCode, 204);

            models.JichitaiScheduleEntry.findOne.resolves(null);
            const res2 = fakeRes();
            await schedule.entryDestroy({params: {id: ID}}, res2);
            should.equal(res2.statusCode, 404);
        });
    });

    describe('ToDo（机）', function () {
        it('題名は必須・期限の形を確かめる', async function () {
            let res = fakeRes();
            await schedule.todoAdd({body: {title: '  '}}, res);
            should.equal(res.statusCode, 400);

            res = fakeRes();
            await schedule.todoAdd({body: {title: '防犯灯の点検', due_on: '2026/12/10'}}, res);
            should.equal(res.statusCode, 400);
            should.equal(Boolean(res.body.errors[0].details.due_on), true);
        });

        it('完了にすると done_at が入り、戻すと消える', async function () {
            let res = fakeRes();
            await schedule.todoDone({params: {id: ID}}, res);
            should.equal(res.statusCode, 200);
            const doneFields = models.JichitaiTodo.edit.args[0][0];
            should.equal(doneFields.status, 'done');
            should.equal(doneFields.done_at instanceof Date, true);

            res = fakeRes();
            await schedule.todoOpen({params: {id: ID}}, res);
            const openFields = models.JichitaiTodo.edit.args[1][0];
            should.equal(openFields.status, 'open');
            should.equal(openFields.done_at, null);
        });
    });

    describe('理事会の出欠（机）', function () {
        it('id の形・状態を確かめる（出席・欠席・委任だけ）', async function () {
            let res = fakeRes();
            await schedule.attendanceSet({params: {post_id: 'bad', officer_id: ID}, body: {status: 'present'}}, res);
            should.equal(res.statusCode, 404);

            res = fakeRes();
            await schedule.attendanceSet({params: {post_id: ID, officer_id: ID}, body: {status: 'maybe'}}, res);
            should.equal(res.statusCode, 400);
            should.equal(models.JichitaiMeetingAttendance.setFor.called, false);
        });

        it('理事会・役員が無ければ 404（外部キー違反の 500 にしない）', async function () {
            models.JichitaiOfficer.findOne.resolves(null);
            let res = fakeRes();
            await schedule.attendanceSet({params: {post_id: ID, officer_id: ID}, body: {status: 'present'}}, res);
            should.equal(res.statusCode, 404);
            should.equal(models.JichitaiMeetingAttendance.setFor.called, false);

            models.JichitaiOfficer.findOne.resolves({id: ID});
            models.Post.findOne.resolves(null);
            res = fakeRes();
            await schedule.attendanceSet({params: {post_id: ID, officer_id: ID}, body: {status: 'present'}}, res);
            should.equal(res.statusCode, 404);
        });

        it('入れると同じ理事会の出欠を返す', async function () {
            const res = fakeRes();
            await schedule.attendanceSet({params: {post_id: ID, officer_id: ID}, body: {status: 'proxy'}}, res);
            should.equal(res.statusCode, 200);
            should.deepEqual(models.JichitaiMeetingAttendance.setFor.args[0].slice(0, 3), [ID, ID, 'proxy']);
            should.equal(Array.isArray(res.body.attendance), true);
        });
    });

    describe('公開の口', function () {
        it('is_public の行だけを model から受け取り、そのまま返す', async function () {
            models.JichitaiScheduleEntry.listPublic.resolves([
                {id: ID, date: '2026-08-02T00:00:00.000Z', start_time: '18:00', end_time: null, title: '夏祭り', kind: '祭り', place: '広場'}
            ]);
            const res = fakeRes();
            await schedule.publicSchedule({}, res);
            should.equal(res.statusCode, 200);
            should.equal(res.body.entries[0].title, '夏祭り');
            // 役員向けの項目（note・post_id）は入らない
            should.equal('note' in res.body.entries[0], false);
        });

        it('model が落ちたら 500（中身を出さない）', async function () {
            models.JichitaiScheduleEntry.listPublic.rejects(new Error('table missing'));
            const res = fakeRes();
            await schedule.publicSchedule({}, res);
            should.equal(res.statusCode, 500);
            should.equal(JSON.stringify(res.body).includes('table missing'), false);
        });
    });
});
