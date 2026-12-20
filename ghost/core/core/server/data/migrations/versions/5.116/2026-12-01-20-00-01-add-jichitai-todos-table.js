// 自治会の ToDo（計画 15.3）。出た理事会の Post を持てる（meeting_post_id）。
const {addTable} = require('../../utils');

module.exports = addTable('jichitai_todos', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    title: {type: 'string', maxlength: 191, nullable: false},
    assignee: {type: 'string', maxlength: 191, nullable: false, defaultTo: ''},
    due_on: {type: 'dateTime', nullable: true},
    status: {type: 'string', maxlength: 20, nullable: false, defaultTo: 'open'},
    done_at: {type: 'dateTime', nullable: true},
    meeting_post_id: {type: 'string', maxlength: 24, nullable: true},
    created_by: {type: 'string', maxlength: 24, nullable: true},
    created_at: {type: 'dateTime', nullable: false},
    updated_at: {type: 'dateTime', nullable: false},
    '@@INDEXES@@': [
        ['status'],
        ['due_on']
    ]
});
