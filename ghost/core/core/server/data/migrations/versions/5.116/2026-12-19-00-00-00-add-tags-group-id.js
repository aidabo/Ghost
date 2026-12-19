// イベントのタグの見られる範囲: tags.group_id（social_groups.id。null＝公開）。
// jibunsee-react docs/planning/event-group-plan.md の G1。新しい DB は schema.js から作られるので、ここは今ある DB だけ（欄があれば何もしない）
const {createAddColumnMigration} = require('../../utils');

module.exports = createAddColumnMigration('tags', 'group_id', {
    type: 'string',
    maxlength: 24,
    nullable: true,
    index: true
});
