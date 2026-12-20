// 前の版の表（1 枚 = 1 行の jichitai_ai_photo_reads）を消す。
// 新しい表は月ごとの合計（jichitai_ai_photo_months）。前の版を当てた手元の DB だけに残る。
const {createNonTransactionalMigration} = require('../../utils');

const TABLE = 'jichitai_ai_photo_reads';

module.exports = createNonTransactionalMigration(
    async function up(knex) {
        if (await knex.schema.hasTable(TABLE)) {
            await knex.schema.dropTable(TABLE);
        }
    },
    async function down() {
        // 戻さない（前の版の表はもう使わない）
    }
);
