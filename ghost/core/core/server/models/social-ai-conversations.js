const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');
const errors = require('@tryghost/errors');
const models = require('./index');

const SocialAiConversation = ghostBookshelf.Model.extend({
    tableName: 'social_ai_conversations',

    defaults() {
        return {
            id: ObjectId().toHexString(),
            visibility: 'private',
            is_pinned: false,
            is_marked: false
        };
    },

    user() {
        return this.belongsTo('User', 'user_id');
    },

    group() {
        return this.belongsTo('SocialGroup', 'group_id');
    },

    messages() {
        return this.hasMany('SocialAiMessage', 'conversation_id');
    },

    usages() {
        return this.hasMany('SocialAiUsage', 'conversation_id');
    },

    initialize() {
        ghostBookshelf.Model.prototype.initialize.call(this);
        this.on('saving', this.validateFields);
    },

    async validateFields(model) {
        const userId = model.get('user_id');
        const groupId = model.get('group_id');
        const projectId = model.get('project_id');
        const visibility = model.get('visibility');

        if (!userId && !projectId) {
            throw new errors.ValidationError({message: 'user_id is required.'});
        }

        if (visibility && !['private', 'group_shared'].includes(visibility)) {
            throw new errors.ValidationError({message: 'visibility must be private or group_shared.'});
        }

        const user = userId ? await models.User.findOne({id: userId}) : null;
        if (userId && !user) {
            throw new errors.ValidationError({message: `User ${userId} does not exist.`});
        }

        if (projectId) {
            const project = await models.SocialAiProject.findOne({id: projectId});
            if (!project) {
                throw new errors.ValidationError({message: `Project ${projectId} does not exist.`});
            }
        }

        if (groupId) {
            const group = await models.SocialGroup.findOne({id: groupId});
            if (!group) {
                throw new errors.ValidationError({message: `Group ${groupId} does not exist.`});
            }
        }
    }
});

module.exports = {
    SocialAiConversation: ghostBookshelf.model('SocialAiConversation', SocialAiConversation)
};
