// 使っていない Publishing の表 publish_posts と、その権限（object_type publishcontent）を消す。
// front は /api/publish/content・PublishingHostDataSource・AI 検索の publish_content を消した（配布は front が先）。
// 本番では使っておらず、データも無い（ユーザー確認 2026-12-05）。
// - publishcontent の権限と、それを指す役割との結び付き（permissions_roles）・ユーザーへの直接の付与（permissions_users）を消す。無ければ何もしない。
// - 表が在るときだけ DROP する。何度流しても同じ。
// - 戻せない（irreversible）: down で空の表を作り直してもデータは戻らない。
const logging = require('@tryghost/logging');
const {createIrreversibleMigration} = require('../../utils');
const {commands} = require('../../../schema');

const TABLES = ['publish_posts'];

// fixtures.json と古い migration（2026-06-26・2026-10-02）が足した権限の object_type
const PERMISSION_OBJECT_TYPES = ['publishcontent'];

module.exports = createIrreversibleMigration(async function up(connection) {
    const permissionIds = (await connection('permissions').whereIn('object_type', PERMISSION_OBJECT_TYPES).select('id')).map(row => row.id);
    if (permissionIds.length > 0) {
        // permissions を消す前に、それを指す行を消す（孤立した行を残さない）
        const grants = await connection('permissions_roles').whereIn('permission_id', permissionIds).del();
        const userGrants = await connection('permissions_users').whereIn('permission_id', permissionIds).del();
        const permissions = await connection('permissions').whereIn('id', permissionIds).del();
        logging.info(`Removed publishcontent permissions: ${permissions} (role grants: ${grants}, user grants: ${userGrants})`);
    } else {
        logging.warn('Skipping removing publishcontent permissions - none found');
    }

    const [table] = TABLES;
    if (!await connection.schema.hasTable(table)) {
        logging.warn(`Skipping dropping table: ${table} - table does not exist`);
        return;
    }
    logging.info(`Dropping table: ${table}`);
    await commands.deleteTable(table, connection);
});

// permission-migrations-parity.test.js が「古い migration が足した publishcontent の権限は、もう fixtures に無くてよい」と読む
module.exports.removedPermissionObjectTypes = PERMISSION_OBJECT_TYPES;
module.exports.droppedTables = TABLES;
