// 自治会の総会資料の表（総会 1 件と、その章立て。章の本文は Post に持つ）。新しい DB は schema.js から作る。
const {combineNonTransactionalMigrations, addTable} = require('../../utils');

module.exports = combineNonTransactionalMigrations(
    addTable('jichitai_general_meetings', {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        fiscal_year: {type: 'integer', nullable: false},
        number: {type: 'integer', nullable: true},
        title: {type: 'string', maxlength: 191, nullable: false},
        held_on: {type: 'string', maxlength: 10, nullable: true},
        created_by: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false},
        '@@UNIQUE_CONSTRAINTS@@': [
            ['fiscal_year']
        ]
    }),
    addTable('jichitai_meeting_sections', {
        id: {type: 'string', maxlength: 24, nullable: false, primary: true},
        meeting_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'jichitai_general_meetings.id', cascadeDelete: true},
        sort_order: {type: 'integer', nullable: false, defaultTo: 0},
        title: {type: 'string', maxlength: 191, nullable: false},
        kind: {type: 'string', maxlength: 20, nullable: false},
        department: {type: 'string', maxlength: 40, nullable: true},
        status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'draft'},
        post_id: {type: 'string', maxlength: 24, nullable: true, index: true},
        source_key: {type: 'string', maxlength: 191, nullable: true},
        source_file: {type: 'string', maxlength: 191, nullable: true},
        imported_at: {type: 'dateTime', nullable: true},
        created_by: {type: 'string', maxlength: 24, nullable: true},
        created_at: {type: 'dateTime', nullable: false},
        updated_at: {type: 'dateTime', nullable: false}
    })
);
