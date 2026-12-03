const {dropTables} = require('../../utils');

// 出納帳を全テナント共通の social_ledger_* に移したあとの後片付け（5d-3）。
// 旧 jichitai_ledger_* は 5d-1 で social_ledger_* に複写済みで、どの口も使っていない。
// 新しい DB は schema.js から作られるので、この migration は既存の DB だけを片付ける。
module.exports = dropTables([
    'jichitai_ledger_entries',
    'jichitai_ledger_accounts',
    'jichitai_fiscal_years'
]);
