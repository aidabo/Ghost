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

    /** 一覧（種類ごと・並び順）。kind が無ければ両方。 */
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
     * @param {'property'|'equipment'} kind
     * @param {Array<{sort_order: number, acquired: string, name: string, quantity: string, note: string}>} rows
     * @returns {Promise<number>} 入れた行の数
     */
    async importRows(kind, rows, userId = null) {
        return await ghostBookshelf.knex.transaction(async (trx) => {
            const existing = await trx('jichitai_assets').where('kind', kind).first();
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
        });
    }
});

module.exports = {
    JichitaiAsset: ghostBookshelf.model('JichitaiAsset', JichitaiAsset)
};
