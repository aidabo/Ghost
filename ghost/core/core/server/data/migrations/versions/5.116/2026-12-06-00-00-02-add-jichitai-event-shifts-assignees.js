// 当日表に担当者の名前を足す（2026-12-06 の決定: 当日表は名前も出す）。
// 公開の印（is_public）の行だけ、公開の口が名前を返す。
const {createNonTransactionalMigration} = require('../../utils');
const {addColumn, dropColumn} = require('../../../schema/commands');

const COLUMN = {
    type: 'string',
    maxlength: 1000,
    nullable: false,
    defaultTo: ''
};

module.exports = createNonTransactionalMigration(
    async function up(knex) {
        if (!(await knex.schema.hasTable('jichitai_event_shifts'))) {
            return;
        }
        if (!(await knex.schema.hasColumn('jichitai_event_shifts', 'assignees'))) {
            await addColumn('jichitai_event_shifts', 'assignees', knex, COLUMN);
        }
    },
    async function down(knex) {
        if (!(await knex.schema.hasTable('jichitai_event_shifts'))) {
            return;
        }
        if (await knex.schema.hasColumn('jichitai_event_shifts', 'assignees')) {
            await dropColumn('jichitai_event_shifts', 'assignees', knex, COLUMN);
        }
    }
);
