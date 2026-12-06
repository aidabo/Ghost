const {createNonTransactionalMigration} = require('../../utils');
const {addColumn, dropColumn} = require('../../../schema/commands');

// 名前も公開するか（2026-12-06 の決定）。is_public とは別の印で、既定は出さない。
// 既存の is_public の行が遡って名前を出さないように、専用の列にして既定 false から始める。
const PUBLISH_NAME_COLUMN = {
    type: 'bool',
    nullable: false,
    defaultTo: false
};

module.exports = createNonTransactionalMigration(
    async function up(knex) {
        if (!(await knex.schema.hasTable('jichitai_donations'))) {
            return;
        }
        if (!(await knex.schema.hasColumn('jichitai_donations', 'publish_donor_name'))) {
            await addColumn('jichitai_donations', 'publish_donor_name', knex, PUBLISH_NAME_COLUMN);
        }
    },
    async function down(knex) {
        if (!(await knex.schema.hasTable('jichitai_donations'))) {
            return;
        }
        if (await knex.schema.hasColumn('jichitai_donations', 'publish_donor_name')) {
            await dropColumn('jichitai_donations', 'publish_donor_name', knex, PUBLISH_NAME_COLUMN);
        }
    }
);
