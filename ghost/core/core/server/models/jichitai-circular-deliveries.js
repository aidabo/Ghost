// 自治会: 回覧の既読（会員ごとに 1 行）。
// 世帯・班・住所・名前は持たない（個人情報を最小にする。docs/planning/jichitai-tenant-plan.md 5.5）。
// 一意は (post_id, member_id)。API 側で「既にあれば何もしない」を守る。
const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

const JichitaiCircularDelivery = ghostBookshelf.Model.extend({
    tableName: 'jichitai_circular_deliveries',

    defaults() {
        return {
            id: ObjectId().toHexString()
        };
    }
}, {
    permittedAttributes: [
        'id', 'post_id', 'member_id', 'read_at', 'created_at'
    ]
});

module.exports = {
    JichitaiCircularDelivery: ghostBookshelf.model('JichitaiCircularDelivery', JichitaiCircularDelivery)
};
