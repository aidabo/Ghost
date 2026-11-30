const {addTable} = require('../../utils');

module.exports = addTable('jichitai_circular_deliveries', {
    id: {type: 'string', maxlength: 24, nullable: false, primary: true},
    post_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'posts.id', cascadeDelete: true},
    member_id: {type: 'string', maxlength: 24, nullable: false, index: true, references: 'members.id', cascadeDelete: true},
    read_at: {type: 'dateTime', nullable: false},
    created_at: {type: 'dateTime', nullable: false},
    '@@UNIQUE_CONSTRAINTS@@': [
        ['post_id', 'member_id']
    ]
});
