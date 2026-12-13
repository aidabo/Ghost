const {createNonTransactionalMigration} = require('../../utils');

// 自治会の領収書・花代（寄付封筒）の写真・ひな型は、AI の chart job の成果物ではない。
// これまでは project 宛てのアップロードとして owner_scope='chart_jobs' で保存されていた。
// 2026-12-13 から、領収書は owner_scope='jichikai_receipt'、花代は 'jichikai_donation'
// （project_id はそれぞれ「領収書」「花代」の project）。
// 既存の行を付け替える。テナントごとに DB が分かれるので、project が無い DB では何もしない。
//
// gallery の一覧（/social/gallery/user・group・project）は chart_jobs だけを拾うため、
// 付け替えた行は gallery に出ない。領収書は receipts API の asset_url、花代は
// jichitai_donations.photo_asset_id、ひな型は receipts/template の asset_url から引く。
const TARGETS = [
    {name: '領収書', scope: 'jichikai_receipt'},
    {name: '花代', scope: 'jichikai_donation'}
];

async function projectIds(knex, name) {
    if (!(await knex.schema.hasTable('social_ai_projects'))) {
        return [];
    }
    return knex('social_ai_projects').where({name}).pluck('id');
}

module.exports = createNonTransactionalMigration(
    async function up(knex) {
        if (!(await knex.schema.hasTable('social_media_assets'))) {
            return;
        }
        for (const target of TARGETS) {
            const ids = await projectIds(knex, target.name);
            if (ids.length === 0) {
                continue;
            }
            await knex('social_media_assets')
                .whereIn('project_id', ids)
                .where({owner_scope: 'chart_jobs'})
                .update({owner_scope: target.scope});
        }
    },
    async function down(knex) {
        if (!(await knex.schema.hasTable('social_media_assets'))) {
            return;
        }
        for (const target of TARGETS) {
            const ids = await projectIds(knex, target.name);
            if (ids.length === 0) {
                continue;
            }
            await knex('social_media_assets')
                .whereIn('project_id', ids)
                .where({owner_scope: target.scope})
                .update({owner_scope: 'chart_jobs'});
        }
    }
);
