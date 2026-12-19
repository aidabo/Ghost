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
    // findOne は enforcedFilters を通らないので、ここで外す。columns を絞られても group_id は一緒に読む
    // （出すときは Tag.toJSON が公開の口では group_id を消す）
    async findOne(data, unfilteredOptions = {}) {
        const options = {...unfilteredOptions};
        if (options.columns) {
            const columns = Array.isArray(options.columns) ? options.columns : String(options.columns).split(',');
            options.columns = columns.includes('group_id') ? columns : [...columns, 'group_id'];
        }
        const model = await tag.Tag.findOne.call(this, data, options);
        return model && model.get('group_id') ? null : model;
    },

    // 公開の口のタグの数。一覧（findPage）と同じ道で filter と enforcedFilters（group_id:null）をかけて数える。
    // （Tag.getCount は filter を bookshelf の count の列の名前に渡していたため、filter 付きは SQL のエラーだった）
    async getCount(filter) {
        const rows = await this.getFilteredCollectionQuery({filter: filter || undefined}).count({count: 'tags.id'});
        return {count: Number((rows && rows[0] && rows[0].count) || 0)};
    }
});

const TagsPublic = ghostBookshelf.Collection.extend({
    model: TagPublic
});

module.exports = {
    TagPublic: ghostBookshelf.model('TagPublic', TagPublic),
    TagsPublic: ghostBookshelf.collection('TagsPublic', TagsPublic)
};
