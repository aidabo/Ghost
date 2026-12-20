const {addTable} = require('../../utils');

// 思い出のアルバム（front docs/planning/memory-album-plan.md §8・§9。PR 2）。
// 索引は schema の index（自動の名前）だけ（init の after.js には足さない）。
module.exports = addTable('social_photo_albums', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    owner_id: {type: 'string', maxlength: 24, nullable: false, index: true},
    group_id: {type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_groups.id', cascadeDelete: true},
    event_tag_id: {type: 'string', maxlength: 24, nullable: true, index: true},
    project_id: {type: 'string', maxlength: 24, nullable: true, index: true},
    title: {type: 'string', maxlength: 191, nullable: false},
    kind: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'book'},
    template: {type: 'string', maxlength: 64, nullable: false},
    paper: {type: 'string', maxlength: 32, nullable: false},
    content: {type: 'text', maxlength: 1000000, fieldtype: 'medium', nullable: false},
    pdf_key: {type: 'string', maxlength: 500, nullable: true},
    video_key: {type: 'string', maxlength: 500, nullable: true},
    status: {type: 'string', maxlength: 16, nullable: false, defaultTo: 'draft'},
    event_published: {type: 'boolean', nullable: false, defaultTo: false},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false}
});
