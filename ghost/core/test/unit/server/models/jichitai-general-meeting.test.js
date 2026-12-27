const should = require('should');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');
const models = require('../../../../core/server/models');
const ghostBookshelf = require('../../../../core/server/models/base');

// 総会資料を実 DB（sqlite）で: 一覧の並び・次の並び・並べ替え・総会ごと消す。
describe('Unit: JichitaiGeneralMeeting / JichitaiMeetingSection（実 DB）', function () {
    let database;
    const M1 = '1'.repeat(24);
    const M2 = '2'.repeat(24);
    const S = n => String(n).repeat(24);

    before(async function () {
        models.init();
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        await commands.createTable('jichitai_general_meetings', database, schema.jichitai_general_meetings);
        await commands.createTable('jichitai_meeting_sections', database, schema.jichitai_meeting_sections);
        sinon.stub(ghostBookshelf, 'knex').value(database);
        const now = new Date();
        await database('jichitai_general_meetings').insert([
            {id: M1, fiscal_year: 2024, number: 58, title: '第58回 定期総会', created_at: now, updated_at: now},
            {id: M2, fiscal_year: 2025, number: 59, title: '第59回 定期総会', held_on: '2026-04-19', created_at: now, updated_at: now}
        ]);
        const section = (id, meetingId, sortOrder, title) => ({id, meeting_id: meetingId, sort_order: sortOrder, title, kind: 'text', status: 'draft', post_id: null, created_at: now, updated_at: now});
        await database('jichitai_meeting_sections').insert([
            section(S(3), M2, 2, '会計報告'),
            section(S(4), M2, 1, '事業報告'),
            section(S(5), M2, 3, '役員改選'),
            section(S(6), M1, 1, '去年の章')
        ]);
    });

    after(async function () {
        sinon.restore();
        await database.destroy();
    });

    it('一覧は新しい年度から', async function () {
        (await models.JichitaiGeneralMeeting.list()).map(row => row.number).should.eql([59, 58]);
    });

    it('章は sort_order 順。次の並びは最大 + 1（章が無ければ 1）', async function () {
        (await models.JichitaiMeetingSection.listFor(M2)).map(row => row.title).should.eql(['事業報告', '会計報告', '役員改選']);
        should.equal(await models.JichitaiMeetingSection.nextSortOrder(M2), 4);
        should.equal(await models.JichitaiMeetingSection.nextSortOrder('9'.repeat(24)), 1);
    });

    it('並べ替え: 全部そろっていれば 1 から振り直す。足りない・ほかの総会の id・重なりは null', async function () {
        should.equal(await models.JichitaiMeetingSection.reorder(M2, [S(3), S(4)]), null);
        should.equal(await models.JichitaiMeetingSection.reorder(M2, [S(3), S(4), S(6)]), null);
        should.equal(await models.JichitaiMeetingSection.reorder(M2, [S(3), S(4), S(4)]), null);
        const rows = await models.JichitaiMeetingSection.reorder(M2, [S(5), S(3), S(4)]);
        rows.map(row => [row.title, row.sort_order]).should.eql([['役員改選', 1], ['会計報告', 2], ['事業報告', 3]]);
    });

    it('新しい DB（schema.js）でも章の meeting_id に外部キー（CASCADE）が付く', async function () {
        const keys = await database.raw('PRAGMA foreign_key_list(jichitai_meeting_sections)');
        keys.map(key => [key.from, key.table, key.on_delete]).should.eql([['meeting_id', 'jichitai_general_meetings', 'CASCADE']]);
    });

    it('新しい DB（schema.js）でも総会は 1 年度に 1 件', async function () {
        const now = new Date();
        await database('jichitai_general_meetings').insert({id: '7'.repeat(24), fiscal_year: 2025, title: 'x', created_at: now, updated_at: now})
            .should.be.rejectedWith(/UNIQUE constraint failed/);
    });

    it('追加すると id・created_by・日時は Ghost の base が作る', async function () {
        const user = 'e'.repeat(24);
        const meeting = await models.JichitaiGeneralMeeting.add({fiscal_year: 2099, title: '第1回 テスト総会'}, {context: {user}});
        meeting.id.should.match(/^[0-9a-f]{24}$/);
        should.equal(meeting.get('created_by'), user);
        should.equal(meeting.get('created_at') instanceof Date, true);
        const section = await models.JichitaiMeetingSection.add({meeting_id: meeting.id, title: '事業報告', kind: 'text'}, {context: {user}});
        section.id.should.match(/^[0-9a-f]{24}$/);
        should.equal(section.get('created_by'), user);
        should.equal(section.get('status'), 'draft');
        await models.JichitaiGeneralMeeting.destroyWithSections(meeting.id);
    });

    it('総会を消すと章も消す。無い総会は false', async function () {
        should.equal(await models.JichitaiGeneralMeeting.destroyWithSections(M2), true);
        (await models.JichitaiMeetingSection.listFor(M2)).length.should.equal(0);
        (await models.JichitaiMeetingSection.listFor(M1)).length.should.equal(1);
        should.equal(await models.JichitaiGeneralMeeting.destroyWithSections(M2), false);
    });
});
