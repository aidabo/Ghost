// 自治会の役員の名簿（表示のためだけ。権限の判定には使わない。2026-12-01 決定）。
//
// 電話（tel）は**この表にだけ**置く（サイト設定 my_config は Content API の公開の settings に出るため）。
// - 読者面（未ログイン）: 役職・名前だけ
// - 読者面（会員セッションあり）: tel_consent（本人の同意）がある行だけ電話を返す
// - 机（staff セッション）: 名簿の管理用に全部（電話・同意・メモ）を返す
// メモ（note）は読者面には返さない（4.1・4.2・13.5・未決 21）。
const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

const JichitaiOfficer = ghostBookshelf.Model.extend({
    tableName: 'jichitai_officers',

    defaults() {
        return {
            id: ObjectId().toHexString(),
            role: '',
            tel: '',
            tel_consent: false,
            note: '',
            term: '',
            sort_order: 0
        };
    }
}, {
    permittedAttributes: [
        'id', 'role', 'name', 'tel', 'tel_consent', 'note', 'term', 'sort_order', 'created_at', 'updated_at'
    ],

    /**
     * 読者面の一覧（新しい順ではなく、名簿の並び＝sort_order → 作った順）。
     * `withTel` が false のときは電話を返さない（未ログイン）。true でも同意の行だけ。
     * メモはどちらでも返さない（画面に出さない決まり）。
     */
    async listForReader({withTel} = {}) {
        // 未ログインのときは **tel 列を DB から読まない**（「返さない」を構造で保証する）
        const columns = withTel ? ['id', 'role', 'name', 'tel', 'tel_consent'] : ['id', 'role', 'name'];
        const rows = await ghostBookshelf.knex('jichitai_officers')
            .select(...columns)
            .orderBy([{column: 'sort_order', order: 'asc'}, {column: 'created_at', order: 'asc'}]);
        return rows
            .filter(row => String(row.name || '').trim())
            .map(row => ({
                id: row.id,
                role: row.role || '',
                name: row.name || '',
                tel: withTel && row.tel_consent ? String(row.tel || '') : ''
            }));
    },

    /** 机の一覧（staff）。電話・同意・メモも返す。 */
    async listForDesk() {
        return await ghostBookshelf.knex('jichitai_officers')
            .select('id', 'role', 'name', 'tel', 'tel_consent', 'note', 'term', 'sort_order', 'created_at', 'updated_at')
            .orderBy([{column: 'sort_order', order: 'asc'}, {column: 'created_at', order: 'asc'}]);
    }
});

module.exports = {
    JichitaiOfficer: ghostBookshelf.model('JichitaiOfficer', JichitaiOfficer)
};
