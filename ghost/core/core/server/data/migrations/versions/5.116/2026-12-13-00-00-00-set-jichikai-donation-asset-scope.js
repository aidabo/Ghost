const {createNonTransactionalMigration} = require('../../utils');

// 自治会の領収書・花代（寄付封筒）の写真・ひな型は、AI の chart job の成果物ではない。
// これまでは project 宛てのアップロードとして owner_scope='chart_jobs' で保存されていた。
// 2026-12-13 から、領収書は owner_scope='jichikai_receipt'、花代は 'jichikai_donation'。
//
// 対象は 2 つの経路の和:
//   1. 「領収書」「花代」project に **直接** 上げた行（job の列が空の行だけ。
//      同名 project に AI の job が成果物を置いていても動かさない）
//   2. 領収書・花代の行から **asset_id で紐づく** 行
//      （social_receipts.asset_id・social_receipt_templates.template_asset_id・
//       jichitai_donations.photo_asset_id。project の外の asset も拾う）
// project が無い DB・表が無い DB では、その分は何もしない（テナントごとに DB が分かれる）。
//
// gallery の一覧（/social/gallery/user・group・project）は chart_jobs だけを拾うため、
// 付け替えた行は gallery に出ない。領収書は receipts API の asset_url、花代は
// jichitai_donations.photo_asset_id、ひな型は receipts/template の asset_url から引く。
const TARGETS = [
    {
        scope: 'jichikai_receipt',
        projectName: '領収書',
        linked: [
            {table: 'social_receipts', column: 'asset_id'},
            {table: 'social_receipt_templates', column: 'template_asset_id'}
        ]
    },
    {
        scope: 'jichikai_donation',
        projectName: '花代',
        linked: [
            {table: 'jichitai_donations', column: 'photo_asset_id'}
        ]
    }
];

async function projectIds(knex, name) {
    if (!(await knex.schema.hasTable('social_ai_projects'))) {
        return [];
    }
    return knex('social_ai_projects').where({name}).pluck('id');
}

async function linkedAssetIds(knex, {table, column}) {
    if (!(await knex.schema.hasTable(table))) {
        return [];
    }
    if (!(await knex.schema.hasColumn(table, column))) {
        return [];
    }
    return knex(table).whereNotNull(column).pluck(column);
}

module.exports = createNonTransactionalMigration(
    async function up(knex) {
        if (!(await knex.schema.hasTable('social_media_assets'))) {
            return;
        }
        for (const target of TARGETS) {
            const projects = await projectIds(knex, target.projectName);
            if (projects.length > 0) {
                // 直接 upload の行だけ（AI の chart job / news job の成果物は動かさない）
                await knex('social_media_assets')
                    .whereIn('project_id', projects)
                    .where({owner_scope: 'chart_jobs'})
                    .whereNull('chart_job_id')
                    .whereNull('news_job_id')
                    .update({owner_scope: target.scope});
            }
            for (const link of target.linked) {
                const ids = await linkedAssetIds(knex, link);
                if (ids.length === 0) {
                    continue;
                }
                await knex('social_media_assets')
                    .whereIn('id', ids)
                    .whereNot({owner_scope: target.scope})
                    .update({owner_scope: target.scope});
            }
        }
    },
    async function down(knex) {
        if (!(await knex.schema.hasTable('social_media_assets'))) {
            return;
        }
        // 戻す先は chart_jobs（もとの scope が user だった行も chart_jobs に寄る。
        // down は緊急時のみ。正確な戻しが要るなら asset ごとの控えを別に取る）。
        for (const target of TARGETS) {
            const ids = new Set();
            for (const projectId of await projectIds(knex, target.projectName)) {
                const rows = await knex('social_media_assets')
                    .where({project_id: projectId, owner_scope: target.scope})
                    .pluck('id');
                rows.forEach((id) => ids.add(id));
            }
            for (const link of target.linked) {
                const linked = await linkedAssetIds(knex, link);
                if (linked.length > 0) {
                    const rows = await knex('social_media_assets')
                        .whereIn('id', linked)
                        .where({owner_scope: target.scope})
                        .pluck('id');
                    rows.forEach((id) => ids.add(id));
                }
            }
            if (ids.size > 0) {
                await knex('social_media_assets')
                    .whereIn('id', [...ids])
                    .update({owner_scope: 'chart_jobs'});
            }
        }
    }
);
