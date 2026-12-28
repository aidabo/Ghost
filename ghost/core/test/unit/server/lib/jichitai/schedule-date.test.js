const should = require('should');
const {shiftScheduleDate, dayLabel} = require('../../../../../core/server/lib/jichitai/schedule-date');

const d = text => new Date(`${text}T00:00:00.000Z`);
const ymd = date => date.toISOString().slice(0, 10);

describe('jichitai schedule-date: 前年度から写す日付', function () {
    it('日曜の予定は翌年も同じ月の第 n 日曜（2026/4/12 第 2 日曜 → 2027/4/11）', function () {
        const {date, moved} = shiftScheduleDate(d('2026-04-12'), 1);
        should.equal(ymd(date), '2027-04-11');
        should.equal(date.getUTCDay(), 0);
        should.equal(moved, true);
    });

    it('土曜も同じ（2026/7/25 第 4 土曜 → 2027/7/24）', function () {
        should.equal(ymd(shiftScheduleDate(d('2026-07-25'), 1).date), '2027-07-24');
    });

    it('年をまたぐ月（2027/3/28 第 4 日曜 → 2028/3/26）', function () {
        should.equal(ymd(shiftScheduleDate(d('2027-03-28'), 1).date), '2028-03-26');
    });

    it('第 5 日曜が無い月は最後の日曜（2026/8/30 第 5 日曜 → 2027/8/29）', function () {
        const {date} = shiftScheduleDate(d('2026-08-30'), 1);
        should.equal(ymd(date), '2027-08-29');
        should.equal(date.getUTCDay(), 0);
    });

    it('平日の予定は同じ月日（毎月 10 日のパトロール）。動かないので moved は偽', function () {
        const {date, moved} = shiftScheduleDate(d('2026-06-10'), 1);
        should.equal(ymd(date), '2027-06-10');
        should.equal(moved, false);
    });

    it('2/29（平日）は無い年に 2/28', function () {
        const {date, moved} = shiftScheduleDate(d('2028-02-29'), 1);
        should.equal(ymd(date), '2029-02-28');
        should.equal(moved, true);
        should.equal(shiftScheduleDate(d('2028-02-29'), 1).reason, 'month-end');
        should.equal(shiftScheduleDate(d('2026-04-12'), 1).reason, 'weekday');
    });

    it('同じ曜日になる年は動かない', function () {
        // 2026/4/12 と 2037/4/12 はどちらも日曜
        const {date, moved} = shiftScheduleDate(d('2026-04-12'), 11);
        should.equal(ymd(date), '2037-04-12');
        should.equal(moved, false);
    });

    it('dayLabel', function () {
        should.equal(dayLabel(d('2026-04-12')), '4/12（日）');
    });
});

describe('jichitai schedule-date: toUtcDate', function () {
    it('時差の無い文字は UTC として読む（その場の TZ によらない）', function () {
        const {toUtcDate} = require('../../../../../core/server/lib/jichitai/schedule-date');
        should.equal(toUtcDate('2026-06-10 00:00:00').toISOString(), '2026-06-10T00:00:00.000Z');
        should.equal(toUtcDate('2026-06-10').toISOString(), '2026-06-10T00:00:00.000Z');
        should.equal(toUtcDate(new Date('2026-06-10T00:00:00Z')).toISOString(), '2026-06-10T00:00:00.000Z');
    });
});

describe('jichitai schedule-date: 毎月同じ日の予定', function () {
    const {fixedDayKeys, fixedDayKeyOf} = require('../../../../../core/server/lib/jichitai/schedule-date');
    it('同じ題名・同じ日が 3 か月以上なら、土日でも同じ月日', function () {
        const rows = ['2026-05-10', '2026-06-10', '2026-07-10'].map(date => ({title: '例のパトロール', date: d(date)}));
        rows.push({title: '例の理事会', date: d('2026-05-10')});
        const keys = fixedDayKeys(rows);
        should.equal(keys.has(fixedDayKeyOf(rows[0])), true);
        should.equal(keys.has(fixedDayKeyOf(rows[3])), false);
        // 2026/5/10 は日曜。毎月 10 日なので 2027/5/10 のまま
        should.equal(ymd(shiftScheduleDate(rows[0].date, 1, {fixedDay: true}).date), '2027-05-10');
        should.equal(ymd(shiftScheduleDate(rows[3].date, 1).date), '2027-05-09');
    });
});
