const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

// 思い出のアルバム。API は api/endpoints/social-photo-albums.js。
const SocialPhotoAlbum = ghostBookshelf.Model.extend({
    tableName: 'social_photo_albums',

    defaults() {
        return {
            id: ObjectId().toHexString(),
            kind: 'book',
            status: 'draft',
            event_published: false
        };
    },

    owner() {
        return this.belongsTo('User', 'owner_id');
    },

    group() {
        return this.belongsTo('SocialGroup', 'group_id');
    }
});

module.exports = {
    SocialPhotoAlbum: ghostBookshelf.model('SocialPhotoAlbum', SocialPhotoAlbum)
};
