const logging = require('@tryghost/logging');
const {createNonTransactionalMigration} = require('../../utils');

// social_receipts.extract_error（読めなかった理由の種類だけ）。
// 最初の表の migration を先に当てた DB には列が無いので、足す（新しい DB は schema.js で持っている）。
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
    async function down(knex) {
        if (await knex.schema.hasTable('social_receipts') && await knex.schema.hasColumn('social_receipts', 'extract_error')) {
            await knex.schema.alterTable('social_receipts', (table) => {
                table.dropColumn('extract_error');
            });
        }
    }
);
