// 「だれでも読める Post」かどうか（既読の口の共通の判定）。
//
// context を付けない `Post.findOne` の既定の絞り込み（models/post.js の defaultFilters:
// type=post・status:published・visibility:public・public_post:true）と同じ条件を、
// 内部 context で読んだときにも明示的にやり直す。public_post=false は「非公開グループの中の記事」。
function isPubliclyReadablePost(post) {
    return Boolean(post) &&
        post.get('type') === 'post' &&
        post.get('status') === 'published' &&
        post.get('visibility') === 'public' &&
        post.get('public_post') === true;
}

module.exports = {isPubliclyReadablePost};
