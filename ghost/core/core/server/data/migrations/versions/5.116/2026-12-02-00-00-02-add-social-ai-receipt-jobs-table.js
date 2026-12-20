const {addTable} = require('../../utils');

// 領収書のまとめ読み（ジョブ）。計画: receipts-common-plan 10.14（段階 2）。
// 1 行 = 1 回のまとめ読み。読む行は receipt_ids（20 枚まで）。
// 領収書の状態（social_receipts.status）は今までどおり extract が決め、
// この表は「まだ読んでいる途中」を画面に出すためだけに使う。
module.exports = addTable('social_ai_receipt_jobs', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    // queued → running → completed / failed。取り消しは queued だけ cancelled。
    status: {type: 'string', maxlength: 32, nullable: false, defaultTo: 'queued', index: true},
    // 読む social_receipts.id の配列（JSON の文字列。20 枚まで）。
    receipt_ids: {type: 'text', maxlength: 1000000, nullable: false},
    total: {type: 'integer', nullable: false, defaultTo: 0},
    done: {type: 'integer', nullable: false, defaultTo: 0},
    needs_review: {type: 'integer', nullable: false, defaultTo: 0},
    failed: {type: 'integer', nullable: false, defaultTo: 0},
    // 読めなかった理由の種類だけ（vision / timeout / fetch / unknown）。
    error: {type: 'string', maxlength: 50, nullable: true},
    // 枚ごとの結果（JSON の文字列。10.5 の extract と同じ形）。
    result: {type: 'text', maxlength: 1000000, nullable: true},
    // 退職などで人が消えてもジョブの記録は残す。user_id は null になる。
    user_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'users.id', setNullDelete: true},
    updated_by: {type: 'string', maxlength: 24, nullable: false},
    // そのジョブを持っている worker（fencing）。取り直したら上書きする。
    claim_worker_id: {type: 'string', maxlength: 100, nullable: true},
    claim_expires_at: {type: 'dateTime', nullable: true},
    started_at: {type: 'dateTime', nullable: true},
    finished_at: {type: 'dateTime', nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@INDEXES@@': [
        ['status', 'created_at'],
        ['user_id', 'created_at']
    ]
});
