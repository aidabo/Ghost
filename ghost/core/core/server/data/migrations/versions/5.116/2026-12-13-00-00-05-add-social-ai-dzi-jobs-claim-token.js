// 思い出アルバムの DZI（携帯で拡大して見る。front docs/planning/memory-album-plan.md §13・PR 8）。
// social_ai_dzi_jobs.claim_token: claim の応答だけで渡す鍵。worker id は read で見えるので、これが無いと
// ジョブ id と worker id を知る別の integration が完了にできる。欄は schema.js と同じ。
const {createNonTransactionalMigration} = require('../../utils');
const {addColumn, dropColumn} = require('../../../schema/commands');

const TABLE = 'social_ai_dzi_jobs';
const COLUMN = {type: 'string', maxlength: 36, nullable: true};

module.exports = createNonTransactionalMigration(
    async function up(knex) {
        if (!(await knex.schema.hasTable(TABLE))) {
            return;
        }
        if (!(await knex.schema.hasColumn(TABLE, 'claim_token'))) {
            await addColumn(TABLE, 'claim_token', knex, COLUMN);
        }
    },
    async function down(knex) {
        if (!(await knex.schema.hasTable(TABLE))) {
            return;
        }
        if (await knex.schema.hasColumn(TABLE, 'claim_token')) {
            await dropColumn(TABLE, 'claim_token', knex, COLUMN);
        }
    }
);
