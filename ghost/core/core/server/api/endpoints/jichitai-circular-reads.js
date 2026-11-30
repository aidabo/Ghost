// 自治会: 回覧の既読の集計（役員の机。Admin API のセッション/統合から）。
//
// 返すのは**人数だけ**（既読 n 人 / 会員 m 人）。誰が読んだかは返さない（個人情報を出さない）。
// 分母の「会員 m 人」はその時点の会員全員（削除は members の行が消えるので含まれない）。
// front の docs/planning/jichitai-tenant-plan.md 5.5。

const errors = require('@tryghost/errors');
const db = require('../../data/db');

const POST_ID_RE = /^[0-9a-f]{24}$/i;

async function summary(req, res) {
    try {
        const postId = String(req.params.post_id || '').trim();
        if (!POST_ID_RE.test(postId)) {
            throw new errors.NotFoundError({message: 'Circular not found.'});
        }
        const readRow = await db.knex('jichitai_circular_deliveries')
            .where('post_id', postId)
            .countDistinct({count: 'member_id'})
            .first();
        const totalRow = await db.knex('members').count({count: '*'}).first();
        res.json({
            read: Number(readRow?.count || 0),
            members: Number(totalRow?.count || 0)
        });
    } catch (error) {
        const status = error?.statusCode || 500;
        res.status(status).json({errors: [{message: error?.message || 'Failed to read circular summary.'}]});
    }
}

module.exports = {summary};
