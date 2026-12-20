// 自治会の花代（寄付。計画 15.3）。
//
// - 机: 全部の列（寄付者名・メモ・公開の印）。金額別の一覧と札に使う
// - 公開の口: **is_public が真の行だけ**、金額・種類・行事・品物を返す。
//   名前は **publish_donor_name の行だけ**（2026-12-06 の決定。行ごとの専用の印。既定は伏せる）。
//   メモ・日付・班・印そのものは返さない
const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

/** 公開の口が返す列（公開の境界。変えるときはテストもこの定数を見る） */
const PUBLIC_COLUMNS = ['event', 'donor_name', 'publish_donor_name', 'amount', 'kind', 'item'];

const JichitaiDonation = ghostBookshelf.Model.extend({
    tableName: 'jichitai_donations',
    defaults() {
        return {
            id: ObjectId().toHexString(),
            event: '',
            donor_name: '',
            amount: 0,
            kind: 'cash',
            note: '',
            is_public: false
        };
    }
}, {
    permittedAttributes: [
        'id', 'event', 'donor_name', 'amount', 'kind', 'item', 'note', 'is_public',
        'received_on', 'band_name', 'photo_asset_id', 'photo_sha256', 'publish_donor_name', 'created_by', 'created_at', 'updated_at'
    ],

    /**
     * 机の一覧（行事 → 班 → 金額の大きい順 → 作った順）。is_public は 0/1 で返るので真偽にそろえる
     * （add/edit の応答と合わせる）。班が NULL の行は、MySQL も SQLite も班の先頭に並ぶ
     * （画面は「（班なし）」の見出しで出す）。
     */
    async list() {
        const rows = await ghostBookshelf.knex('jichitai_donations')
            .select('id', 'event', 'donor_name', 'amount', 'kind', 'item', 'note', 'is_public', 'received_on', 'band_name', 'photo_asset_id', 'photo_sha256', 'publish_donor_name')
            .orderBy([{column: 'event', order: 'asc'}, {column: 'band_name', order: 'asc'}, {column: 'amount', order: 'desc'}, {column: 'created_at', order: 'asc'}]);
        return rows.map(row => ({
            ...row,
            is_public: Boolean(row.is_public),
            publish_donor_name: Boolean(row.publish_donor_name)
        }));
    },

    /**
     * 公開の口。is_public の行だけ。
     * **名前は publish_donor_name の行だけ返す**（2026-12-06 の決定。is_public だけでは名前を出さない。
     * 既存の公開の行が遡って名前を出さないように、専用の印で行ごとに選ぶ）。
     * 名前を出さない行は donor_name を null にして返す。印（publish_donor_name）も返す
     * （Host が画面側でもう一度確かめるための二重の守り）。班・メモ・日付は返さない。
     */
    async listPublic() {
        const rows = await ghostBookshelf.knex('jichitai_donations')
            .select(...PUBLIC_COLUMNS)
            .where('is_public', true)
            .orderBy([{column: 'event', order: 'asc'}, {column: 'amount', order: 'desc'}]);
        return rows.map(row => ({
            event: row.event,
            donor_name: row.publish_donor_name ? row.donor_name : null,
            publish_donor_name: Boolean(row.publish_donor_name),
            amount: row.amount,
            kind: row.kind,
            item: row.item
        }));
    }
});

module.exports = {
    JichitaiDonation: ghostBookshelf.model('JichitaiDonation', JichitaiDonation),
    PUBLIC_COLUMNS
};
