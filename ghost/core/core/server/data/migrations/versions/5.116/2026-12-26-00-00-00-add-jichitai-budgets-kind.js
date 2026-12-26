const {createAddColumnMigration} = require('../../utils');

// jichitai_budgets.kind（支出 expense か収入 income か）。決算報告で収入の部（自治会費・助成金など）にも
// 予算を立てるため。今ある行はみな支出（これまでの予算対比は支出だけを数えていた）。
module.exports = createAddColumnMigration('jichitai_budgets', 'kind', {
    type: 'string',
    maxlength: 16,
    nullable: false,
    defaultTo: 'expense'
});
