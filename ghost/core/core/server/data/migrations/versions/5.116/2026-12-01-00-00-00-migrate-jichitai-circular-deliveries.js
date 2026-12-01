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
        // **DB の INSERT IGNORE は使わない**（MySQL は主キー衝突や外部キー違反も黙って飛ばすため）。
        // 新しい表に既にある (post_id, member_id) だけを先に調べて除き、残りを普通に insert する。
        // それ以外の失敗は投げて、旧表を残したまま migration を止める。
        const existing = await connection('members_post_reads').select('post_id', 'member_id');
        const seen = new Set(existing.map(row => `${row.post_id}:${row.member_id}`));
        const rows = (await connection('jichitai_circular_deliveries')
            .select('id', 'post_id', 'member_id', 'read_at', 'created_at'))
            .filter(row => !seen.has(`${row.post_id}:${row.member_id}`));
        // 1 回の SQL に載せる行数を抑える（SQLite のプレースホルダ上限への備え）
        const CHUNK = 200;
        for (let index = 0; index < rows.length; index += CHUNK) {
            await connection('members_post_reads').insert(rows.slice(index, index + CHUNK));
        }
        return connection.schema.dropTable('jichitai_circular_deliveries');
    },
    async function down() {
        // 戻さない（未リリースの表の寄せ直し）
    }
);
