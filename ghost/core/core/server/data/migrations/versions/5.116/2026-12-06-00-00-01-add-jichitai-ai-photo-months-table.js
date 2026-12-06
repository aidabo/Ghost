// AI で読んだ写真の枚数（月ごとの合計。費用の歯止め）。1 行 = 1 か月（JST の YYYY-MM）。
// 上限との突き合わせと加算は 1 つの UPDATE で行う（同時に読んでも上限を超えにくい）。
// 上限の数は Host の環境変数 AI_PHOTO_MONTHLY_LIMIT（0 は無制限）。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_ai_photo_months', {
    month: {type: 'string', maxlength: 7, nullable: false, primary: true},
    used: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
    updated_at: {type: 'dateTime', nullable: false}
});
