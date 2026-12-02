const {addTable, combineNonTransactionalMigrations} = require('../../utils');

// 自治会の出納帳。計画: receipts-common-plan 10.16（段階 5a）。
// 確定した領収書（social_receipts）を 1 枚ずつ受け取る。receipt_id の一意で二重を防ぐ。
// 金額は確定した領収書の額（税込）を使い、画面からは受け取らない。

// 科目。年度ごとに名前・並び順を持つ（資料の 22 科目が初期値）。
const accounts = addTable('jichitai_ledger_accounts', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    name: {type: 'string', maxlength: 100, nullable: false},
    fiscal_year: {type: 'integer', nullable: false, index: true},
    sort_order: {type: 'integer', nullable: false, defaultTo: 0},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@UNIQUE_CONSTRAINTS@@': [
        ['name', 'fiscal_year']
    ]
});

// 年度の決まり（開始月・前年度繰越）。
const fiscalYears = addTable('jichitai_fiscal_years', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    fiscal_year: {type: 'integer', nullable: false, index: true},
    start_month: {type: 'integer', nullable: false, defaultTo: 4},
    opening_balance: {type: 'integer', nullable: false, defaultTo: 0},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@UNIQUE_CONSTRAINTS@@': [
        ['fiscal_year']
    ]
});

// 出納帳の 1 行。収入も支出も amount は正で、kind で分ける。
// 訂正は領収書と同じく差し引きの行（負の amount）で行う。
const entries = addTable('jichitai_ledger_entries', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    fiscal_year: {type: 'integer', nullable: false},
    entry_date: {type: 'string', maxlength: 10, nullable: false, index: true},
    // expense（支出）| income（収入）。
    kind: {type: 'string', maxlength: 16, nullable: false},
    // 科目を消しても行は残す（会計の証拠）。account_id は null になる。
    account_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'jichitai_ledger_accounts.id', setNullDelete: true},
    // 行事（花火大会・盆踊りなど）。任意。
    event: {type: 'string', maxlength: 100, nullable: true},
    amount: {type: 'integer', nullable: false},
    memo: {type: 'string', maxlength: 500, nullable: true},
    // 渡した領収書。一意で、同じ領収書を二重に渡さない。
    // 領収書を消しても出納帳の行は残す（receipt_id は null になる）。
    receipt_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_receipts.id', setNullDelete: true},
    // receipt（領収書から）| manual（手で入れた）。
    source: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'manual'},
    // 退職などで人が消えても行は残す。created_by は null になる。
    created_by: {type: 'string', maxlength: 24, nullable: true, references: 'users.id', setNullDelete: true},
    updated_by: {type: 'string', maxlength: 24, nullable: false},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@INDEXES@@': [
        ['fiscal_year', 'entry_date'],
        ['account_id', 'entry_date'],
        ['event', 'entry_date']
    ],
    '@@UNIQUE_CONSTRAINTS@@': [
        ['receipt_id']
    ]
});

module.exports = combineNonTransactionalMigrations(accounts, fiscalYears, entries);
