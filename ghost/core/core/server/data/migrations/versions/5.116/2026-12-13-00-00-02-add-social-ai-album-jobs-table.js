const {addTable} = require('../../utils');

// 思い出アルバムの PDF のジョブ（front docs/planning/memory-album-plan.md §7 のやり方 B・PR 4）。
// 欄は schema.js の social_ai_album_jobs と同じ（新しいデータベースは schema.js から作られる）。
module.exports = addTable('social_ai_album_jobs', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    album_id: {type: 'string', maxlength: 24, nullable: false, index: true},
    user_id: {type: 'string', maxlength: 24, nullable: true, index: true},
    action: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'render'},
    status: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'queued', index: true},
    paper: {type: 'string', maxlength: 32, nullable: true},
    locale: {type: 'string', maxlength: 8, nullable: true},
    post_ids: {type: 'text', maxlength: 65535, nullable: true},
    progress: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
    pdf_key: {type: 'string', maxlength: 500, nullable: true},
    page_count: {type: 'integer', nullable: true, unsigned: true},
    error: {type: 'string', maxlength: 64, nullable: true},
    attempts: {type: 'integer', nullable: false, unsigned: true, defaultTo: 0},
    access_key_hash: {type: 'string', maxlength: 64, nullable: true, index: true},
    access_key_expires_at: {type: 'dateTime', nullable: true},
    claim_worker_id: {type: 'string', maxlength: 100, nullable: true},
    claim_expires_at: {type: 'dateTime', nullable: true},
    started_at: {type: 'dateTime', nullable: true},
    finished_at: {type: 'dateTime', nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false}
});
