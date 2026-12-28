/**
 * 年間予定を前年度から写すときの日付（UTC の 0 時で持つ日付。純関数）。
 *
 * - **土日の予定は、同じ月の「第 n ○曜日」に写す**（理事会・行事は「第 2 日曜」のように曜日で決まるため）。
 *   第 5 ○曜日が無い月は、その月の最後の○曜日
 * - **平日の予定は、同じ月日に写す**（「毎月 10 日の防犯パトロール」のように日で決まるものが多いため）。
 *   2/29 が無い年は 2/28
 * - **毎月同じ日の予定**（同じ題名が 3 か月以上、同じ日にある。「毎月 10 日の防犯パトロール」）は、
 *   土日でも同じ月日に写す（fixedDays で渡す。fixedDayTitles で作る）
 * - moved: 月日が変わったか。reason: 'weekday'（曜日に合わせた）／'month-end'（その月に無い日なので月末へ）（変わった行は、写した後で人が確かめる）
 */
/**
 * DB から来た日付を Date に。MySQL（mysql2・timezone 'Z'）は Date で来るが、
 * 「2026-06-10 00:00:00」のような時差の無い文字は UTC として読む（その場の TZ で読むと 1 日ずれる）。
 */
function toUtcDate(value) {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2}(\.\d+)?)?)?$/.test(value)) {
        return new Date(`${value.replace(' ', 'T')}${value.length === 10 ? 'T00:00:00' : ''}Z`);
    }
    return new Date(value);
}

function shiftScheduleDate(value, yearDelta, {fixedDay = false} = {}) {
    const source = toUtcDate(value);
    const year = source.getUTCFullYear() + yearDelta;
    const month = source.getUTCMonth();
    const day = source.getUTCDate();
    const weekday = source.getUTCDay();
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

    if (fixedDay || (weekday !== 0 && weekday !== 6)) {
        const date = new Date(Date.UTC(year, month, Math.min(day, daysInMonth)));
        const moved = date.getUTCDate() !== day;
        return {date, moved, reason: moved ? 'month-end' : null};
    }
    const nth = Math.ceil(day / 7);
    const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
    let target = 1 + ((weekday - firstWeekday + 7) % 7) + (nth - 1) * 7;
    while (target > daysInMonth) {
        target -= 7;
    }
    const date = new Date(Date.UTC(year, month, target));
    return {date, moved: target !== day, reason: target !== day ? 'weekday' : null};
}

/** 毎月同じ日の予定の「題名|日」の集まり（同じ題名・同じ日が 3 か月以上）。 */
function fixedDayKeys(rows) {
    const months = new Map();
    rows.forEach((row) => {
        const date = toUtcDate(row.date);
        const key = `${row.title}|${date.getUTCDate()}`;
        if (!months.has(key)) {
            months.set(key, new Set());
        }
        months.get(key).add(`${date.getUTCFullYear()}-${date.getUTCMonth()}`);
    });
    return new Set([...months.entries()].filter(([, set]) => set.size >= 3).map(([key]) => key));
}

const fixedDayKeyOf = row => `${row.title}|${toUtcDate(row.date).getUTCDate()}`;

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/** 「4/12（日）」 */
function dayLabel(value) {
    const date = toUtcDate(value);
    return `${date.getUTCMonth() + 1}/${date.getUTCDate()}（${WEEKDAYS[date.getUTCDay()]}）`;
}

module.exports = {shiftScheduleDate, dayLabel, toUtcDate, fixedDayKeys, fixedDayKeyOf};
