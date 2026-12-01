// 会員の「Post を読んだ」を記録する口（会員セッションのみ）。どの機能の記事でも使える共通の仕組み。
//
// 何度送っても 1 行（モデルの markRead が一意制約で守る。read_at は最初の 1 回のまま）。
// **公開・掲載中（published）の Post だけ**を受ける（下書き・会員限定などに印を付けさせない）。
//
// 呼び出し: `POST /members/api/posts/:post_id/read`（Cookie＝会員セッションが必須）。
// 応答: 成功 `{"read": true}` / 403 会員セッションが無い / 404 記事が無い・公開でない。

const errors = require('@tryghost/errors');
const logging = require('@tryghost/logging');
const models = require('../../models');
const membersService = require('../../services/members');

const POST_ID_RE = /^[0-9a-f]{24}$/i;

async function getMember(req, res) {
    const member = await membersService.ssr.getMemberDataFromSession(req, res);
    if (!member?.id || !POST_ID_RE.test(String(member.id))) {
        throw new errors.NoPermissionError({message: 'Member session is required.'});
    }
    return member;
}

/** 会員に見せてよい記事か（公開・掲載中）。出せないときは null。 */
async function readablePost(postId) {
    const post = await models.Post.findOne({id: postId});
    if (!post) {
        return null;
    }
    // `Post.findOne` は context が無いと status: 'published' を自動で付けるので、
    // ここに来るのは published だけ（メール配信だけの `sent` は対象外でよい）。
    if (post.get('status') !== 'published' || post.get('visibility') !== 'public') {
        return null;
    }
    return post;
}

async function markRead(req, res) {
    try {
        const member = await getMember(req, res);
        const postId = String(req.params.post_id || '').trim();
        if (!POST_ID_RE.test(postId)) {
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
