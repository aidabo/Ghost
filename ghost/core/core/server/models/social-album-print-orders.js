const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

// 思い出アルバムの印刷の依頼。API は api/endpoints/social-album-print-orders.js（knex で読み書きする）。
const SocialAlbumPrintOrder = ghostBookshelf.Model.extend({
    tableName: 'social_album_print_orders',

    defaults() {
        return {
            id: ObjectId().toHexString(),
            copies: 1,
            status: 'received'
        };
    }
});

module.exports = {
    SocialAlbumPrintOrder: ghostBookshelf.model('SocialAlbumPrintOrder', SocialAlbumPrintOrder)
};
