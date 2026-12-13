// 思い出アルバムの PDF から自動で作る DZI（携帯で拡大して見る。front docs/planning/memory-album-plan.md §13・PR 8）。
// social_ai_dzi_jobs.album_id: null 可・索引、外部キーにしない（アルバムを消した後もタイルを消す行が残るため）。
// 欄は schema.js と同じ（新しいデータベースは schema.js から作られる）。
const {createNonTransactionalMigration} = require('../../utils');
const {addColumn, dropColumn} = require('../../../schema/commands');

const TABLE = 'social_ai_dzi_jobs';
const COLUMN = {type: 'string', maxlength: 24, nullable: true, index: true};

module.exports = createNonTransactionalMigration(
    async function up(knex) {
        if (!(await knex.schema.hasTable(TABLE))) {
            return;
        }
        if (!(await knex.schema.hasColumn(TABLE, 'album_id'))) {
            await addColumn(TABLE, 'album_id', knex, COLUMN);
        }
    },
    async function down(knex) {
        if (!(await knex.schema.hasTable(TABLE))) {
            return;
        }
        if (await knex.schema.hasColumn(TABLE, 'album_id')) {
            await dropColumn(TABLE, 'album_id', knex, COLUMN);
        }
    }
);
