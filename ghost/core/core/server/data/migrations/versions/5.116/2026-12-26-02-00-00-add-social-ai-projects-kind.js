const {
    combineNonTransactionalMigrations,
    createAddColumnMigration,
    createNonTransactionalMigration
} = require('../../utils');

// project の内部区分。通常の一覧・選択肢は kind='standard' だけを返す（新しい DB は
// schema.js から作られ、既存 DB はこの migration で列を足して既存行を分類する）。
// - family_workspace: 家族の既定 project（default_group_id あり。既存1件の昇格分も含む。
//   DB を直接更新して kind='standard' に戻せば通常一覧に戻る。edit API は kind を受け付けない）
// - legacy_destination: 旧 simple screen の公開用自動作成 project（description='destination:public'）
// - system: 領収書・花代の固定 project（既知の説明で判別）
// 目印の無い一般グループ自動作成 project（<グループ名>の記録）は自動で決めない。
// 01-ghost-front（jibunsee-react）リポジトリの docs/operations/social-ai-project-kind-audit.md の手順で人が確認してから更新する。
module.exports = combineNonTransactionalMigrations(
    createAddColumnMigration('social_ai_projects', 'kind', {
        type: 'string',
        maxlength: 32,
        nullable: false,
        defaultTo: 'standard',
        index: true
    }),
    createNonTransactionalMigration(
        async function up(knex) {
            if (!(await knex.schema.hasTable('social_ai_projects'))) {
                return;
            }
            await knex('social_ai_projects')
                .whereNotNull('default_group_id')
                .where({kind: 'standard'})
                .update({kind: 'family_workspace'});
            await knex('social_ai_projects')
                .where({description: 'destination:public', kind: 'standard'})
                .update({kind: 'legacy_destination'});
            await knex('social_ai_projects')
                .where({name: '領収書', group_id: null, kind: 'standard'})
                .where('description', 'like', '領収書の写真%')
                .update({kind: 'system'});
            await knex('social_ai_projects')
                .where({name: '花代', group_id: null, kind: 'standard'})
                .where('description', 'like', '花代（寄付）の封筒の写真%')
                .update({kind: 'system'});
        },
        async function down() {
            // 列は次の down（createAddColumnMigration）で消す。分類の戻しは不要。
        }
    )
);
