const logging = require('@tryghost/logging');
const {createNonTransactionalMigration} = require('../../utils');

// social_receipts.extract_error（読めなかった理由の種類だけ）。
// up: 最初の表の migration を先に当てた DB（列が無い）だけに足す。新しい DB は schema.js が持っているので何もしない。
// down: **何もしない**。この列は schema.js の列なので、この修復 migration を戻しても消さない
//       （新規 DB では up が何もしていないのに down で消すと、schema と食い違うため）。
module.exports = createNonTransactionalMigration(
    async function up(knex) {
        if (!(await knex.schema.hasTable('social_receipts'))) {
            logging.warn('social_receipts does not exist; skipping extract_error column');
            return;
        }
        if (await knex.schema.hasColumn('social_receipts', 'extract_error')) {
            return;
        }
        await knex.schema.alterTable('social_receipts', (table) => {
            table.string('extract_error', 32).nullable();
        });
    },
    async function down() {
        // 何もしない（この列は schema.js の列。up が足していない DB からも消さない）
    }
);
