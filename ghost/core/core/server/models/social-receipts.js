const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

// 領収書（システム共通）。1 行 = 1 枚。API は api/endpoints/social-receipts.js。
// 画像は gallery（SocialMediaAsset）、撮った人は User。
const SocialReceipt = ghostBookshelf.Model.extend({
    tableName: 'social_receipts',

    defaults() {
        return {
            id: ObjectId().toHexString(),
            status: 'uploaded',
            source: 'ai'
        };
    },

    user() {
        return this.belongsTo('User', 'created_by_user_id');
    },

    asset() {
        return this.belongsTo('SocialMediaAsset', 'asset_id');
    }
});

module.exports = {
    SocialReceipt: ghostBookshelf.model('SocialReceipt', SocialReceipt)
};
