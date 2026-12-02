const {addTable} = require('../../utils');

// 領収書（システム共通）。計画: docs の receipts-common-plan（11-business / 01-ghost-front の docs）。
// 1 行 = 1 枚。画像は gallery（social_media_assets）の行で、asset_id は一意
// （同じ画像を送り直しても行を増やさない）。年度は project ではなく doc_date で絞る。
// 確定した行は上書きしない（訂正は reversal_of の行）。
module.exports = addTable('social_receipts', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    // 画像を消しても確定した行は残す（会計の証拠）。asset_id は null になる。
    asset_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_media_assets.id', setNullDelete: true},
    // 「領収書」project（テナントに 1 つ。年度では分けない）。gallery と同じく平の索引。
    project_id: {type: 'string', maxlength: 24, nullable: true, index: true},
    // uploaded → extracted → needs_review → draft → confirmed / discarded。
    // 訂正は confirmed の行を残したまま、reversal の行を足す（reversal_of）。
    status: {type: 'string', maxlength: 32, nullable: false, defaultTo: 'uploaded', index: true},
    doc_date: {type: 'string', maxlength: 10, nullable: true, index: true},
    payee: {type: 'string', maxlength: 500, nullable: true},
    amount: {type: 'integer', nullable: true},
    tax_amount: {type: 'integer', nullable: true},
    // 10 / 8 / null（なし）。読み取れない税は needs_review。
    tax_kind: {type: 'string', maxlength: 16, nullable: true},
    // true = 内税・false = 外税・null = 不明。
    tax_inclusive: {type: 'boolean', nullable: true},
    // 顧客の科目表の id（自治会は jichitai_ledger_accounts の id）。
    category: {type: 'string', maxlength: 24, nullable: true, index: true},
    memo: {type: 'string', maxlength: 1000, nullable: true},
    confidence: {type: 'float', nullable: true},
    // 読めなかった理由の種類だけ（vision / timeout / fetch）。金額・支払先・URL は入れない。
    extract_error: {type: 'string', maxlength: 32, nullable: true},
    // AI が返した元の JSON（あとから見直すため）。個人情報をログに出さないのと同じ扱い。
    raw_json: {type: 'text', maxlength: 1000000, nullable: true},
    source: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'ai'},
    // 退職などで人が消えても領収書は残す。created_by_user_id は null になる。
    created_by_user_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'users.id', setNullDelete: true},
    confirmed_by_kind: {type: 'string', maxlength: 16, nullable: true},
    confirmed_by_id: {type: 'string', maxlength: 24, nullable: true},
    confirmed_at: {type: 'dateTime', nullable: true},
    // 訂正（負の行）が指す元の行。
    reversal_of: {type: 'string', maxlength: 24, nullable: true, index: true},
    reversed_at: {type: 'dateTime', nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@INDEXES@@': [
        ['status', 'doc_date'],
        ['doc_date', 'created_at'],
        ['category', 'doc_date']
    ],
    // 同じ画像で 2 行作らない（送り直しは既存の行を返す）。
    '@@UNIQUE_CONSTRAINTS@@': [
        ['asset_id']
    ]
});
