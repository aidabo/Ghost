const {combineNonTransactionalMigrations, createAddColumnMigration} = require('../../utils');

// media_avatar media jobs (front repo docs/planning/video-i2v-plan.md §8.1,
// PR 6a-G) count in the tenant's monthly video budget, next to video jobs
// (api/endpoints/utils/video-job-budget.js). Same four columns as
// 2026-11-25-00-00-06-add-video-job-cost-columns. Declared in schema.js too
// (init() does not run versions/**).
//
// Existing jobs (all translations) get no cost_month: they count in no month.
module.exports = combineNonTransactionalMigrations(
    createAddColumnMigration('social_ai_media_jobs', 'cost_month', {
        type: 'string', maxlength: 7, nullable: true, index: true
    }),
    createAddColumnMigration('social_ai_media_jobs', 'cost_estimate_micros', {
        type: 'integer', nullable: false, unsigned: true, defaultTo: 0
    }),
    createAddColumnMigration('social_ai_media_jobs', 'cost_reserved_micros', {
        type: 'integer', nullable: false, unsigned: true, defaultTo: 0
    }),
    createAddColumnMigration('social_ai_media_jobs', 'cost_actual_micros', {
        type: 'integer', nullable: true, unsigned: true
    })
);
