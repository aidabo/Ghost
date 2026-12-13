const {addTable} = require('../../utils');

// 思い出アルバムの印刷の依頼（front docs/planning/memory-album-plan.md §8・PR 5）。
// 欄は schema.js の social_album_print_orders と同じ（新しいデータベースは schema.js から作られる）。
// 索引は schema の index（自動の名前）だけ（init の after.js には足さない）。
module.exports = addTable('social_album_print_orders', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    album_id: {type: 'string', maxlength: 24, nullable: false, index: true},
    album_title: {type: 'string', maxlength: 191, nullable: false},
    requester_id: {type: 'string', maxlength: 24, nullable: false, index: true},
    pdf_key: {type: 'string', maxlength: 500, nullable: true},
    recipient_name: {type: 'string', maxlength: 191, nullable: true},
    postal_code: {type: 'string', maxlength: 16, nullable: true},
    address: {type: 'string', maxlength: 500, nullable: true},
    phone: {type: 'string', maxlength: 32, nullable: true},
    copies: {type: 'integer', nullable: false, unsigned: true, defaultTo: 1},
    status: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'received', index: true},
    locale: {type: 'string', maxlength: 8, nullable: true},
    finished_at: {type: 'dateTime', nullable: true},
    address_deleted_at: {type: 'dateTime', nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false}
});
