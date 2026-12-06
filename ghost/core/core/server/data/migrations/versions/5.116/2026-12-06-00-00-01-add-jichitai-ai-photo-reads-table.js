// AI で読んだ写真の回数（費用の歯止め）。1 行 = 1 枚。
// 1 か月の上限は Host の環境変数 AI_PHOTO_MONTHLY_LIMIT（0 は無制限）。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_ai_photo_reads', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    kind: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'photo'},
    created_by: {type: 'string', maxlength: 24, nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    '@@INDEXES@@': [
        ['created_at']
    ]
});
