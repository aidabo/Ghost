const ghostBookshelf = require('./base');
const tpl = require('@tryghost/tpl');
const errors = require('@tryghost/errors');
const urlUtils = require('../../shared/url-utils');
const {photoGroupIdOfTagName} = require('../lib/photo-group-tag');

const messages = {
    tagNotFound: 'Tag not found.',
    groupNotFound: 'The group for this tag was not found.',
    groupLocked: 'The group of a tag cannot be changed after posts, pages or albums use the tag.',
    groupNoPermission: 'You do not have permission to set this group on a tag.',
    tagOutsideGroup: 'The event tag {slug} belongs to a group. Only posts and pages of that group can use it.',
    groupPublic: 'A tag cannot belong to a public group. Posts of a public group are public, so the event would be public.',
    photoGroupNoPermission: 'You do not have permission to use the photo group {groupId} tag (you are not a member of the group, or the group is archived). Ask a group manager, or remove the tag.'
};

/** 写真グループのタグを付けるには、そのグループに書けること（canAccessGroup の write） */
async function checkPhotoGroupWrite(groupId, options) {
    const userId = options.context && options.context.user;
    if (!userId) {
        return;
    }
    const group = await ghostBookshelf.model('SocialGroup').findOne({id: groupId}, options.transacting ? {transacting: options.transacting} : {});
    // @ts-ignore
    const allowed = group && await ghostBookshelf.model('SocialGroup').canAccessGroup(group, userId, 'write', options);
    if (!allowed) {
        throw new errors.NoPermissionError({message: tpl(messages.photoGroupNoPermission, {groupId})});
    }
}

/**
 * tags.group_id を返してよい読み手: ログインしたスタッフ（context.user）・内部・Admin API の鍵。
 * ほか（Content API の鍵・ログインなしの公開の口・context の無い toJSON）には返さない。
 * 公開の口は Tag を別の行の relation（social_components.tag・estate の tags など）でも返すので、
 * API の層（clean.tag）だけでなく、ここで消す。
 */
function canSeeGroupId(options) {
    const context = options && options.context;
    if (!context) {
        return false;
    }
    return Boolean(context.internal || context.user || (context.api_key && context.api_key.type === 'admin'));
}

/** 付ける・外すグループに書けるか（Post の validateGroupPostOnSaving と同じ canAccessGroup の write）。内部の呼び出しは通す */
async function checkGroupWrite(groupId, options) {
    if (!groupId || (options.context && options.context.internal)) {
        return;
    }
    const userId = options.context && options.context.user;
    if (!userId) {
        throw new errors.NoPermissionError({message: tpl(messages.groupNoPermission)});
    }
    const group = await ghostBookshelf.model('SocialGroup').findOne({id: groupId}, options.transacting ? {transacting: options.transacting} : {});
    // @ts-ignore
    const allowed = group && await ghostBookshelf.model('SocialGroup').canAccessGroup(group, userId, 'write', options);
    if (!allowed) {
        throw new errors.NoPermissionError({message: tpl(messages.groupNoPermission)});
    }
}

/**
 * イベントのタグの見られる範囲（tags.group_id。null＝公開）。jibunsee-react docs/planning/event-group-plan.md の G1・G10。
 * - 付けるグループは在ること。付ける・外すグループに書けること（canAccessGroup の write。内部は通す）
 * - そのタグを持つ Post・ページ（social_components.tag）・思い出アルバム（social_photo_albums.event_tag_id）が
 *   1 つでもあれば、変えられない（今ある投稿・アルバムの見える人が変わるため）
 */
async function checkGroupChange(tag, options) {
    const groupId = tag.get('group_id') || null;
    const knex = options.transacting || ghostBookshelf.knex;

    if (groupId) {
        const group = await knex('social_groups').where('id', groupId).first('id', 'type');
        if (!group) {
            throw new errors.ValidationError({message: tpl(messages.groupNotFound), property: 'group_id'});
        }
        // public のグループの Post は公開（public_post）なので、付いたタグ（イベントの名前）も公開に出る。
        // 「その人だけ」のイベントにならないので断る（G13・G15）
        if (group.type === 'public') {
            throw new errors.ValidationError({message: tpl(messages.groupPublic), property: 'group_id'});
        }
    }
    await checkGroupWrite(groupId, options);

    if (tag.isNew() || !tag.id) {
        return;
    }
    // 外す前のグループにも書けること（入っていないグループのイベントを公開に変えさせない）
    const previousGroupId = tag.previous('group_id') || null;
    if (previousGroupId && previousGroupId !== groupId) {
        await checkGroupWrite(previousGroupId, options);
    }
    const [posts, pages, albums] = await Promise.all([
        knex('posts_tags').where('tag_id', tag.id).first('id'),
        knex('social_components').where('tag', tag.id).first('id'),
        knex('social_photo_albums').where('event_tag_id', tag.id).first('id')
    ]);
    if (posts || pages || albums) {
        throw new errors.ValidationError({message: tpl(messages.groupLocked), property: 'group_id'});
    }
}

let Tag;
let Tags;

Tag = ghostBookshelf.Model.extend({

    tableName: 'tags',

    actionsCollectCRUD: true,
    actionsResourceType: 'tag',

    defaults: function defaults() {
        return {
            visibility: 'public'
        };
    },

    formatOnWrite(attrs) {
        const urlTransformMap = {
            feature_image: 'toTransformReady',
            og_image: 'toTransformReady',
            twitter_image: 'toTransformReady',
            codeinjection_head: 'htmlToTransformReady',
            codeinjection_foot: 'htmlToTransformReady',
            canonical_url: {
                method: 'toTransformReady',
                options: {
                    ignoreProtocol: false
                }
            }
        };

        Object.entries(urlTransformMap).forEach(([attr, transform]) => {
            let method = transform;
            let transformOptions = {};

            if (typeof transform === 'object') {
                method = transform.method;
                transformOptions = transform.options || {};
            }

            if (attrs[attr]) {
                attrs[attr] = urlUtils[method](attrs[attr], transformOptions);
            }
        });

        return attrs;
    },

    parse() {
        const attrs = ghostBookshelf.Model.prototype.parse.apply(this, arguments);

        // transform URLs from __GHOST_URL__ to absolute
        [
            'feature_image',
            'og_image',
            'twitter_image',
            'codeinjection_head',
            'codeinjection_foot',
            'canonical_url'
        ].forEach((attr) => {
            if (attrs[attr]) {
                attrs[attr] = urlUtils.transformReadyToAbsolute(attrs[attr]);
            }
        });

        return attrs;
    },

    emitChange: function emitChange(event, options) {
        const eventToTrigger = 'tag' + '.' + event;
        ghostBookshelf.Model.prototype.emitChange.bind(this)(this, eventToTrigger, options);
    },

    onCreated: function onCreated(model, options) {
        ghostBookshelf.Model.prototype.onCreated.apply(this, arguments);

        model.emitChange('added', options);
    },

    onUpdated: function onUpdated(model, options) {
        ghostBookshelf.Model.prototype.onUpdated.apply(this, arguments);

        model.emitChange('edited', options);
    },

    onDestroyed: function onDestroyed(model, options) {
        ghostBookshelf.Model.prototype.onDestroyed.apply(this, arguments);

        model.emitChange('deleted', options);
    },

    onSaving: async function onSaving(newTag, attr, options) {
        const self = this;

        ghostBookshelf.Model.prototype.onSaving.apply(this, arguments);

        // 空文字は「公開」（null）にそろえる
        if (this.get('group_id') === '') {
            this.set('group_id', null);
        }
        const groupChanged = this.isNew() ? Boolean(this.get('group_id')) : this.hasChanged('group_id') &&
            (this.get('group_id') || null) !== (this.previous('group_id') || null);
        if (groupChanged) {
            await checkGroupChange(this, options);
        }

        // Support tag creation with `posts: [{..., tags: [{slug: 'new'}]}]`
        // In that situation we have a slug but no name so validation will fail
        // unless we set one automatically. Re-using slug for name matches our
        // opposite name->slug behavior.
        if (!newTag.get('name') && newTag.get('slug')) {
            this.set('name', newTag.get('slug'));
        }

        // name: #later slug: hash-later
        if (/^#/.test(newTag.get('name'))) {
            this.set('visibility', 'internal');
        }

        // 写真グループのタグは、そのグループに書ける人だけ（新しく作る・名前を変えるとき）
        const photoGroupId = photoGroupIdOfTagName(this.get('name'));
        if (photoGroupId && (this.isNew() || this.hasChanged('name')) && options.context && options.context.user && !options.context.internal) {
            await checkPhotoGroupWrite(photoGroupId, options);
        }

        if (this.hasChanged('slug') || (!this.get('slug') && this.get('name'))) {
            // Pass the new slug through the generator to strip illegal characters, detect duplicates
            return ghostBookshelf.Model.generateSlug(Tag, this.get('slug') || this.get('name'),
                {transacting: options.transacting})
                .then(function then(slug) {
                    self.set({slug: slug});
                });
        }
    },

    posts: function posts() {
        return this.belongsToMany('Post');
    },

    toJSON: function toJSON(unfilteredOptions) {
        const attrs = ghostBookshelf.Model.prototype.toJSON.call(this, unfilteredOptions);

        // @NOTE: this serialization should be moved into api layer, it's not being moved as it's not used
        attrs.parent = attrs.parent || attrs.parent_id;
        delete attrs.parent_id;

        if (!canSeeGroupId(unfilteredOptions)) {
            delete attrs.group_id;
        }

        return attrs;
    },

    defaultColumnsToFetch() {
        return ['id'];
    }
}, {
    getCount: async function getCount(filter = {}) {
        const count = await ghostBookshelf.Model.count.call(this, filter);
        return {count: count};
    },

    orderDefaultOptions: function orderDefaultOptions() {
        return {};
    },

    permittedOptions: function permittedOptions(methodName) {
        let options = ghostBookshelf.Model.permittedOptions.call(this, methodName);

        // allowlists for the `options` hash argument on methods, by method name.
        // these are the only options that can be passed to Bookshelf / Knex.
        const validOptions = {
            findAll: ['columns', 'group_id'],
            findOne: ['columns', 'visibility', 'group_id'],
            findPage: ['group_id'],
            destroy: ['destroyAll']
        };

        if (validOptions[methodName]) {
            options = options.concat(validOptions[methodName]);
        }

        return options;
    },

    countRelations() {
        return {
            posts(modelOrCollection, options) {
                modelOrCollection.query('columns', 'tags.*', (qb) => {
                    qb.count('posts.id')
                        .from('posts')
                        .leftOuterJoin('posts_tags', 'posts.id', 'posts_tags.post_id')
                        .whereRaw('posts_tags.tag_id = tags.id')
                        .as('count__posts');

                    if (options.group_id) {
                        qb.andWhere('posts.group_id', '=', options.group_id);
                    }

                    if (options.context && options.context.public) {
                        // @TODO use the filter behavior for posts
                        qb.andWhere('posts.type', '=', 'post');
                        qb.andWhere('posts.status', '=', 'published');
                    }
                });
            }
        };
    },

    destroy: function destroy(unfilteredOptions) {
        const options = this.filterOptions(unfilteredOptions, 'destroy', {extraAllowedProperties: ['id']});
        options.withRelated = ['posts'];

        return this.forge({id: options.id})
            .fetch(options)
            .then(function destroyTagsAndPost(tag) {
                if (!tag) {
                    return Promise.reject(new errors.NotFoundError({
                        message: tpl(messages.tagNotFound)
                    }));
                }

                return tag.related('posts')
                    .detach(null, options)
                    .then(function destroyTags() {
                        return tag.destroy(options);
                    });
            });
    }
});

Tags = ghostBookshelf.Collection.extend({
    model: Tag
});

/**
 * グループのイベントのタグ（tags.group_id）は、そのグループの Post・ページにだけ付けられる
 * （jibunsee-react docs/planning/event-group-plan.md G15）。公開の Post にグループのイベントの名前が出ないように。
 * @param {(qb: any) => void} whichTags  調べるタグを絞る（id・slug・name、または Post の posts_tags）
 * @param {string|null} groupId  Post・ページの group_id
 */
async function assertTagsInGroupBy(whichTags, groupId, options = {}) {
    const knex = options.transacting || ghostBookshelf.knex;
    const rows = await knex('tags')
        .select('tags.slug', 'tags.group_id')
        .whereNotNull('tags.group_id')
        .where(whichTags);
    const outside = rows.find(row => row.group_id !== (groupId || null));
    if (outside) {
        throw new errors.ValidationError({
            message: tpl(messages.tagOutsideGroup, {slug: outside.slug}),
            property: 'tags'
        });
    }
}

/**
 * @param {{ids?: string[], slugs?: string[], names?: string[]}} refs  付けるタグ（無いタグは新しく公開のタグになるので見ない）
 */
async function assertTagsInGroup(refs, groupId, options = {}) {
    const ids = (refs.ids || []).filter(Boolean);
    const slugs = (refs.slugs || []).filter(Boolean);
    const names = (refs.names || []).filter(Boolean);
    if (!ids.length && !slugs.length && !names.length) {
        return;
    }
    await assertTagsInGroupBy((qb) => {
        if (ids.length) {
            qb.orWhereIn('tags.id', ids);
        }
        if (slugs.length) {
            qb.orWhereIn('tags.slug', slugs);
        }
        if (names.length) {
            qb.orWhereIn('tags.name', names);
        }
    }, groupId, options);
}

/** Post のグループだけが変わるとき: 今付いているタグで確かめる */
async function assertPostTagsInGroup(postId, groupId, options = {}) {
    await assertTagsInGroupBy((qb) => {
        qb.whereIn('tags.id', function () {
            this.select('tag_id').from('posts_tags').where('post_id', postId);
        });
    }, groupId, options);
}

/**
 * 一括でタグを付ける（PostsService の bulk addTag。posts_tags に直に入れ、Post の保存を通らない）前に、
 * グループのタグが、付ける Post のどれとも同じグループか確かめる（G15）
 * @param {string[]} tagIds
 * @param {string[]} postIds
 */
async function assertTagsOnPosts(tagIds, postIds, options = {}) {
    const ids = (tagIds || []).filter(Boolean);
    if (!ids.length || !(postIds || []).length) {
        return;
    }
    const knex = options.transacting || ghostBookshelf.knex;
    const groupTags = await knex('tags').select('slug', 'group_id').whereIn('id', ids).whereNotNull('group_id');
    for (const tag of groupTags) {
        const outside = await knex('posts')
            .whereIn('id', postIds)
            .where(function () {
                this.whereNull('group_id').orWhereNot('group_id', tag.group_id);
            })
            .first('id');
        if (outside) {
            throw new errors.ValidationError({
                message: tpl(messages.tagOutsideGroup, {slug: tag.slug}),
                property: 'tags'
            });
        }
    }
}

/** 写真グループのタグの権限を確かめる対象か（ログインしたスタッフの保存だけ。内部・取り込み・移行・API 鍵は通す） */
function shouldCheckPhotoGroupTags(options) {
    if (options.importing || options.migrating || (options.context && options.context.internal)) {
        return false;
    }
    return Boolean(options.context && options.context.user);
}

/** タグの指定（id・slug・name）から、写真グループのタグが指すグループ id を集める */
async function photoGroupIdsFromRefs(refs, options) {
    const ids = (refs.ids || []).filter(Boolean);
    const slugs = (refs.slugs || []).filter(Boolean);
    const names = [...(refs.names || []).filter(Boolean)];
    const groupIds = new Set();
    if (!ids.length && !slugs.length && !names.length) {
        return groupIds;
    }
    const knex = options.transacting || ghostBookshelf.knex;
    const rows = await knex('tags').select('name').where((qb) => {
        if (ids.length) {
            qb.orWhereIn('tags.id', ids);
        }
        if (slugs.length) {
            qb.orWhereIn('tags.slug', slugs);
        }
        if (names.length) {
            qb.orWhereIn('tags.name', names);
        }
    });
    for (const name of [...names, ...rows.map(row => row.name)]) {
        const groupId = photoGroupIdOfTagName(name);
        if (groupId) {
            groupIds.add(groupId);
        }
    }
    return groupIds;
}

/** Post に今付いているタグから、写真グループのタグが指すグループ id を集める */
async function existingPhotoGroupIdsOfPost(postId, options) {
    const knex = options.transacting || ghostBookshelf.knex;
    const rows = await knex('tags')
        .join('posts_tags', 'posts_tags.tag_id', 'tags.id')
        .where('posts_tags.post_id', postId)
        .select('tags.name');
    const groupIds = new Set();
    for (const row of rows) {
        const groupId = photoGroupIdOfTagName(row.name);
        if (groupId) {
            groupIds.add(groupId);
        }
    }
    return groupIds;
}

/**
 * 行事の写真グループのタグ（#写真グループ:<id>）を付けるには、そのグループに書けること。
 * グループに書けない人（Author 等）がこのタグを公開 Post に付けると、その公開グループの
 * 共有前の写真が匿名で読めてしまう（social-gallery-group-public.js）。
 * 一括 addTag など、Post の保存を通らないタグ付けで使う（Post の保存は assertPhotoGroupTagsOnPostSave）。
 * @param {{ids?: string[], slugs?: string[], names?: string[]}} refs
 */
async function assertPhotoGroupTagsAccess(refs = {}, options = {}) {
    if (!shouldCheckPhotoGroupTags(options)) {
        return;
    }
    const groupIds = await photoGroupIdsFromRefs(refs, options);
    for (const groupId of groupIds) {
        await checkPhotoGroupWrite(groupId, options);
    }
}

/**
 * Post の保存で、新しく付く写真グループのタグだけを確かめる。
 * 既に付いているタグは、本文の修正・下書きへ戻す・グループが archived / 非メンバーでも通す
 * （エディターは既存タグも毎回送るため、毎回確かめると編集できなくなる）。
 * ただし、だれでも読める状態へ変わる保存（下書き → 公開など）では、付いている写真グループのタグを
 * 全部確かめる（非メンバーが既存のタグ付き下書きを公開して写真を匿名公開するのを防ぐ）。
 */
async function assertPhotoGroupTagsOnPostSave({
    postId,
    refs,
    isNew,
    wasPubliclyReadable,
    isPubliclyReadable,
    options = {}
}) {
    if (!shouldCheckPhotoGroupTags(options)) {
        return;
    }
    const publicTransition = Boolean(isPubliclyReadable && !wasPubliclyReadable);
    const finalIds = refs
        ? await photoGroupIdsFromRefs(refs, options)
        : (publicTransition && postId ? await existingPhotoGroupIdsOfPost(postId, options) : new Set());
    let toCheck = finalIds;
    if (!isNew && !publicTransition && refs && postId) {
        const existingIds = await existingPhotoGroupIdsOfPost(postId, options);
        toCheck = new Set([...finalIds].filter(groupId => !existingIds.has(groupId)));
    }
    for (const groupId of toCheck) {
        await checkPhotoGroupWrite(groupId, options);
    }
}

// PostsService（別のパッケージ）は models を受け取るので、モデルからも呼べるようにする
Tag.assertTagsOnPosts = assertTagsOnPosts;
Tag.assertPhotoGroupTagsAccess = assertPhotoGroupTagsAccess;

module.exports = {
    Tag: ghostBookshelf.model('Tag', Tag),
    Tags: ghostBookshelf.collection('Tags', Tags),
    assertTagsInGroup,
    assertPostTagsInGroup,
    assertTagsOnPosts,
    assertPhotoGroupTagsAccess,
    assertPhotoGroupTagsOnPostSave,
    photoGroupIdOfTagName
};
