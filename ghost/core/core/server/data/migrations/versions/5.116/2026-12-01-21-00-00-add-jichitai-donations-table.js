// 自治会の花代（寄付。計画 15.3）。金額別の一覧と札を印刷する。
// 公開の印 is_public が真の行だけ、公開の口（GET /members/api/jichitai/donations）が
// 金額・種類・行事だけを返す（**寄付者名は未決 19 が決まるまで返さない**）。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_donations', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    event: {type: 'string', maxlength: 191, nullable: false, defaultTo: ''},
    donor_name: {type: 'string', maxlength: 191, nullable: false, defaultTo: ''},
    amount: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
    kind: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'cash'},
    item: {type: 'string', maxlength: 191, nullable: true},
    note: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
    is_public: {type: 'bool', nullable: false, defaultTo: false},
    received_on: {type: 'dateTime', nullable: true},
    created_by: {type: 'string', maxlength: 24, nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@INDEXES@@': [
        ['event'],
        ['is_public']
    ]
});
