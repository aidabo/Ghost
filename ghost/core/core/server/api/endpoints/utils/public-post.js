// 「だれでも読める Post」かどうか（既読の口の共通の判定）。
//
// context を付けない `Post.findOne` の既定の絞り込み（models/post.js の defaultFilters:
// type=post・status:published・visibility:public・public_post:true）と同じ条件を、
// 内部 context で読んだときにも明示的にやり直す。public_post=false は「非公開グループの中の記事」。
// だれでも読める Post の欄の条件（status は口ごとに: 既読は published、思い出アルバムは published・sent）
const PUBLIC_POST_FIELDS = Object.freeze({type: 'post', visibility: 'public', public_post: true});

/**
 * knex の問い合わせに「だれでも読める Post」の条件を足す（isPubliclyReadablePost と同じ欄）。
 * @param {import('knex').Knex.QueryBuilder} query
 * @param {string} [table] posts の表の名前（別名）
 * @param {string[]} [statuses]
 */
function wherePubliclyReadablePost(query, table = 'posts', statuses = ['published']) {
    for (const [field, value] of Object.entries(PUBLIC_POST_FIELDS)) {
        query.where(`${table}.${field}`, value);
    }
    return query.whereIn(`${table}.status`, statuses);
}

function isPubliclyReadablePost(post) {
    return Boolean(post) &&
        post.get('type') === 'post' &&
        post.get('status') === 'published' &&
        post.get('visibility') === 'public' &&
        post.get('public_post') === true;
}

module.exports = {PUBLIC_POST_FIELDS, isPubliclyReadablePost, wherePubliclyReadablePost};
