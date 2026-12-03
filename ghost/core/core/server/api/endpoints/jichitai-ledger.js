const createLedgerController = require('./utils/ledger-controller');

// 自治会の出納帳の口。計画: receipts-common-plan 10.16（段階 5a）。
// 中身は全テナント共通の factory（utils/ledger-controller）で、ここでは表の名前だけを差し替える。
// 段階 5d-1 で social_ledger_* を足した。**この旧 URL も social_ledger_* を読み書きする**
// （旧 jichitai_* 表は 5d-1 の複写元。5d-3 で削除する）。
module.exports = createLedgerController({
    tables: {
        accounts: 'social_ledger_accounts',
        entries: 'social_ledger_entries',
        years: 'social_ledger_fiscal_years'
    },
    docName: 'jichitailedger'
});
