// 会費の入金（銀行への入金。計画 5.3）。回ごとに複数行。手数料は引いて突き合わせる。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_deposits', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    round_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'jichitai_fee_rounds.id', cascadeDelete: true},
    received_on: {type: 'dateTime', nullable: false},
    amount: {type: 'integer', nullable: false, unsigned: true},
    fee: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
    memo: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
    created_by: {type: 'string', maxlength: 24, nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@INDEXES@@': [
        [['round_id', 'received_on'], 'jichitai_deposits_round_received_idx']
    ]
});
