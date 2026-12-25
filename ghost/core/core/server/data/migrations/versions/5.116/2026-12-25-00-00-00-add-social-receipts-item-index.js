const logging = require('@tryghost/logging');
const errors = require('@tryghost/errors');
const {createNonTransactionalMigration} = require('../../utils');
const {addUnique, dropUnique} = require('../../../schema/commands');

// social_receipts.item_index（1 枚の写真の中の何件目か・0 から）。
// 帳面の 1 ページに領収書・出金伝票を何枚も貼った写真を、1 件ずつの行にするため、
// 一意を asset_id だけから (asset_id, item_index) に変える。今ある行はみな 0 になるので、重なりは出ない。
// 名前は knex の既定のまま（schema.js の @@UNIQUE_CONSTRAINTS@@ と同じ名前になる。新しい DB と同じ形）。
// 順番: 新しい一意を先に足してから古い一意を外す（MySQL の外部キーが asset_id の索引を使い続けられるように。
// asset_id には別に index もある）。addUnique / dropUnique は、在る・無いを飛ばす。
// down: 2 件目より後の行があると古い一意に戻せないので、その行があれば止める（行は消さない）。
const TABLE = 'social_receipts';

module.exports = createNonTransactionalMigration(
    async function up(knex) {
        if (!(await knex.schema.hasTable(TABLE))) {
            logging.warn(`${TABLE} does not exist; skipping item_index`);
            return;
        }
        if (!(await knex.schema.hasColumn(TABLE, 'item_index'))) {
            await knex.schema.alterTable(TABLE, (table) => {
                table.integer('item_index').unsigned().notNullable().defaultTo(0);
            });
        }
        await addUnique(TABLE, ['asset_id', 'item_index'], knex);
        await dropUnique(TABLE, ['asset_id'], knex);
    },
    async function down(knex) {
        if (!(await knex.schema.hasTable(TABLE)) || !(await knex.schema.hasColumn(TABLE, 'item_index'))) {
            return;
        }
        const extra = await knex(TABLE).where('item_index', '>', 0).count({count: 'id'}).first();
        if (Number(extra && extra.count) > 0) {
            throw new errors.InternalServerError({message: `${TABLE} has rows with item_index > 0; cannot go back to a unique asset_id`});
        }
        await addUnique(TABLE, ['asset_id'], knex);
        await dropUnique(TABLE, ['asset_id', 'item_index'], knex);
        await knex.schema.alterTable(TABLE, (table) => {
            table.dropColumn('item_index');
        });
    }
);
