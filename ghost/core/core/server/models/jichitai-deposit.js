// 会費の入金（銀行への入金。計画 5.3）。
// 回ごとに複数行（同じ回に分けて振り込むことがある）。手数料は引いて集金の合計と突き合わせる。
const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

const JichitaiDeposit = ghostBookshelf.Model.extend({
    tableName: 'jichitai_deposits',
    defaults() {
        return {
            id: ObjectId().toHexString(),
            amount: 0,
            fee: 0,
            memo: ''
        };
    }
}, {
    permittedAttributes: [
        'id', 'round_id', 'received_on', 'amount', 'fee', 'memo', 'created_by', 'created_at', 'updated_at'
    ],

    /** 机の一覧（回で絞る。入金日の新しい順）。 */
    async list(roundId) {
        return await ghostBookshelf.knex('jichitai_deposits')
            .select('id', 'round_id', 'received_on', 'amount', 'fee', 'memo', 'created_by', 'created_at')
            .where('round_id', roundId)
            .orderBy([{column: 'received_on', order: 'desc'}, {column: 'created_at', order: 'desc'}]);
    }
});

module.exports = {
    JichitaiDeposit: ghostBookshelf.model('JichitaiDeposit', JichitaiDeposit)
};
