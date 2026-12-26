// 自治会の主要財産・主要備品の表（監査資料の「財産報告」）。年度をまたいで持つ一覧。
// 取得年月・数量は原本どおり文字。処分したら disposed_on を入れる（行は消さない）。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_assets', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    kind: {type: 'string', maxlength: 16, nullable: false},
    sort_order: {type: 'integer', nullable: false, defaultTo: 0},
    acquired: {type: 'string', maxlength: 64, nullable: false, defaultTo: ''},
    name: {type: 'string', maxlength: 191, nullable: false},
    quantity: {type: 'string', maxlength: 64, nullable: false, defaultTo: ''},
    note: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
    disposed_on: {type: 'string', maxlength: 10, nullable: true},
    created_by: {type: 'string', maxlength: 24, nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@INDEXES@@': [
        ['kind', 'sort_order']
    ]
});
