// 理事会の出欠（計画 15.3。レジュメの本文は Post、表は出欠だけ）。
// 理事会の Post を消したら行も消える。役員を消したら行も消える（cascadeDelete）。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_meeting_attendance', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    meeting_post_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'posts.id', cascadeDelete: true},
    officer_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'jichitai_officers.id', cascadeDelete: true},
    status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'absent'},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@UNIQUE_CONSTRAINTS@@': [
        ['meeting_post_id', 'officer_id']
    ]
});
