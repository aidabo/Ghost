const {createNonTransactionalMigration} = require('../../utils');
const {addColumn, dropColumn} = require('../../../schema/commands');

// 花代の写真の中身の SHA-256（同じ写真を二重に登録しないための照合）。
// gallery の asset の id は上げるたびに変わるので、中身のハッシュで同じ写真を見分ける。
const PHOTO_SHA_COLUMN = {
    type: 'string',
    maxlength: 64,
    nullable: true
};

module.exports = createNonTransactionalMigration(
    async function up(knex) {
        if (!(await knex.schema.hasTable('jichitai_donations'))) {
            return;
        }
        if (!(await knex.schema.hasColumn('jichitai_donations', 'photo_sha256'))) {
            await addColumn('jichitai_donations', 'photo_sha256', knex, PHOTO_SHA_COLUMN);
        }
    },
    async function down(knex) {
        if (!(await knex.schema.hasTable('jichitai_donations'))) {
            return;
        }
        if (await knex.schema.hasColumn('jichitai_donations', 'photo_sha256')) {
            await dropColumn('jichitai_donations', 'photo_sha256', knex, PHOTO_SHA_COLUMN);
        }
    }
);
