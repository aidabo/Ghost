// 自治会: 回覧の既読（会員ごとに 1 行）。
// 世帯・班・住所・名前は持たない（個人情報を最小にする。front の docs/planning/jichitai-tenant-plan.md 5.5）。
// 一意は (post_id, member_id) を **DB の一意制約で守る**。API は重複したときに何もしない（既存行を返す）。
// read_at（最初に読んだ日時）と created_at を分けて持つのは、将来「既読の取り消し・付け直し」に
// read_at だけを更新できるようにするため（今は同じ値になる）。
const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

/**
 * 一意制約違反か（重複のときだけ true）。
 * **SQLite は外部キー違反も `SQLITE_CONSTRAINT` のコードになる**ので、コードだけで決めない。
 * 実測（2026-11-30、knex + node-sqlite3）: 重複のときは `code = 'SQLITE_CONSTRAINT'` で
 * `message` に `UNIQUE constraint failed: <表>.<列>, …` が入る。外部キー違反は同じコードで
 * `FOREIGN KEY constraint failed`。MySQL は `ER_DUP_ENTRY` / `ER_NO_REFERENCED_ROW_2` で分かれる。
 */
const isUniqueViolation = (error) => {
    const code = String((error && error.code) || '');
    const message = String((error && error.message) || '');
    return code === 'ER_DUP_ENTRY' ||
        code === 'SQLITE_CONSTRAINT_UNIQUE' ||
        message.includes('UNIQUE constraint failed');
};

const JichitaiCircularDelivery = ghostBookshelf.Model.extend({
    tableName: 'jichitai_circular_deliveries',

    defaults() {
        return {
            id: ObjectId().toHexString()
        };
    }
}, {
    permittedAttributes: [
        'id', 'post_id', 'member_id', 'read_at', 'created_at'
    ],

    /**
     * 既読を付ける（何度呼んでも 1 行。`read_at` は最初の 1 回のまま）。
     * 同じ会員の要求が同時に来ても、DB の一意制約で片方だけが入り、もう片方は既存の行を返す。
     */
    async markRead(postId, memberId) {
        try {
            return await this.forge({
                post_id: postId,
                member_id: memberId,
                read_at: new Date(),
                created_at: new Date()
            }).save(null, {method: 'insert'});
        } catch (error) {
            if (!isUniqueViolation(error)) {
                throw error;
            }
            const existing = await this.findOne({post_id: postId, member_id: memberId});
            // 一意制約なのに既存が無い＝別の違反（外部キーなど）。飲み込まない。
            if (!existing) {
                throw error;
            }
            return existing;
        }
    }
});

module.exports = {
    JichitaiCircularDelivery: ghostBookshelf.model('JichitaiCircularDelivery', JichitaiCircularDelivery)
};
