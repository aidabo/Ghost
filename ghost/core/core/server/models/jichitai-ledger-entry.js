const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

// 自治会の出納帳の 1 行。API は api/endpoints/utils/ledger-controller.js。
// 確定した領収書（SocialReceipt）を receipt_id で結ぶ（一意）。科目は JichitaiLedgerAccount、
// 入れた人は User。
const JichitaiLedgerEntry = ghostBookshelf.Model.extend({
    tableName: 'jichitai_ledger_entries',

    defaults() {
        return {
            id: ObjectId().toHexString(),
            source: 'manual'
        };
    },

    user() {
        return this.belongsTo('User', 'created_by');
    },

    account() {
        return this.belongsTo('JichitaiLedgerAccount', 'account_id');
    },

    receipt() {
        return this.belongsTo('SocialReceipt', 'receipt_id');
    }
});

module.exports = {
    JichitaiLedgerEntry: ghostBookshelf.model('JichitaiLedgerEntry', JichitaiLedgerEntry)
};
