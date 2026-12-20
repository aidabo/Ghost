// 会費の支払い（世帯 × 回。計画 5.3・5.4）。
// お金は下書きと確定を分ける。確定した行は消さず、訂正は **金額が負の取り消しの行**（reversal）で表す
// （reversal_of が元の行を指す。元の行は confirmed のまま残し、reversed_at を立てる）。
// 班は任意（band_name は NULL 可。計画 7 章）。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_fee_payments', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    // 回を消しても支払いの行は消さない（確定した行は消さない。計画 5.4）
    round_id: {type: 'string', maxlength: 24, nullable: false, references: 'jichitai_fee_rounds.id'},
    household_id: {type: 'string', maxlength: 24, nullable: false, references: 'jichitai_households.id'},
    amount: {type: 'integer', nullable: true},
    method: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'cash'},
    paid_on: {type: 'dateTime', nullable: true},
    band_name: {type: 'string', maxlength: 191, nullable: true},
    memo: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
    status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'draft'},
    // 取り消しの元の行（同じ表の id）。自己参照の外部キーは作らない（表を作る途中の DB で作れないため）
    reversal_of: {type: 'string', maxlength: 24, nullable: true},
    reversed_at: {type: 'dateTime', nullable: true},
    created_by_kind: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'staff'},
    created_by_id: {type: 'string', maxlength: 24, nullable: true},
    confirmed_by_kind: {type: 'string', maxlength: 20, nullable: true},
    confirmed_by_id: {type: 'string', maxlength: 24, nullable: true},
    confirmed_at: {type: 'dateTime', nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@INDEXES@@': [
        [['round_id', 'status'], 'jichitai_fee_payments_round_status_idx'],
        ['household_id']
    ]
});
