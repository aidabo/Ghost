const {createNonTransactionalMigration} = require('../../utils');

// 自治会の領収書・花代（寄付封筒）の写真・ひな型は、AI の chart job の成果物ではない。
// これまでは project 宛てのアップロードとして owner_scope='chart_jobs' で保存されていた。
// 2026-12-13 から、領収書は owner_scope='receipts'（部品は自治会に限らない）、
// 花代は 'jichikai_donation'。
//
// 対象は **領収書・花代の行から asset_id で紐づく行だけ**（project 名では選ばない）:
//   - social_receipts.asset_id（領収書の写真）
//   - social_receipt_templates.template_asset_id（ひな型の xlsx）
//   - jichitai_donations.photo_asset_id（花代の封筒）
// project 名には一意制約が無いので、同名 project に直接上げた無関係な画像は動かさない。
//
// 元の owner_scope は一時表 jichikai_asset_scope_backup に控え、down で正確に戻す。
// この表は down まで残る（消し忘れではない）。schema.js に無いので exporter の
// TABLES_ALLOWLIST にも入らず、export / schema integrity テストの対象外。
// gallery の一覧（/social/gallery/user・group・project）は chart_jobs だけを拾うため、
// 付け替えた行は gallery に出ない。領収書は receipts API の asset_url、花代は
// jichitai_donations.photo_asset_id、ひな型は receipts/template の asset_url から引く。
const BACKUP_TABLE = 'jichikai_asset_scope_backup';

const TARGETS = [
    {
        scope: 'receipts',
        linked: [
            {table: 'social_receipts', column: 'asset_id'},
            {table: 'social_receipt_templates', column: 'template_asset_id'}
        ]
    },
    {
        scope: 'jichikai_donation',
        linked: [
            {table: 'jichitai_donations', column: 'photo_asset_id'}
        ]
    }
];

async function canLink(knex, {table, column}) {
    if (!(await knex.schema.hasTable(table))) {
        return false;
    }
    return knex.schema.hasColumn(table, column);
}

const linkedIds = (knex, {table, column}) => knex(table).select(column).whereNotNull(column);

module.exports = createNonTransactionalMigration(
    async function up(knex) {
        if (!(await knex.schema.hasTable('social_media_assets'))) {
            return;
        }
        if (!(await knex.schema.hasTable(BACKUP_TABLE))) {
            await knex.schema.createTable(BACKUP_TABLE, (table) => {
                table.string('asset_id', 24).notNullable().primary();
                table.string('prev_owner_scope', 20).notNullable();
                table.string('migrated_to', 20).notNullable();
            });
        }
        for (const target of TARGETS) {
            for (const link of target.linked) {
                if (!(await canLink(knex, link))) {
                    continue;
                }
                // 変える前の scope を控える。すでに別の target で移した asset は飛ばす
                // （同じ画像が領収書と花代の両方に紐づいても、控えは 1 回だけ）。
                const candidates = knex('social_media_assets')
                    .whereIn('id', linkedIds(knex, link))
                    .whereNot({owner_scope: target.scope})
                    .whereNotIn('id', knex(BACKUP_TABLE).select('asset_id'))
                    .select('id', 'owner_scope')
                    .select(knex.raw('? as migrated_to', [target.scope]));
                await knex(BACKUP_TABLE).insert(candidates);
                // 控えに入れた行（この target 分）を付け替える。控えを先に書くので、
                // 変える前の scope が失われない。
                await knex('social_media_assets')
                    .whereIn(
                        'id',
                        knex(BACKUP_TABLE)
                            .select('asset_id')
                            .where({migrated_to: target.scope})
                    )
                    .update({owner_scope: target.scope});
            }
        }
    },
    async function down(knex) {
        if (!(await knex.schema.hasTable('social_media_assets'))) {
            return;
        }
        if (!(await knex.schema.hasTable(BACKUP_TABLE))) {
            return;
        }
        // 控えにある asset を、すべて元の scope に戻す（migrated_to では絞らない。
        // 同じ画像が両方に紐づいていても 1 行だけ控えてある）。
        const targetScopes = TARGETS.map((target) => target.scope);
        const previousScopes = await knex(BACKUP_TABLE)
            .distinct('prev_owner_scope')
            .pluck('prev_owner_scope');
        for (const previous of previousScopes) {
            await knex('social_media_assets')
                .whereIn('owner_scope', targetScopes)
                .whereIn(
                    'id',
                    knex(BACKUP_TABLE)
                        .select('asset_id')
                        .where({prev_owner_scope: previous})
                )
                .update({owner_scope: String(previous)});
        }
        await knex.schema.dropTable(BACKUP_TABLE);
    }
);
