// 自治会の年間予定（役員向け。計画 15.3）。年変換・議題生成・ToDo・清掃の当番の土台。
// 公開の印 is_public が真の行だけを、公開の口（GET /members/api/jichitai/schedule）が返す。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_schedule_entries', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    fiscal_year: {type: 'integer', nullable: false, unsigned: true},
    date: {type: 'dateTime', nullable: false},
    start_time: {type: 'string', maxlength: 5, nullable: true},
    end_time: {type: 'string', maxlength: 5, nullable: true},
    title: {type: 'string', maxlength: 191, nullable: false},
    kind: {type: 'string', maxlength: 40, nullable: false, defaultTo: ''},
    place: {type: 'string', maxlength: 191, nullable: true},
    note: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
    is_public: {type: 'bool', nullable: false, defaultTo: false},
    post_id: {type: 'string', maxlength: 24, nullable: true},
    created_by: {type: 'string', maxlength: 24, nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@INDEXES@@': [
        [['fiscal_year', 'date'], 'jichitai_schedule_entries_year_date_idx'],
        ['is_public']
    ]
});
