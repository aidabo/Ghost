// 自治会の主要財産・主要備品のモデル（監査資料の「財産報告」）。
//
// - 年度をまたいで持つ一覧（毎年ほぼ同じ。足す・直す・処分した日を入れる）
// - kind: property（主要財産）／ equipment（主要備品）。並びは sort_order（原本の No.）
// - 処分した行は消さず disposed_on を入れる（その日より後の年度末の一覧に出さない）
// - 最初の一覧は Excel（会計まとめの「主要財産」「主要備品」）から一度に入れる（importRows。種類に 1 行でもあれば 409）
const errors = require('@tryghost/errors');
const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

const withId = () => ({id: ObjectId().toHexString()});
const COLUMNS = ['id', 'kind', 'sort_order', 'acquired', 'name', 'quantity', 'note', 'disposed_on'];

const JichitaiAsset = ghostBookshelf.Model.extend({
    tableName: 'jichitai_assets',
    defaults() {
        return {...withId(), sort_order: 0, acquired: '', quantity: '', note: '', disposed_on: null};
    }
}, {
    permittedAttributes: [
        ...COLUMNS, 'created_by', 'created_at', 'updated_at'
    ],

    /**
     * 一覧（種類ごと・並び順）。kind が無ければ両方。
     * **処分した行（disposed_on あり）も返す**（机で直せるように）。年度末の一覧から除くのは front（lib/jichikai/assets の assetsHeldOn）。
     */
    async list(kind = null) {
        const query = ghostBookshelf.knex('jichitai_assets')
            .select(COLUMNS)
            .orderBy([{column: 'kind', order: 'desc'}, {column: 'sort_order', order: 'asc'}, {column: 'name', order: 'asc'}]);
        if (kind) {
            query.where('kind', kind);
        }
        return await query;
    },

    /**
     * Excel から一度に入れる。**その種類に 1 行でもあれば 409**（2 回押して倍になるのを防ぐ）。
     * 同時に 2 本来ても倍にしないよう、MySQL では空かを **FOR UPDATE**（kind の索引）で読む。
     * 行が無くても索引の隙間にロックがかかり、コミットまで持つので、もう 1 本の挿入は待つか
     * デッドロックで止まる（止まった方は 409。後から通った方は行を見て 409）。
     * sqlite は書き込みが 1 本ずつなので要らない（knex の sqlite は FOR UPDATE を持たない）。
     * @param {'property'|'equipment'} kind
     * @param {Array<{sort_order: number, acquired: string, name: string, quantity: string, note: string}>} rows
     * @returns {Promise<number>} 入れた行の数
     */
    async importRows(kind, rows, userId = null) {
        const knex = ghostBookshelf.knex;
        const isMysql = /mysql/.test(String(knex.client?.config?.client || ''));
        try {
            return await knex.transaction(trx => insertWhenEmpty(trx, kind, rows, userId, isMysql));
        } catch (error) {
            if (isLockConflict(error)) {
                throw new errors.ConflictError({message: 'ほかの取り込みと重なりました。開き直して、入ったかを確かめてください。'});
            }
            throw error;
        }
    }
});

/** 同時の取り込みがぶつかった（MySQL のデッドロック・ロック待ちの時間切れ）。 */
const isLockConflict = (error) => {
    const code = String(error?.code || error?.original?.code || '');
    return code === 'ER_LOCK_DEADLOCK' || code === 'ER_LOCK_WAIT_TIMEOUT';
};

/** 種類が空なら行を入れる（importRows の中身。ロックの中で呼ぶ）。 */
async function insertWhenEmpty(trx, kind, rows, userId, lockForUpdate) {
    const query = trx('jichitai_assets').where('kind', kind).first();
    const existing = await (lockForUpdate ? query.forUpdate() : query);
    if (existing) {
        throw new errors.ConflictError({message: 'この一覧にはもう行があります（一度に入れるのは空のときだけです）。'});
    }
    if (rows.length === 0) {
        return 0;
    }
    const now = new Date();
    await trx('jichitai_assets').insert(rows.map(row => ({
        id: ObjectId().toHexString(),
        kind,
        sort_order: row.sort_order,
        acquired: row.acquired,
        name: row.name,
        quantity: row.quantity,
        note: row.note,
        disposed_on: null,
        created_by: userId,
        created_at: now,
        updated_at: now
    })));
    return rows.length;
}

module.exports = {
    JichitaiAsset: ghostBookshelf.model('JichitaiAsset', JichitaiAsset)
};
