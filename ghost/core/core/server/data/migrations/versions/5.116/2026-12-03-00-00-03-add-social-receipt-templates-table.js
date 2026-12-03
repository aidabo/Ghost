const {addTable} = require('../../utils');

// 顧客のひな型 Excel の対応表（計画 4.3・段階 4b）。1 テナント 1 行（singleton の UNIQUE）。
// ひな型の本体（xlsx）は gallery に置き、template_asset_id で指す（DB にバイナリを入れない）。
module.exports = addTable('social_receipt_templates', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    singleton: {type: 'integer', nullable: false, defaultTo: 1},
    format_json: {type: 'text', maxlength: 1000000, fieldtype: 'medium', nullable: false},
    template_asset_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_media_assets.id', setNullDelete: true},
    updated_by_user_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'users.id', setNullDelete: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@UNIQUE_CONSTRAINTS@@': [
        ['singleton']
    ]
});
