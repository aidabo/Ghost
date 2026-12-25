const {createAddColumnMigration} = require('../../utils');

// social_receipts.direction（出金 expense か入金 income か）。帳面には入金伝票も貼ってあるので、
// 確定して出納帳に渡すときに入金として渡せるようにする。今ある行はみな出金（これまでの扱いと同じ）。
module.exports = createAddColumnMigration('social_receipts', 'direction', {
    type: 'string',
    maxlength: 16,
    nullable: false,
    defaultTo: 'expense'
});
