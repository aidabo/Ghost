const ghostBookshelf = require('./base');
const tag = require('./tag');

const TagPublic = tag.Tag.extend({
    // 公開の口（Content API）には、グループのイベントのタグを出さない（名前＝イベントの題を知らせない。
    // jibunsee-react docs/planning/event-group-plan.md G15）。Post の数え方（shouldHavePosts）はグループの Post も数えるため
    enforcedFilters() {
        return 'group_id:null';
    },
    shouldHavePosts: {
        joinTo: 'tag_id',
        joinTable: 'posts_tags'
    }
}, {
    // findOne は enforcedFilters を通らないので、ここで外す。columns で group_id を読まないこともあるため、列は別に読む
    async findOne(data, unfilteredOptions = {}) {
        const model = await tag.Tag.findOne.call(this, data, unfilteredOptions);
        if (!model || !model.id) {
            return model;
        }
        const knex = unfilteredOptions.transacting || ghostBookshelf.knex;
        const row = await knex('tags').where('id', model.id).first('group_id');
        return row && row.group_id ? null : model;
    }
});

const TagsPublic = ghostBookshelf.Collection.extend({
    model: TagPublic
});

module.exports = {
    TagPublic: ghostBookshelf.model('TagPublic', TagPublic),
    TagsPublic: ghostBookshelf.collection('TagsPublic', TagsPublic)
};
