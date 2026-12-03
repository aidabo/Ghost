const createLedgerController = require('./utils/ledger-controller');

// 自治会の出納帳の口。計画: receipts-common-plan 10.16（段階 5a）。
// 中身は全テナント共通の factory（utils/ledger-controller）で、ここでは表の名前だけを差し替える。
// 段階 5d-1 で social_ledger_* を足した。この口は今までどおり動かす（旧名は残す）。
module.exports = createLedgerController({
    tables: {
        accounts: 'jichitai_ledger_accounts',
        entries: 'jichitai_ledger_entries',
        years: 'jichitai_fiscal_years'
    },
    docName: 'jichitailedger'
});
