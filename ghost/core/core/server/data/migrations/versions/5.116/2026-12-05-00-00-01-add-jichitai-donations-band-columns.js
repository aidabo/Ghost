const {createNonTransactionalMigration} = require('../../utils');
const {addColumn, dropColumn, addIndex, dropIndex} = require('../../../schema/commands');

// 花代（寄付）に班と写真を足す（2026-12-05 の決定。計画 jichitai-donations-photo-plan の PR 1）。
// - band_name: 班（「1班」など。自由入力。NULL は班なし）
// - photo_asset_id: 読んだ封筒の写真（gallery の「花代」project の asset）。
//   **外部キーにしない**（写真の行が先にでき、寄付の行が後。gallery の既存の決まりに合わせる）
const BAND_COLUMN = {
    type: 'string',
    maxlength: 191,
    nullable: true
};

const PHOTO_COLUMN = {
    type: 'string',
    maxlength: 24,
    nullable: true
};

module.exports = createNonTransactionalMigration(
    async function up(knex) {
        if (!(await knex.schema.hasTable('jichitai_donations'))) {
            return;
        }
        if (!(await knex.schema.hasColumn('jichitai_donations', 'band_name'))) {
            await addColumn('jichitai_donations', 'band_name', knex, BAND_COLUMN);
        }
        if (!(await knex.schema.hasColumn('jichitai_donations', 'photo_asset_id'))) {
            await addColumn('jichitai_donations', 'photo_asset_id', knex, PHOTO_COLUMN);
        }
        // 索引は「既にある」だけを許す。SQLite は commands.addIndex が SQLITE_ERROR を
        // すべて「既にある」と扱うので、こちらで IF NOT EXISTS を使う（ほかの失敗は隠さない）。
        const client = String(knex?.client?.config?.client || '');
        if (client.includes('sqlite')) {
            await knex.raw('CREATE INDEX IF NOT EXISTS jichitai_donations_band_name_index ON jichitai_donations (band_name)');
        } else {
            try {
                await addIndex('jichitai_donations', ['band_name'], knex);
            } catch (err) {
                if (!/already exist|duplicate/i.test(String(err?.message || ''))) {
                    throw err;
                }
            }
        }
    },
    async function down(knex) {
        if (!(await knex.schema.hasTable('jichitai_donations'))) {
            return;
        }
        // 途中まで当たった DB（片方だけ足りない）でも、ある列だけを消す
        const hasBand = await knex.schema.hasColumn('jichitai_donations', 'band_name');
        const hasPhoto = await knex.schema.hasColumn('jichitai_donations', 'photo_asset_id');
        if (!hasBand && !hasPhoto) {
            return;
        }
        if (hasBand) {
            try {
                await dropIndex('jichitai_donations', ['band_name'], knex);
            } catch (err) {
                // 索引が既に無い
            }
        }
        if (hasPhoto) {
            await dropColumn('jichitai_donations', 'photo_asset_id', knex, PHOTO_COLUMN);
        }
        if (hasBand) {
            await dropColumn('jichitai_donations', 'band_name', knex, BAND_COLUMN);
        }
    }
);
