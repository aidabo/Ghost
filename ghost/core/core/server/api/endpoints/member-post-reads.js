// 会員の「Post を読んだ」を記録する口（会員セッションのみ）。どの機能の記事でも使える共通の仕組み。
//
// 何度送っても 1 行（モデルの markRead が一意制約で守る。read_at は最初の 1 回のまま）。
// **公開・掲載中（published）の Post だけ**を受ける（下書き・会員限定などに印を付けさせない）。
// Page（`type: 'page'`）は対象外（`type: 'post'` だけ）。
//
// 呼び出し: `POST /members/api/posts/:post_id/read`（Cookie＝会員セッションが必須）。
// 応答: 成功 `{"read": true}` / 403 会員セッションが無い（Cookie が無い・署名が不正なときも）/
// 404 記事が無い・公開でない。

const errors = require('@tryghost/errors');
const logging = require('@tryghost/logging');
const models = require('../../models');
const membersService = require('../../services/members');
const {isPubliclyReadablePost} = require('./utils/public-post');

const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;

async function getMember(req, res) {
    let member;
    try {
        member = await membersService.ssr.getMemberDataFromSession(req, res);
    } catch (error) {
        // Ghost の members-ssr は Cookie が無い・署名が不正なときに 400 を投げる。
        // この口の約束は 403（ログインが必要）なので、ここで 1 か所だけ直す。
        if (error?.statusCode === 400 && String(error?.message || '').includes('ghost-members-ssr')) {
            throw new errors.NoPermissionError({message: 'Member session is required.'});
        }
        throw error;
    }
    if (!member?.id || !OBJECT_ID_RE.test(String(member.id))) {
        throw new errors.NoPermissionError({message: 'Member session is required.'});
    }
    return member;
}

/** 会員に見せてよい記事か（公開・掲載中）。出せないときは null。 */
async function readablePost(postId) {
    // context を付けない findOne は既定の絞り込み（type:post・published・public_post:true）が掛かり、
    // グループの記事などが常に 404 になる。ここは**内部の context** で引き、条件は下で明示的に見る。
    const post = await models.Post.findOne({id: postId}, {context: {internal: true}});
    if (!post) {
        return null;
    }
    // 対象は「**だれでも読める**公開・掲載中の Post」だけ（判定は utils/public-post.js に 1 つ。
    // context 無しの findOne の defaultFilters（models/post.js）と同じ条件をやり直している）。
    if (!isPubliclyReadablePost(post)) {
        return null;
    }
    return post;
}

async function markRead(req, res) {
    try {
        const member = await getMember(req, res);
        const postId = String(req.params.post_id || '').trim();
        if (!OBJECT_ID_RE.test(postId)) {
            throw new errors.NotFoundError({message: 'Post not found.'});
        }
        const post = await readablePost(postId);
        if (!post) {
            throw new errors.NotFoundError({message: 'Post not found.'});
        }
        await models.MemberPostRead.markRead(post.id, member.id);
        res.json({read: true});
    } catch (error) {
        const status = error?.statusCode || 500;
        if (status >= 500) {
            // 500 は中身（SQL・表名）を出さない。本当のエラーは Ghost のログに残す
            logging.error(error);
            return res.status(500).json({errors: [{message: 'Failed to record post read.'}]});
        }
        res.status(status).json({errors: [{message: error?.message || 'Failed to record post read.'}]});
    }
}

module.exports = {markRead};
