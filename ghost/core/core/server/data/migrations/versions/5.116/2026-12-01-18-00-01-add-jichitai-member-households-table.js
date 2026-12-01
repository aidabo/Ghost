// 会員と世帯の結び（1 世帯に複数の会員。1 人は 1 世帯。計画 5.5）。
// 会員・世帯を消したら行も消える（cascadeDelete）。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_member_households', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    member_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'members.id', cascadeDelete: true},
    household_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'jichitai_households.id', cascadeDelete: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@UNIQUE_CONSTRAINTS@@': [
        ['member_id']
    ]
});
