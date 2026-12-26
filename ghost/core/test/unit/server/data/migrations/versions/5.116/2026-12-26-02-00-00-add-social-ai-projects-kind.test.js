const knex = require('knex');
const should = require('should');
const commands = require('../../../../../../../core/server/data/schema/commands');
const schema = require('../../../../../../../core/server/data/schema/schema');
const migration = require('../../../../../../../core/server/data/migrations/versions/5.116/2026-12-26-02-00-00-add-social-ai-projects-kind');
const projectUtil = require('../../../../../../../core/server/api/endpoints/utils/social-ai-projects');

// project の内部区分 kind。通常の一覧に出さない project を既存 DB でも分類する。
// 目印の無い一般グループ自動作成 project は自動で決めず standard のまま残す。
describe('migration: add social_ai_projects.kind', function () {
    let db;
    const base = {
        name: 'project', description: null, tags: '[]', status: 'draft', user_id: null, group_id: null,
        default_group_id: null, created_at: '2026-01-01 00:00:00', created_by: 'u1',
        updated_at: '2026-01-01 00:00:00', updated_by: 'u1'
    };
    const row = (id, extra = {}) => ({id, ...base, ...extra});

    beforeEach(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        const columns = Object.fromEntries(
            Object.entries(schema.social_ai_projects)
                .filter(([key]) => key !== 'kind')
                .map(([key, value]) => [key, value && value.references
                    ? {...value, references: undefined, cascadeDelete: undefined, setNullDelete: undefined}
                    : value])
        );
        await commands.createTable('social_ai_projects', db, columns);
    });

    afterEach(async function () {
        await db.destroy();
    });

    it('欄を足して既存行を分類し、イベントなし・判別できない行は standard のまま残す。down で欄だけ消える', async function () {
        await db('social_ai_projects').insert([
            row('p-family', {name: '田中家の記録', group_id: 'g1', default_group_id: 'g1'}),
            row('p-public', {name: '太郎の公開', description: 'destination:public'}),
            row('p-receipt', {name: '領収書', description: '領収書の写真（テナントで 1 つ。年度では分けない）'}),
            row('p-donation', {name: '花代', description: '花代（寄付）の封筒の写真（テナントで 1 つ。行事・班では分けない）'}),
            row('p-group-unmarked', {name: 'クラブの記録', group_id: 'g2'}),
            row('p-user-standard', {name: '領収書', description: '自分用の領収書整理'}),
            row('p-standard', {name: '旅行の計画'})
        ]);

        await migration.up({connection: db});

        Object.keys(await db('social_ai_projects').columnInfo()).sort()
            .should.eql(Object.keys(schema.social_ai_projects).filter(key => !key.startsWith('@@')).sort());
        const kinds = Object.fromEntries((await db('social_ai_projects').select('id', 'kind')).map(r => [r.id, r.kind]));
        kinds.should.eql({
            'p-family': 'family_workspace',
            'p-public': 'legacy_destination',
            'p-receipt': 'system',
            'p-donation': 'system',
            'p-group-unmarked': 'standard',
            'p-user-standard': 'standard',
            'p-standard': 'standard'
        });

        // 2 回目も壊さない（すでに分類された行はそのまま）
        await db('social_ai_projects').where({id: 'p-standard'}).update({kind: 'system'});
        await migration.up({connection: db});
        (await db('social_ai_projects').where({id: 'p-standard'}).first()).kind.should.equal('system');

        // 作成時の自動判定（add）と同じ名前・説明の組で system になる
        projectUtil.inferSystemProjectKind({name: '領収書', description: '領収書の写真（テナントで 1 つ。年度では分けない）'}).should.equal('system');
        projectUtil.inferSystemProjectKind({name: '花代', description: '花代（寄付）の封筒の写真（テナントで 1 つ。行事・班では分けない）'}).should.equal('system');
        should.not.exist(projectUtil.inferSystemProjectKind({name: '領収書', description: '自分用の領収書整理'}));
        should.not.exist(projectUtil.inferSystemProjectKind({name: '領収書', groupId: 'g1', description: '領収書の写真（テナントで 1 つ。年度では分けない）'}));

        await migration.down({connection: db});
        should.not.exist((await db('social_ai_projects').columnInfo()).kind);
    });
});
