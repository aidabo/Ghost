// 会員の画面の言葉（ja・en・zh）を持つ。メールの言葉に使う（docs/mail-user-locale.md）。
// nullable。未設定なら今までどおりサイトの言葉。公開の口には出さない。
const {createNonTransactionalMigration} = require('../../utils');
const {addColumn, dropColumn} = require('../../../schema/commands');

const COLUMN = {
    type: 'string',
    maxlength: 6,
    nullable: true
};

module.exports = createNonTransactionalMigration(
    async function up(knex) {
        if (!(await knex.schema.hasTable('members'))) {
            return;
        }
        if (!(await knex.schema.hasColumn('members', 'locale'))) {
            await addColumn('members', 'locale', knex, COLUMN);
        }
    },
    async function down(knex) {
        if (!(await knex.schema.hasTable('members'))) {
            return;
        }
        if (await knex.schema.hasColumn('members', 'locale')) {
            await dropColumn('members', 'locale', knex, COLUMN);
        }
    }
);
