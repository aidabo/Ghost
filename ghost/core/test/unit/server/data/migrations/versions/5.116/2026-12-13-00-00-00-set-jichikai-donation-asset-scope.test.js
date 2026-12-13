const knex = require('knex');
const should = require('should');
const migration = require('../../../../../../../core/server/data/migrations/versions/5.116/2026-12-13-00-00-00-set-jichikai-donation-asset-scope');

// 2026-12-13: 領収書・花代の写真・ひな型の owner_scope を chart_jobs から分ける。
// 対象は receipts / receipt_templates / jichitai_donations から asset_id で紐づく行だけ。
// 同じ画像が領収書と花代の両方に紐づいても、控えは 1 回だけ。down で元の scope に戻す。
describe('migration: set jichikai receipt/donation asset scope', function () {
    let db;

    beforeEach(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        await db.schema.createTable('social_media_assets', (table) => {
            table.string('id', 24).primary();
            table.string('owner_scope', 20).notNullable();
        });
        await db.schema.createTable('social_receipts', (table) => {
            table.string('asset_id', 24);
        });
        await db.schema.createTable('social_receipt_templates', (table) => {
            table.string('template_asset_id', 24);
        });
        await db.schema.createTable('jichitai_donations', (table) => {
            table.string('photo_asset_id', 24);
        });
    });

    afterEach(async function () {
        await db.destroy();
    });

    it('紐づく行だけを移し、down で元の scope に戻す', async function () {
        await db('social_media_assets').insert([
            {id: 'a'.repeat(24), owner_scope: 'chart_jobs'},
            {id: 'b'.repeat(24), owner_scope: 'user'},
            {id: 'c'.repeat(24), owner_scope: 'chart_jobs'}
        ]);
        // 同じ画像（a）が領収書と花代の両方から紐づく
        await db('social_receipts').insert([{asset_id: 'a'.repeat(24)}]);
        await db('jichitai_donations').insert([
            {photo_asset_id: 'a'.repeat(24)},
            {photo_asset_id: 'b'.repeat(24)}
        ]);

        await migration.up({connection: db});

        const scopes = await db('social_media_assets').orderBy('id').pluck('owner_scope');
        scopes.should.eql(['jichikai_receipt', 'jichikai_donation', 'chart_jobs']);

        const backup = await db('jichikai_asset_scope_backup').orderBy('asset_id');
        backup.map((row) => [row.asset_id, row.prev_owner_scope, row.migrated_to]).should.eql([
            ['a'.repeat(24), 'chart_jobs', 'jichikai_receipt'],
            ['b'.repeat(24), 'user', 'jichikai_donation']
        ]);

        await migration.down({connection: db});
        const restored = await db('social_media_assets').orderBy('id').pluck('owner_scope');
        restored.should.eql(['chart_jobs', 'user', 'chart_jobs']);
    });
});
