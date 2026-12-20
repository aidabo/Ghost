// 自治会の予算（行事別）の表（docs/planning/jichitai-budget-cleaning-plan.md §1.1）。
// 予算は 年度 × 科目 × 行事 で 1 行。event の '' は通年（NULL にしない: 一意を DB で守るため）。
// 実績は持たない（social_ledger_entries から数える）。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_budgets', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    fiscal_year: {type: 'integer', nullable: false, index: true},
    category: {type: 'string', maxlength: 191, nullable: false},
    event: {type: 'string', maxlength: 191, nullable: false, defaultTo: ''},
    amount: {type: 'integer', unsigned: true, nullable: false, defaultTo: 0},
    note: {type: 'string', maxlength: 1000, nullable: false, defaultTo: ''},
    created_by: {type: 'string', maxlength: 24, nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@INDEXES@@': [
        ['fiscal_year', 'category'],
        ['fiscal_year', 'event']
    ],
    '@@UNIQUE_CONSTRAINTS@@': [
        ['fiscal_year', 'category', 'event']
    ]
});
