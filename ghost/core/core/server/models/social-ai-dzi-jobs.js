const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');
const errors = require('@tryghost/errors');
const models = require('./index');

const SocialAiDziJob = ghostBookshelf.Model.extend({
    tableName: 'social_ai_dzi_jobs',

    defaults() {
        return {
            id: ObjectId().toHexString(),
            status: 'queued',
            progress: 0,
            // New jobs are private until an authorized user explicitly
            // publishes the completed DZI edition.
            is_public: false
        };
    },

    // claim の鍵は claim の応答だけで渡す。アルバムの DZI は worker id も出さない（memory-album-plan §13）
    toJSON(unfilteredOptions) {
        const attrs = ghostBookshelf.Model.prototype.toJSON.call(this, unfilteredOptions);
        delete attrs.claim_token;
        if (attrs.album_id) {
            attrs.claim_worker_id = null;
        }
        return attrs;
    },

    user() {
        return this.belongsTo('User', 'user_id');
    },

    group() {
        return this.belongsTo('SocialGroup', 'group_id');
    },

    initialize() {
        // @ts-ignore
        ghostBookshelf.Model.prototype.initialize.call(this);
        this.on('saving', this.validateFields);
    },

    async validateFields(model) {
        const userId = String(model.get('user_id') || '').trim();
        const sourcePath = String(model.get('source_path') || '').trim();
        const publicationName = String(model.get('publication_name') || '').trim();
        const edition = String(model.get('edition') || '').trim();

        if (!sourcePath) {
            throw new errors.ValidationError({message: 'source_path is required.'});
        }

        if (!publicationName) {
            throw new errors.ValidationError({message: 'publication_name is required.'});
        }

        if (!edition) {
            throw new errors.ValidationError({message: 'edition is required.'});
        }

        if (userId) {
            // @ts-ignore
            const user = await models.User.findOne({id: userId});
            if (!user) {
                throw new errors.ValidationError({message: `User ${userId} does not exist.`});
            }
        }

        const groupId = String(model.get('group_id') || '').trim();
        if (groupId) {
            // @ts-ignore
            const group = await models.SocialGroup.findOne({id: groupId});
            if (!group) {
                throw new errors.ValidationError({message: `Group ${groupId} does not exist.`});
            }
        }
    }
});

module.exports = {
    SocialAiDziJob: ghostBookshelf.model('SocialAiDziJob', SocialAiDziJob)
};
