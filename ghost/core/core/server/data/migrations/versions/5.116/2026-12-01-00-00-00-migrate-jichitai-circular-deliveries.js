// 未リリースの間に jichitai 専用の表（jichitai_circular_deliveries）を作ってしまった DB を
// 共通の表（members_post_reads）へ寄せる。すでに共通の表がある DB では行を写してから旧表を落とす。
// 新規の DB ではどちらの旧表も無いので何もしない（init は versions/** を実行しない）。
const logging = require('@tryghost/logging');
const {createNonTransactionalMigration} = require('../../utils');

module.exports = createNonTransactionalMigration(
    async function up(connection) {
        const oldExists = await connection.schema.hasTable('jichitai_circular_deliveries');
        if (!oldExists) {
            return;
        }
        const newExists = await connection.schema.hasTable('members_post_reads');
        if (!newExists) {
            logging.info('Renaming table: jichitai_circular_deliveries -> members_post_reads');
            return connection.schema.renameTable('jichitai_circular_deliveries', 'members_post_reads');
        }
        logging.info('Copying rows: jichitai_circular_deliveries -> members_post_reads');
        const rows = await connection('jichitai_circular_deliveries').select('id', 'post_id', 'member_id', 'read_at', 'created_at');
        for (const row of rows) {
            try {
                await connection('members_post_reads').insert(row);
            } catch (error) {
                // 同じ (post_id, member_id) が既にある。写さない
            }
        }
        return connection.schema.dropTable('jichitai_circular_deliveries');
    },
    async function down() {
        // 戻さない（未リリースの表の寄せ直し）
    }
);
