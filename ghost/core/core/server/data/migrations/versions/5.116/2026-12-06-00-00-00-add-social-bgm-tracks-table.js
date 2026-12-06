const {addTable} = require('../../utils');

// 図解動画の BGM（テナント共通）の曲の情報。曲は social_media_assets の行（owner_scope 'bgm'）。
// 計画: front docs/planning/explainer-bgm-assets-plan.md。asset_id の UNIQUE は schema の unique（自動の名前）だけ
// （init の after.js には足さない。decisions 34）。
module.exports = addTable('social_bgm_tracks', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    asset_id: {type: 'string', maxlength: 24, nullable: false, unique: true, references: 'social_media_assets.id', cascadeDelete: true},
    title: {type: 'string', maxlength: 191, nullable: true},
    author: {type: 'string', maxlength: 191, nullable: true},
    source_url: {type: 'string', maxlength: 2000, nullable: true},
    license: {type: 'string', maxlength: 2000, nullable: true},
    credit_required: {type: 'boolean', nullable: true},
    checked_at: {type: 'string', maxlength: 10, nullable: true},
    seconds: {type: 'float', nullable: true},
    lufs: {type: 'float', nullable: true},
    created_by: {type: 'string', maxlength: 24, nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: true}
});
