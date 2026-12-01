// 夏祭りなど行事の当日表（時刻 × 何を × 役割。計画 15.3「タイムテーブル」）。
// 行事の Post 1 本に複数の行。公開の印 is_public の行だけを公開の口が返す（氏名は持たない。役割だけ）。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_event_shifts', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    event_post_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'posts.id', cascadeDelete: true},
    date: {type: 'dateTime', nullable: true},
    start_time: {type: 'string', maxlength: 5, nullable: false},
    end_time: {type: 'string', maxlength: 5, nullable: true},
    title: {type: 'string', maxlength: 191, nullable: false},
    note: {type: 'string', maxlength: 500, nullable: false, defaultTo: ''},
    roles: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
    is_public: {type: 'bool', nullable: false, defaultTo: false},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@INDEXES@@': [
        ['event_post_id', 'is_public']
    ]
});
