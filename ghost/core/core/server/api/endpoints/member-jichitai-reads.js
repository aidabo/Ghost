// 自治会: 会員の「回覧を読んだ」を記録する口（会員セッションのみ）。
//
// 何度送っても 1 行（モデルの markRead が一意制約で守る。read_at は最初の 1 回のまま）。
// **`#回覧` の公開の Post だけ**を受ける（別の記事に読んだ印を付けさせない）。
// 世帯・班・住所・名前は持たない（個人情報を最小にする。front の docs/planning/jichitai-tenant-plan.md 5.5）。
//
// 呼び出し: `POST /members/api/jichitai/circulars/:post_id/read`（Cookie＝会員セッションが必須）。
// 応答: 成功 `{"read": true}` / 403 会員セッションが無い / 404 回覧が無い・#回覧 でない・公開でない。

const errors = require('@tryghost/errors');
const models = require('../../models');
const membersService = require('../../services/members');

const POST_ID_RE = /^[0-9a-f]{24}$/i;
const CIRCULAR_TAG = '#回覧';

async function getMember(req, res) {
    const member = await membersService.ssr.getMemberDataFromSession(req, res);
    if (!member?.id || !POST_ID_RE.test(String(member.id))) {
        throw new errors.NoPermissionError({message: 'Member session is required.'});
    }
    return member;
}

/** 読者に出してよい回覧か（公開・掲載中・`#回覧`）。出せないときは null。 */
async function readableCircular(postId) {
    const post = await models.Post.findOne({id: postId}, {withRelated: ['tags']});
    if (!post) {
        return null;
    }
    const status = post.get('status');
    const visibility = post.get('visibility');
    const tags = post.related('tags').models.map(tag => tag.get('name'));
    // `Post.findOne` は context が無いと status: 'published' を自動で付けるので、ここに来るのは published だけ
    // （メール配信だけの `sent` は対象外でよい）。
    if (status !== 'published' || visibility !== 'public' || !tags.includes(CIRCULAR_TAG)) {
        return null;
    }
    return post;
}

async function markRead(req, res) {
    try {
        const member = await getMember(req, res);
        const postId = String(req.params.post_id || '').trim();
        if (!POST_ID_RE.test(postId)) {
            throw new errors.NotFoundError({message: 'Circular not found.'});
        }
        const post = await readableCircular(postId);
        if (!post) {
            throw new errors.NotFoundError({message: 'Circular not found.'});
        }
        await models.JichitaiCircularDelivery.markRead(post.id, member.id);
        res.json({read: true});
    } catch (error) {
        const status = error?.statusCode || 500;
        if (status >= 500) {
            // 500 は中身（SQL・表名）を出さない。本当のエラーはサーバーのログに残す
            // eslint-disable-next-line no-console
            console.error('[jichitai] member circular read failed:', error?.message || error);
            return res.status(500).json({errors: [{message: 'Failed to record circular read.'}]});
        }
        res.status(status).json({errors: [{message: error?.message || 'Failed to record circular read.'}]});
    }
}

module.exports = {markRead};
