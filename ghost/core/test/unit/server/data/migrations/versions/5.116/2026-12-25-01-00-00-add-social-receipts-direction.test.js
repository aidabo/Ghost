const knex = require('knex');
const should = require('should');
const commands = require('../../../../../../../core/server/data/schema/commands');
const schema = require('../../../../../../../core/server/data/schema/schema');
const migration = require('../../../../../../../core/server/data/migrations/versions/5.116/2026-12-25-01-00-00-add-social-receipts-direction');

// 領収書の出金・入金（direction）。今ある行は出金（expense）になる。
describe('migration: add social_receipts.direction', function () {
    let db;

    // 前の形の表（direction が無い）。外部キーは sqlite の試験では外す。
    const createOldTable = async () => {
        const columns = Object.fromEntries(Object.entries(schema.social_receipts)
            .filter(([key]) => key !== 'direction')
            .map(([key, value]) => [key, value && value.references ? {...value, references: undefined, setNullDelete: undefined} : value]));
        await commands.createTable('social_receipts', db, columns);
    };

    beforeEach(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
    });

    afterEach(async function () {
        await db.destroy();
    });

    it('欄を足して今の行を expense にする。欄は schema.js と同じ。2 回目は飛ばす。down で消える', async function () {
        await createOldTable();
        await db('social_receipts').insert({id: 'r1', status: 'confirmed', source: 'ai', created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00'});

        await migration.up({connection: db});
        Object.keys(await db('social_receipts').columnInfo()).sort()
            .should.eql(Object.keys(schema.social_receipts).filter(key => !key.startsWith('@@')).sort());
        (await db('social_receipts').where({id: 'r1'}).first()).direction.should.equal('expense');

        // 2 回目は飛ばす（人が入金にした行を出金で上書きしない）
        await db('social_receipts').where({id: 'r1'}).update({direction: 'income'});
        await migration.up({connection: db});
        (await db('social_receipts').where({id: 'r1'}).first()).direction.should.equal('income');

        // 新しい行も direction を書かなければ出金
        await db('social_receipts').insert({id: 'r2', status: 'uploaded', source: 'ai', created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00'});
        (await db('social_receipts').where({id: 'r2'}).first()).direction.should.equal('expense');

        await migration.down({connection: db});
        should.not.exist((await db('social_receipts').columnInfo()).direction);
        // 戻しても行は消えない
        (await db('social_receipts').select('id').orderBy('id')).map(r => r.id).should.eql(['r1', 'r2']);
    });
});
