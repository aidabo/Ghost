// 「だれでも読める Post」かどうか（既読・思い出アルバム・公開グループの読者向けギャラリー・写真グループのタグ権限の共通の判定）。
//
// context を付けない `Post.findOne` の既定の絞り込み（models/post.js の defaultFilters:
// type=post・status:published・visibility:public・public_post:true）と同じ条件を、
// 内部 context で読んだときにも明示的にやり直す。public_post=false は「非公開グループの中の記事」。
// だれでも読める Post の欄の条件（status は口ごとに: 既読は published、思い出アルバムは published・sent、
// 写真グループのタグ権限は予約 scheduled も公開と同じ扱い）。
const PUBLIC_POST_FIELDS = Object.freeze({type: 'post', visibility: 'public', public_post: true});
const PUBLIC_POST_STATUSES = Object.freeze(['published']);
const PUBLISHING_POST_STATUSES = Object.freeze(['published', 'scheduled']);

function valueOf(post, field) {
    if (!post) {
        return undefined;
    }
    return typeof post.get === 'function' ? post.get(field) : post[field];
}

/**
 * Post（Bookshelf のモデルでも、同じ欄を持つ object でも）が「だれでも読める Post」の欄を満たすか。
 * @param {object} post
 * @param {readonly string[]} [statuses]
 */
function hasPublicPostFields(post, statuses = PUBLIC_POST_STATUSES) {
    return Boolean(post) &&
        Object.entries(PUBLIC_POST_FIELDS).every(([field, expected]) => valueOf(post, field) === expected) &&
        statuses.includes(valueOf(post, 'status'));
}

/**
 * knex の問い合わせに「だれでも読める Post」の条件を足す（isPubliclyReadablePost と同じ欄）。
 * @param {import('knex').Knex.QueryBuilder} query
 * @param {string} [table] posts の表の名前（別名）
 * @param {string[]} [statuses]
 */
function wherePubliclyReadablePost(query, table = 'posts', statuses = PUBLIC_POST_STATUSES) {
    for (const [field, value] of Object.entries(PUBLIC_POST_FIELDS)) {
        query.where(`${table}.${field}`, value);
    }
    return query.whereIn(`${table}.status`, statuses);
}

function isPubliclyReadablePost(post) {
    return hasPublicPostFields(post);
}

module.exports = {
    PUBLIC_POST_FIELDS,
    PUBLIC_POST_STATUSES,
    PUBLISHING_POST_STATUSES,
    hasPublicPostFields,
    isPubliclyReadablePost,
    wherePubliclyReadablePost
};
