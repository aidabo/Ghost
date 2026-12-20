const createLedgerController = require('./utils/ledger-controller');

// 出納帳（全テナント共通）。計画: receipts-common-plan 10.17（段階 5d-1）。
// 自治会専用だった jichitai_* の表・口を共通の social_* へ広げたもの。
// 中身は自治会と同じ factory（utils/ledger-controller）。表の名前だけが違う。
module.exports = createLedgerController({
    tables: {
        accounts: 'social_ledger_accounts',
        entries: 'social_ledger_entries',
        years: 'social_ledger_fiscal_years'
    },
    docName: 'socialledger'
});
