// 自治会の世帯（識別だけ。住所・連絡先・支払区分は持たない。計画 5.3・5.5）。
// 会費の支払い・会員との結び（jichitai_member_households）の土台。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_households', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    name: {type: 'string', maxlength: 191, nullable: false},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@UNIQUE_CONSTRAINTS@@': [
        ['name']
    ]
});
