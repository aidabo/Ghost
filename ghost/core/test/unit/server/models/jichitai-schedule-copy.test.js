const should = require('should');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');
const models = require('../../../../core/server/models');
const ghostBookshelf = require('../../../../core/server/models/base');
const {toUtcDate} = require('../../../../core/server/lib/jichitai/schedule-date');

// 年間予定を前年度から写す（実 DB・sqlite）: 土日は第 n ○曜日、平日は同じ月日。動いた行はメモに残す。
describe('Unit: JichitaiScheduleEntry.copyFromYear（実 DB）', function () {
    let database;
    const user = 'aaaaaaaaaaaaaaaaaaaaaaaa';

    before(async function () {
        models.init();
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        await commands.createTable('jichitai_schedule_entries', database, schema.jichitai_schedule_entries);
        sinon.stub(ghostBookshelf, 'knex').value(database);
        const add = (date, title, note = '', isPublic = false) => models.JichitaiScheduleEntry.add({
            fiscal_year: 2026, date: new Date(`${date}T00:00:00.000Z`), start_time: '18:00', title, kind: '理事会', note, is_public: isPublic
        }, {context: {user}});
        await add('2026-04-12', '例の理事会（1）', '会館');
        await add('2026-06-10', '例のパトロール', '', true);
    });

    after(async function () {
        sinon.restore();
        await database.destroy();
    });

    it('写した行: 日曜は第 2 日曜へ動かしてメモに残す。平日は同じ月日でメモはそのまま。公開の印は去年のまま', async function () {
        const copied = await models.JichitaiScheduleEntry.copyFromYear(2026, 2027, {context: {user}});
        should.equal(copied, 2);
        const rows = await database('jichitai_schedule_entries').where('fiscal_year', 2027).orderBy('date');
        rows.map(row => [toUtcDate(row.date).toISOString().slice(0, 10), row.title, row.note, Boolean(row.is_public)]).should.eql([
            ['2027-04-11', '例の理事会（1）', '2026年度の 4/12（日）から曜日に合わせて動かした\n会館', false],
            ['2027-06-10', '例のパトロール', '', true]
        ]);
    });

    it('元のメモが長いときは切らない（動かした印は足さない）', async function () {
        const long = 'あ'.repeat(995);
        await models.JichitaiScheduleEntry.add({
            fiscal_year: 2030, date: new Date('2030-04-14T00:00:00.000Z'), title: '例の長いメモ', kind: '行事', note: long
        }, {context: {user}});
        await models.JichitaiScheduleEntry.copyFromYear(2030, 2031, {context: {user}});
        const row = await database('jichitai_schedule_entries').where('fiscal_year', 2031).first();
        should.equal(row.note, long);
        should.equal(toUtcDate(row.date).toISOString().slice(0, 10), '2031-04-13');
    });

    it('写す先に予定があれば 409', async function () {
        await models.JichitaiScheduleEntry.copyFromYear(2026, 2027, {context: {user}}).should.be.rejectedWith(/もう予定があります/);
    });
});
