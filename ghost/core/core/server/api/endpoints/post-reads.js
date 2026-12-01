// Post の既読の集計（Admin API のセッション/統合から）。どの機能の記事でも使える共通の仕組み。
//
// 返すのは**人数だけ**（既読 n 人 / 会員 m 人・率・集計時刻）。誰が読んだかは返さない（個人情報を出さない）。
// 分母の「会員 m 人」はその時点の会員全員（削除は members の行が消えるので含まれない）。

const errors = require('@tryghost/errors');
const logging = require('@tryghost/logging');
const db = require('../../data/db');
const models = require('../../models');

const POST_ID_RE = /^[0-9a-f]{24}$/i;

async function summary(req, res) {
    try {
        const postId = String(req.params.post_id || '').trim();
        if (!POST_ID_RE.test(postId)) {
            throw new errors.NotFoundError({message: 'Post not found.'});
        }
        // 存在しない Post に「0 人」を返さない（id の打ち間違いを誤表示しない）
        const post = await models.Post.findOne({id: postId});
        if (!post) {
            throw new errors.NotFoundError({message: 'Post not found.'});
        }
        const readRow = await db.knex('members_post_reads')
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
            logging.error(error);
            return res.status(500).json({errors: [{message: 'Failed to read post read summary.'}]});
        }
        res.status(status).json({errors: [{message: error?.message || 'Failed to read post read summary.'}]});
    }
}

module.exports = {summary};
