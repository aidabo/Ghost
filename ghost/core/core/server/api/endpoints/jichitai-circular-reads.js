// 自治会: 回覧の既読の集計（役員の机。Admin API のセッション/統合から）。
//
// 返すのは**人数だけ**（既読 n 人 / 会員 m 人）。誰が読んだかは返さない（個人情報を出さない）。
// 分母の「会員 m 人」はその時点の会員全員（削除は members の行が消えるので含まれない）。
// front の docs/planning/jichitai-tenant-plan.md 5.5。

const errors = require('@tryghost/errors');
const db = require('../../data/db');
const models = require('../../models');

const POST_ID_RE = /^[0-9a-f]{24}$/i;
const CIRCULAR_TAG = '#回覧';

/** `#回覧` の Post か（役員の画面が id を間違えたときに「0 人」と誤表示しないため）。 */
async function isCircularPost(postId) {
    const post = await models.Post.findOne({id: postId}, {withRelated: ['tags']});
    if (!post) {
        return false;
    }
    return post.related('tags').models.some(tag => tag.get('name') === CIRCULAR_TAG);
}

async function summary(req, res) {
    try {
        const postId = String(req.params.post_id || '').trim();
        if (!POST_ID_RE.test(postId)) {
            throw new errors.NotFoundError({message: 'Circular not found.'});
        }
        if (!await isCircularPost(postId)) {
            throw new errors.NotFoundError({message: 'Circular not found.'});
        }
        const readRow = await db.knex('jichitai_circular_deliveries')
            .where('post_id', postId)
            .countDistinct({count: 'member_id'})
            .first();
        const totalRow = await db.knex('members').count({count: '*'}).first();
        const read = Number(readRow?.count || 0);
        const members = Number(totalRow?.count || 0);
        res.json({
            read,
            members,
            // 分母は「今の会員全員」。率と集計時刻も返す（画面で誤解しないように）
            rate: members > 0 ? Math.round((read / members) * 100) : 0,
            as_of: new Date().toISOString()
        });
    } catch (error) {
        const status = error?.statusCode || 500;
        if (status >= 500) {
            // eslint-disable-next-line no-console
            console.error('[jichitai] circular read summary failed:', error?.message || error);
            return res.status(500).json({errors: [{message: 'Failed to read circular summary.'}]});
        }
        res.status(status).json({errors: [{message: error?.message || 'Failed to read circular summary.'}]});
    }
}

module.exports = {summary};
