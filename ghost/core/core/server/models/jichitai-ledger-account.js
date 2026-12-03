const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

// 自治会の出納帳の科目。1 行 = 1 科目（年度ごと）。API は api/endpoints/utils/ledger-controller.js。
// 資料の 22 科目を初期値にする（10.16）。
const JichitaiLedgerAccount = ghostBookshelf.Model.extend({
    tableName: 'jichitai_ledger_accounts',

    defaults() {
        return {
            id: ObjectId().toHexString(),
            sort_order: 0
        };
    }
});

module.exports = {
    JichitaiLedgerAccount: ghostBookshelf.model('JichitaiLedgerAccount', JichitaiLedgerAccount)
};
