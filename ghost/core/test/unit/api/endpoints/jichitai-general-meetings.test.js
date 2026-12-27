const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const logging = require('@tryghost/logging');
const meetings = require('../../../../core/server/api/endpoints/jichitai-general-meetings');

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
const SID = 'b'.repeat(24);
const fakeModel = data => ({id: data.id || ID, get: key => data[key], toJSON: () => data});

describe('Unit: jichitai-general-meetings', function () {
    before(function () {
        models.init();
    });

    beforeEach(function () {
        sinon.stub(models.JichitaiGeneralMeeting, 'list').resolves([]);
        sinon.stub(models.JichitaiGeneralMeeting, 'add').callsFake(async data => fakeModel(data));
        sinon.stub(models.JichitaiGeneralMeeting, 'edit').callsFake(async data => fakeModel(data));
        // 年度で引くとき（1 年度に 1 件の確かめ）は既定で無し。id で引くときは有り
        sinon.stub(models.JichitaiGeneralMeeting, 'findOne')
            .callsFake(async query => (query.fiscal_year !== undefined ? null : fakeModel({id: ID})));
        sinon.stub(models.JichitaiGeneralMeeting, 'destroyWithSections').resolves(true);
        sinon.stub(models.JichitaiMeetingSection, 'listFor').resolves([]);
        sinon.stub(models.JichitaiMeetingSection, 'nextSortOrder').resolves(4);
        sinon.stub(models.JichitaiMeetingSection, 'add').callsFake(async data => fakeModel(data));
        sinon.stub(models.JichitaiMeetingSection, 'edit').callsFake(async data => fakeModel(data));
        sinon.stub(models.JichitaiMeetingSection, 'findOne').resolves(fakeModel({id: SID, source_file: 'old.xlsx'}));
        sinon.stub(models.JichitaiMeetingSection, 'destroy').resolves();
        sinon.stub(models.JichitaiMeetingSection, 'reorder').resolves([{id: SID}]);
        sinon.stub(logging, 'error');
    });

    afterEach(function () {
        sinon.restore();
    });

    describe('validateMeeting', function () {
        it('年度・名前は必須。回・開く日を確かめる', function () {
            let result = meetings.validateMeeting({});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.fiscal_year), true);
            should.equal(Boolean(result.details.title), true);

            result = meetings.validateMeeting({fiscal_year: 2025, title: 'x', number: 0, held_on: '2026-02-30'});
            should.equal(Boolean(result.details.number), true);
            should.equal(Boolean(result.details.held_on), true);

            result = meetings.validateMeeting({fiscal_year: '2025', title: ' 第99回 定期総会 ', number: '99', held_on: ''});
            result.value.should.eql({fiscal_year: 2025, number: 99, title: '第99回 定期総会', held_on: null});
        });

        it('直すときは送った項目だけ', function () {
            const result = meetings.validateMeeting({held_on: '2026-04-19'}, {partial: true});
            should.equal(result.ok, true);
            result.value.should.eql({held_on: '2026-04-19'});
        });
    });

    describe('validateSection', function () {
        it('名前・種類は必須。状態・担当・Post の id を確かめる', function () {
            let result = meetings.validateSection({});
            should.equal(Boolean(result.details.title), true);
            should.equal(Boolean(result.details.kind), true);

            result = meetings.validateSection({title: 'x', kind: 'text', status: 'done', department: 'あ'.repeat(41), post_id: 'not-an-id'});
            should.equal(Boolean(result.details.status), true);
            should.equal(Boolean(result.details.department), true);
            should.equal(Boolean(result.details.post_id), true);

            result = meetings.validateSection({title: '会計報告', kind: 'source', department: '会計', post_id: 'c'.repeat(24), source_key: 'audit:2099'});
            should.equal(result.ok, true);
            should.equal(result.value.post_id, 'c'.repeat(24));
            should.equal(meetings.validateSection({post_id: ''}, {partial: true}).value.post_id, null);
        });
    });

    it('総会: 一覧・追加 201・直す・無い id は 404・消すと 204', async function () {
        let res = fakeRes();
        await meetings.list({}, res);
        res.body.should.eql({meetings: []});

        res = fakeRes();
        await meetings.add({body: {fiscal_year: 2099, title: '第1回 テスト総会'}, user: {id: 'u1'}}, res);
        should.equal(res.statusCode, 201);
        // id・created_by・日時は Ghost の base が作る（口は渡さず、context の人だけ渡す）
        const [data, options] = models.JichitaiGeneralMeeting.add.firstCall.args;
        data.should.eql({fiscal_year: 2099, number: null, title: '第1回 テスト総会', held_on: null});
        options.should.eql({context: {user: 'u1'}});

        res = fakeRes();
        await meetings.add({body: {title: ''}}, res);
        should.equal(res.statusCode, 400);
        should.equal(Boolean(res.body.errors[0].details.fiscal_year), true);

        res = fakeRes();
        await meetings.edit({params: {id: ID}, body: {number: 2}}, res);
        should.equal(res.statusCode, 200);
        should.equal(res.body.meeting.number, 2);

        const missing = Object.assign(new Error('not found'), {errorType: 'NotFoundError'});
        models.JichitaiGeneralMeeting.edit.rejects(missing);
        res = fakeRes();
        await meetings.edit({params: {id: ID}, body: {number: 2}}, res);
        should.equal(res.statusCode, 404);

        res = fakeRes();
        await meetings.destroy({params: {id: ID}}, res);
        should.equal(res.statusCode, 204);
        models.JichitaiGeneralMeeting.destroyWithSections.resolves(false);
        res = fakeRes();
        await meetings.destroy({params: {id: ID}}, res);
        should.equal(res.statusCode, 404);
    });

    it('1 年度に 1 件: 同じ年度があれば追加・直すは 409。自分の年度のままなら直せる。DB の一意のエラーも 409', async function () {
        models.JichitaiGeneralMeeting.findOne.callsFake(async query => fakeModel({id: ID, fiscal_year: query.fiscal_year}));
        let res = fakeRes();
        await meetings.add({body: {fiscal_year: 2099, title: '第1回 テスト総会'}}, res);
        should.equal(res.statusCode, 409);
        should.equal(res.body.errors[0].message, 'この年度の総会資料はもうあります。');
        should.equal(models.JichitaiGeneralMeeting.add.called, false);

        res = fakeRes();
        await meetings.edit({params: {id: 'c'.repeat(24)}, body: {fiscal_year: 2099}}, res);
        should.equal(res.statusCode, 409);

        res = fakeRes();
        await meetings.edit({params: {id: ID}, body: {fiscal_year: 2099, title: '第1回 テスト総会（臨時総会を足した）'}}, res);
        should.equal(res.statusCode, 200);

        models.JichitaiGeneralMeeting.findOne.resolves(null);
        models.JichitaiGeneralMeeting.add.rejects(Object.assign(new Error('UNIQUE constraint failed: jichitai_general_meetings.fiscal_year'), {code: 'SQLITE_CONSTRAINT'}));
        res = fakeRes();
        await meetings.add({body: {fiscal_year: 2099, title: 'x'}}, res);
        should.equal(res.statusCode, 409);
        models.JichitaiGeneralMeeting.edit.rejects(Object.assign(new Error('Duplicate entry'), {code: 'ER_DUP_ENTRY'}));
        res = fakeRes();
        await meetings.edit({params: {id: ID}, body: {fiscal_year: 2099}}, res);
        should.equal(res.statusCode, 409);
    });

    it('章の追加: 並びを省くと最後・状態は draft・ファイルがあれば imported_at。無い総会は 404', async function () {
        let res = fakeRes();
        await meetings.sectionAdd({params: {id: ID}, body: {title: '会計報告', kind: 'source', source_file: 'test.xlsx', post_id: 'd'.repeat(24)}, user: {id: 'u1'}}, res);
        should.equal(res.statusCode, 201);
        const section = res.body.section;
        should.equal(section.sort_order, 4);
        should.equal(section.status, 'draft');
        should.equal(section.meeting_id, ID);
        should.equal(section.post_id, 'd'.repeat(24));
        should.equal(section.imported_at instanceof Date, true);
        const [sectionData, sectionOptions] = models.JichitaiMeetingSection.add.firstCall.args;
        should.equal(sectionData.id, undefined);
        should.equal(sectionData.created_by, undefined);
        sectionOptions.should.eql({context: {user: 'u1'}});

        res = fakeRes();
        await meetings.sectionAdd({params: {id: ID}, body: {title: '事業報告', kind: 'text', sort_order: 1}}, res);
        should.equal(res.body.section.sort_order, 1);
        should.equal(res.body.section.imported_at, undefined);

        models.JichitaiGeneralMeeting.findOne.resolves(null);
        res = fakeRes();
        await meetings.sectionAdd({params: {id: ID}, body: {title: 'x', kind: 'text'}}, res);
        should.equal(res.statusCode, 404);
        res = fakeRes();
        await meetings.sectionsList({params: {id: ID}}, res);
        should.equal(res.statusCode, 404);
    });

    it('章を直す: 送った項目だけ。ファイルが変わったら imported_at。無い章は 404・消すと 204', async function () {
        let res = fakeRes();
        await meetings.sectionEdit({params: {id: SID}, body: {status: 'ready'}}, res);
        should.equal(res.statusCode, 200);
        should.equal(res.body.section.status, 'ready');
        should.equal(res.body.section.title, undefined);
        should.equal(res.body.section.imported_at, undefined);

        res = fakeRes();
        await meetings.sectionEdit({params: {id: SID}, body: {source_file: 'old.xlsx'}}, res);
        should.equal(res.body.section.imported_at, undefined);
        res = fakeRes();
        await meetings.sectionEdit({params: {id: SID}, body: {source_file: 'new.xlsx'}}, res);
        should.equal(res.body.section.imported_at instanceof Date, true);

        res = fakeRes();
        await meetings.sectionEdit({params: {id: SID}, body: {kind: 'x'}}, res);
        should.equal(res.statusCode, 400);

        models.JichitaiMeetingSection.findOne.resolves(null);
        res = fakeRes();
        await meetings.sectionEdit({params: {id: SID}, body: {status: 'ready'}}, res);
        should.equal(res.statusCode, 404);
        res = fakeRes();
        await meetings.sectionDestroy({params: {id: SID}}, res);
        should.equal(res.statusCode, 404);

        models.JichitaiMeetingSection.findOne.resolves(fakeModel({id: SID}));
        res = fakeRes();
        await meetings.sectionDestroy({params: {id: SID}}, res);
        should.equal(res.statusCode, 204);
    });

    it('並べ替え: id が合わなければ 400。合えば {sections}', async function () {
        let res = fakeRes();
        await meetings.sectionsOrder({params: {id: ID}, body: {ids: 'x'}}, res);
        should.equal(res.statusCode, 400);

        models.JichitaiMeetingSection.reorder.resolves(null);
        res = fakeRes();
        await meetings.sectionsOrder({params: {id: ID}, body: {ids: [SID]}}, res);
        should.equal(res.statusCode, 400);
        should.equal(Boolean(res.body.errors[0].details.ids), true);

        models.JichitaiMeetingSection.reorder.resolves([{id: SID}]);
        res = fakeRes();
        await meetings.sectionsOrder({params: {id: ID}, body: {ids: [SID]}}, res);
        res.body.should.eql({sections: [{id: SID}]});
    });
});
