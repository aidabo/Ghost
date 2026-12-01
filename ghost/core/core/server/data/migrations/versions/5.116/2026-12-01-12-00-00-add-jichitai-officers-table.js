// 自治会の役員の名簿（表示のためだけ。権限の判定には使わない。2026-12-01 決定）。
//
// 電話（tel）は**この表にだけ**置く（サイト設定 my_config は Content API の公開の settings に
// 出るため、電話を置くと未ログインでも読めてしまう）。読者面に返すのは、
// tel_consent（本人が会員・役員への開示に同意した）行だけ。メモ（note）は机の管理用で、
// 読者面には返さない（4.1・4.2・13.5・未決 21）。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_officers', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    role: {type: 'string', maxlength: 191, nullable: false, defaultTo: ''},
    name: {type: 'string', maxlength: 191, nullable: false},
    tel: {type: 'string', maxlength: 191, nullable: false, defaultTo: ''},
    tel_consent: {type: 'bool', nullable: false, defaultTo: false},
    note: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
    // 任期（「2026年度」「2026-04〜2027-03」などの自由な文字。名簿の表示のためだけ）
    term: {type: 'string', maxlength: 191, nullable: false, defaultTo: ''},
    sort_order: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false}
});
