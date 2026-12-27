// 自治会の総会資料のモデル（総会 1 件と、その章立て）。役員だけ。公開しない。
//
// - JichitaiGeneralMeeting: 年度ごとの総会（第 59 回など）。一覧は新しい年度から
// - JichitaiMeetingSection: 章。本文は Ghost の Post に持ち post_id で指す（並びは sort_order、同じなら作った順）。総会を消すと章も消す（1 つのトランザクション）
const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

const withId = () => ({id: ObjectId().toHexString()});
const MEETING_COLUMNS = ['id', 'fiscal_year', 'number', 'title', 'held_on', 'created_by', 'created_at', 'updated_at'];
const SECTION_COLUMNS = [
    'id', 'meeting_id', 'sort_order', 'title', 'kind', 'department', 'status', 'post_id',
    'source_key', 'source_file', 'imported_at', 'created_by', 'created_at', 'updated_at'
];

const sectionsQuery = (knex, meetingId) => knex('jichitai_meeting_sections')
    .select(SECTION_COLUMNS)
    .where('meeting_id', meetingId)
    .orderBy([{column: 'sort_order', order: 'asc'}, {column: 'created_at', order: 'asc'}, {column: 'id', order: 'asc'}]);

const JichitaiGeneralMeeting = ghostBookshelf.Model.extend({
    tableName: 'jichitai_general_meetings',
    defaults() {
        return {...withId(), number: null, held_on: null};
    }
}, {
    permittedAttributes: MEETING_COLUMNS,

    /** 一覧（新しい年度から。同じ年度なら回の大きい方から）。 */
    async list() {
        return await ghostBookshelf.knex('jichitai_general_meetings')
            .select(MEETING_COLUMNS)
            .orderBy([{column: 'fiscal_year', order: 'desc'}, {column: 'number', order: 'desc'}, {column: 'created_at', order: 'desc'}]);
    },

    /**
     * 総会と、その章を一度に消す。
     * @returns {Promise<boolean>} 消したか（無ければ false）
     */
    async destroyWithSections(id) {
        return await ghostBookshelf.knex.transaction(async (trx) => {
            const existing = await trx('jichitai_general_meetings').where('id', id).first('id');
            if (!existing) {
                return false;
            }
            await trx('jichitai_meeting_sections').where('meeting_id', id).del();
            await trx('jichitai_general_meetings').where('id', id).del();
            return true;
        });
    }
});

const JichitaiMeetingSection = ghostBookshelf.Model.extend({
    tableName: 'jichitai_meeting_sections',
    defaults() {
        return {...withId(), sort_order: 0, status: 'draft', department: null, post_id: null, source_key: null, source_file: null, imported_at: null};
    }
}, {
    permittedAttributes: SECTION_COLUMNS,

    /** 総会の章（sort_order、作った順）。 */
    async listFor(meetingId) {
        return await sectionsQuery(ghostBookshelf.knex, meetingId);
    },

    /** 次の並び（いちばん大きい sort_order + 1。章が無ければ 1）。 */
    async nextSortOrder(meetingId) {
        const row = await ghostBookshelf.knex('jichitai_meeting_sections').where('meeting_id', meetingId).max('sort_order as max').first();
        const max = Number(row?.max);
        return Number.isFinite(max) && row?.max !== null ? max + 1 : 1;
    },

    /**
     * 並べ替え。ids はその総会の章の id を**全部・重ならず**に。合わなければ null（何も変えない）。
     * sort_order は 1 から振り直す。
     * @returns {Promise<Array|null>}
     */
    async reorder(meetingId, ids) {
        return await ghostBookshelf.knex.transaction(async (trx) => {
            const current = (await trx('jichitai_meeting_sections').where('meeting_id', meetingId).select('id')).map(row => row.id);
            const wanted = new Set(ids);
            if (wanted.size !== ids.length || ids.length !== current.length || current.some(id => !wanted.has(id))) {
                return null;
            }
            const now = new Date();
            for (const [index, id] of ids.entries()) {
                await trx('jichitai_meeting_sections').where({id, meeting_id: meetingId}).update({sort_order: index + 1, updated_at: now});
            }
            return await sectionsQuery(trx, meetingId);
        });
    }
});

module.exports = {
    JichitaiGeneralMeeting: ghostBookshelf.model('JichitaiGeneralMeeting', JichitaiGeneralMeeting),
    JichitaiMeetingSection: ghostBookshelf.model('JichitaiMeetingSection', JichitaiMeetingSection)
};
