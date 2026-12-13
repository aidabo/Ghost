const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

// 思い出アルバムの PDF のジョブ。口は api/endpoints/social-ai-album-jobs.js（worker）と
// api/endpoints/social-photo-albums.js（画面: 作る・状態・PDF を開く前の確かめ）。
const SocialAiAlbumJob = ghostBookshelf.Model.extend({
    tableName: 'social_ai_album_jobs',

    defaults() {
        return {
            id: ObjectId().toHexString(),
            action: 'render',
            status: 'queued'
        };
    }
});

module.exports = {
    SocialAiAlbumJob: ghostBookshelf.model('SocialAiAlbumJob', SocialAiAlbumJob)
};
