const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

// 自治会の年度の決まり（開始月・前年度繰越）。1 行 = 1 年度。
// 年度の導出（entry_date → fiscal_year）は api/endpoints/utils/ledger-controller.js。
const JichitaiFiscalYear = ghostBookshelf.Model.extend({
    tableName: 'jichitai_fiscal_years',

    defaults() {
        return {
            id: ObjectId().toHexString(),
            start_month: 4,
            opening_balance: 0
        };
    }
});

module.exports = {
    JichitaiFiscalYear: ghostBookshelf.model('JichitaiFiscalYear', JichitaiFiscalYear)
};
