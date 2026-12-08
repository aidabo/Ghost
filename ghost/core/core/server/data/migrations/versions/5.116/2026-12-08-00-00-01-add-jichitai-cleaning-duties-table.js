// 自治会の清掃の当番の表（docs/planning/jichitai-budget-cleaning-plan.md §2.1）。
// 日付 × 班 で 1 行。年間予定（jichitai_schedule_entries）の「自治会館清掃」とは別に持つ。
// 氏名・連絡先は持たない（班の名前だけ）。公開しない。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_cleaning_duties', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    fiscal_year: {type: 'integer', nullable: false, index: true},
    // 清掃の日（'YYYY-MM-DD'。出納帳の entry_date と同じく文字で持つ）。
    date: {type: 'string', maxlength: 10, nullable: false, index: true},
    band_name: {type: 'string', maxlength: 191, nullable: false},
    note: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
    created_by: {type: 'string', maxlength: 24, nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@INDEXES@@': [
        ['fiscal_year', 'date']
    ],
    '@@UNIQUE_CONSTRAINTS@@': [
        ['date', 'band_name']
    ]
});
