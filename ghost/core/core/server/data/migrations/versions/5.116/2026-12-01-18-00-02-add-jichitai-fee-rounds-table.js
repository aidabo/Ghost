// 会費の回（年 3 回の集金。計画 5.3）。年度・回・名前・1 世帯あたりの金額・期日。
// 同じ年度の同じ回は 1 つ（DB の一意制約）。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_fee_rounds', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    year: {type: 'integer', nullable: false, unsigned: true},
    round: {type: 'integer', nullable: false, unsigned: true},
    name: {type: 'string', maxlength: 191, nullable: false},
    amount: {type: 'integer', nullable: true, unsigned: true},
    due_on: {type: 'dateTime', nullable: true},
    created_by: {type: 'string', maxlength: 24, nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@UNIQUE_CONSTRAINTS@@': [
        ['year', 'round']
    ]
});
