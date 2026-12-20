const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

// 領収書のまとめ読み（ジョブ）。表と口は api/endpoints/social-ai-receipt-jobs.js。
// 1 行 = 1 回のまとめ読みで、読む行は receipt_ids（social_receipts.id。20 枚まで）。
// 領収書の状態（social_receipts.status）は extract が決め、この表は途中の進み具合を持つ。
const SocialAiReceiptJob = ghostBookshelf.Model.extend({
    tableName: 'social_ai_receipt_jobs',

    defaults() {
        return {
            id: ObjectId().toHexString(),
            status: 'queued'
        };
    },

    user() {
        return this.belongsTo('User', 'user_id');
    }
});

module.exports = {
    SocialAiReceiptJob: ghostBookshelf.model('SocialAiReceiptJob', SocialAiReceiptJob)
};
