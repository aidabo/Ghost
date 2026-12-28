// 自治会の年間予定・ToDo・理事会の出欠のモデル（計画 15.3）。
//
// - 年間予定: 役員向け。**公開の印 is_public が真の行だけ**を公開の口（members の
//   `GET /members/api/jichitai/schedule`）が返す。役員向けの列（note など）は返さない
// - ToDo: 机だけ。open を先に、期限の近い順、期限なしは後ろ
// - 出欠: 理事会（下書きの Post 1 本）× 役員。本文（議題）は Post、表は出欠だけ
const errors = require('@tryghost/errors');
const ghostBookshelf = require('./base');
const {shiftScheduleDate, dayLabel, fixedDayKeys, fixedDayKeyOf} = require('../lib/jichitai/schedule-date');

const JichitaiScheduleEntry = ghostBookshelf.Model.extend({
    tableName: 'jichitai_schedule_entries',
    defaults() {
        return {kind: '', note: '', is_public: false};
    }
}, {
    permittedAttributes: [
        'id', 'fiscal_year', 'date', 'start_time', 'end_time', 'title', 'kind', 'place',
        'note', 'is_public', 'post_id', 'created_by', 'created_at', 'updated_at'
    ],

    /** 机の一覧（年度・日付・時刻の順）。 */
    async list() {
        const rows = await ghostBookshelf.knex('jichitai_schedule_entries')
            .select(
                'id', 'fiscal_year', 'date', 'start_time', 'end_time', 'title', 'kind', 'place',
                'note', 'is_public', 'post_id'
            )
            .orderBy([{column: 'date', order: 'asc'}, {column: 'start_time', order: 'asc'}]);
        // knex は 0/1 を返す（bookshelf の応答は true/false）。画面が一覧の行をそのまま PUT に戻すので、ここでそろえる
        return rows.map(row => ({...row, is_public: Boolean(row.is_public)}));
    },

    /**
     * 公開の口（読者面）。**is_public が真の行だけ**、読者に見せてよい項目だけ。
     * 役員向けの note・post_id・created_by は返さない。
     */
    async listPublic() {
        return await ghostBookshelf.knex('jichitai_schedule_entries')
            .select('id', 'date', 'start_time', 'end_time', 'title', 'kind', 'place')
            .where('is_public', true)
            .orderBy([{column: 'date', order: 'asc'}, {column: 'start_time', order: 'asc'}]);
    },

    /**
     * 前年度から写す（机）。写す行の数を返す。
     * **写す先の年度に 1 行でもあれば 409**（2 回押して倍になるのを防ぐ。確かめてから消して写し直す）。
     * 日付: 土日の予定は同じ月の「第 n ○曜日」、平日の予定と毎月同じ日の予定は同じ月日に写す（lib/jichitai/schedule-date.js）。
     * 月日が動いた行は、メモの頭に「2026年度の 4/12（日）から曜日に合わせて動かした」（その月に無い日は「月末に合わせて動かした」）を足す（人が確かめられるように）。
     */
    async copyFromYear(fromYear, toYear, options = {}) {
        const existing = await ghostBookshelf.knex('jichitai_schedule_entries').where('fiscal_year', toYear).first();
        if (existing) {
            throw new errors.ConflictError({message: `${toYear}年度にはもう予定があります（写す前に消してください）。`});
        }
        const rows = await ghostBookshelf.knex('jichitai_schedule_entries')
            .select('date', 'start_time', 'end_time', 'title', 'kind', 'place', 'note', 'is_public', 'post_id')
            .where('fiscal_year', fromYear);
        if (rows.length === 0) {
            return 0;
        }
        const fixed = fixedDayKeys(rows);
        const inserts = rows.map((row) => {
            const {date, moved, reason} = shiftScheduleDate(row.date, toYear - fromYear, {fixedDay: fixed.has(fixedDayKeyOf(row))});
            const why = reason === 'month-end' ? '月末に合わせて動かした' : '曜日に合わせて動かした';
            const movedNote = moved ? `${fromYear}年度の ${dayLabel(row.date)}から${why}` : '';
            // 元のメモは切らない。動かした印は、メモの上限（1000 文字）に収まるときだけ頭に足す
            const withMoved = [movedNote, row.note].filter(Boolean).join('\n');
            const note = withMoved.length <= 1000 ? withMoved : (row.note || '');
            return {
                fiscal_year: toYear,
                date,
                start_time: row.start_time,
                end_time: row.end_time,
                title: row.title,
                kind: row.kind,
                place: row.place,
                note,
                // 公開の印は去年の行のまま引き継ぐ（作る人が決めた印。2026-12-28 決定。写した後で人が付け外しできる）
                is_public: Boolean(row.is_public),
                post_id: null
            };
        });
        // 1 行ずつ Model.add（id・created_by・日時は Ghost の base が作る）。全部入るか、何も入らないかにする
        await ghostBookshelf.knex.transaction(async (trx) => {
            for (const insert of inserts) {
                await this.add(insert, {...options, transacting: trx});
            }
        });
        return inserts.length;
    }
});

const JichitaiTodo = ghostBookshelf.Model.extend({
    tableName: 'jichitai_todos',
    defaults() {
        return {status: 'open'};
    }
}, {
    permittedAttributes: [
        'id', 'title', 'assignee', 'due_on', 'status', 'done_at', 'meeting_post_id',
        'created_by', 'created_at', 'updated_at'
    ],

    /** 机の一覧（open を先、期限の近い順、期限なしは後ろ）。 */
    async list() {
        const rows = await ghostBookshelf.knex('jichitai_todos')
            .select('id', 'title', 'assignee', 'due_on', 'status', 'done_at', 'meeting_post_id')
            .orderBy('created_at', 'asc');
        const time = value => (value ? new Date(value).getTime() : Number.POSITIVE_INFINITY);
        return rows.sort((a, b) => {
            const openA = a.status === 'open' ? 0 : 1;
            const openB = b.status === 'open' ? 0 : 1;
            if (openA !== openB) {
                return openA - openB;
            }
            return time(a.due_on) - time(b.due_on);
        });
    }
});

const JichitaiMeetingAttendance = ghostBookshelf.Model.extend({
    tableName: 'jichitai_meeting_attendance',
    defaults() {
        return {status: 'absent'};
    }
}, {
    permittedAttributes: ['id', 'meeting_post_id', 'officer_id', 'status', 'created_at', 'updated_at'],

    /** 理事会 1 本の出欠（役員の並び順）。行が無い役員は absent として返す。 */
    async listForMeeting(postId) {
        const officers = await ghostBookshelf.knex('jichitai_officers')
            .select('id', 'role', 'name', 'sort_order')
            .whereNotNull('name')
            .orderBy([{column: 'sort_order', order: 'asc'}, {column: 'created_at', order: 'asc'}]);
        const rows = await ghostBookshelf.knex('jichitai_meeting_attendance')
            .select('officer_id', 'status')
            .where('meeting_post_id', postId);
        const byOfficer = new Map(rows.map(row => [row.officer_id, row.status]));
        return officers.map(officer => ({
            officer_id: officer.id,
            role: officer.role || '',
            name: officer.name,
            status: byOfficer.get(officer.id) ?? 'absent'
        }));
    },

    /** 出欠を 1 人分入れる（同じ理事会・役員は 1 行。同時でも UNIQUE で崩れないように update → insert → update）。 */
    async setFor(postId, officerId, status, options = {}) {
        const now = new Date();
        const update = () => ghostBookshelf.knex('jichitai_meeting_attendance')
            .where({meeting_post_id: postId, officer_id: officerId})
            .update({status, updated_at: now});
        const updated = await update();
        if (updated) {
            return;
        }
        try {
            await this.add({meeting_post_id: postId, officer_id: officerId, status}, options);
        } catch (error) {
            const code = String(error?.code || '');
            const message = String(error?.message || '');
            const duplicated = code === 'ER_DUP_ENTRY' || code === 'SQLITE_CONSTRAINT_UNIQUE' || message.includes('UNIQUE constraint failed');
            if (!duplicated) {
                throw error;
            }
            await update();
        }
    }
});

const parseRoles = (value) => {
    try {
        const parsed = JSON.parse(String(value || '[]'));
        return Array.isArray(parsed) ? parsed.filter(role => typeof role === 'string') : [];
    } catch (error) {
        return String(value || '').split(/[,、]/).map(role => role.trim()).filter(Boolean);
    }
};

const JichitaiEventShift = ghostBookshelf.Model.extend({
    tableName: 'jichitai_event_shifts',
    defaults() {
        return {note: '', roles: '[]', assignees: '[]', is_public: false};
    }
}, {
    permittedAttributes: ['id', 'event_post_id', 'date', 'start_time', 'end_time', 'title', 'note', 'roles', 'assignees', 'is_public', 'created_at', 'updated_at'],

    /** 机の一覧（行事 1 本。時刻の順）。roles と assignees は配列にする。 */
    async listForEvent(postId) {
        const rows = await ghostBookshelf.knex('jichitai_event_shifts')
            .select('id', 'event_post_id', 'date', 'start_time', 'end_time', 'title', 'note', 'roles', 'assignees', 'is_public')
            .where('event_post_id', postId)
            .orderBy([{column: 'start_time', order: 'asc'}, {column: 'created_at', order: 'asc'}]);
        return rows.map(row => ({
            ...row,
            roles: parseRoles(row.roles),
            assignees: parseRoles(row.assignees),
            is_public: Boolean(row.is_public)
        }));
    },

    /**
     * 公開の口（is_public の行だけ）。**note（メモ）は返さない**（机の自由記述に氏名が入り得るため。
     * 公開してよい文は title に書く）。**assignees（担当者の名前）は返す**（2026-12-06 の決定:
     * 当日表は名前も出す。名前を出したくない行は公開の印を付けない）。
     */
    async listPublicForEvent(postId) {
        const rows = await ghostBookshelf.knex('jichitai_event_shifts')
            .select('id', 'date', 'start_time', 'end_time', 'title', 'roles', 'assignees')
            .where('event_post_id', postId)
            .andWhere('is_public', true)
            .orderBy([{column: 'start_time', order: 'asc'}, {column: 'created_at', order: 'asc'}]);
        return rows.map(row => ({...row, roles: parseRoles(row.roles), assignees: parseRoles(row.assignees)}));
    }
});

module.exports = {
    JichitaiEventShift: ghostBookshelf.model('JichitaiEventShift', JichitaiEventShift),
    JichitaiScheduleEntry: ghostBookshelf.model('JichitaiScheduleEntry', JichitaiScheduleEntry),
    JichitaiTodo: ghostBookshelf.model('JichitaiTodo', JichitaiTodo),
    JichitaiMeetingAttendance: ghostBookshelf.model('JichitaiMeetingAttendance', JichitaiMeetingAttendance)
};
