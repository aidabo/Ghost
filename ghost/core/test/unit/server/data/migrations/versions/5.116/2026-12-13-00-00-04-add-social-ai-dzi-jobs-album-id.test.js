const knex = require('knex');
const should = require('should');
const commands = require('../../../../../../../core/server/data/schema/commands');
const schema = require('../../../../../../../core/server/data/schema/schema');
const migration = require('../../../../../../../core/server/data/migrations/versions/5.116/2026-12-13-00-00-04-add-social-ai-dzi-jobs-album-id');

// 携帯で拡大して見る（memory-album-plan §13・PR 8）。前からある表に album_id を足す。欄は schema.js と同じ。
describe('migration: add social_ai_dzi_jobs.album_id', function () {
    let db;

    beforeEach(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
    });

    afterEach(async function () {
        await db.destroy();
    });

    it('前の表に欄を足し、2 回目は飛ばし、down で外す。足した後の欄は schema.js と同じ', async function () {
        const columns = Object.fromEntries(Object.entries(schema.social_ai_dzi_jobs)
            .filter(([key]) => key !== 'album_id' && key !== 'claim_token')
            .map(([key, value]) => [key, value && value.references ? {...value, references: undefined, cascadeDelete: undefined, setNullDelete: undefined} : value]));
        await commands.createTable('social_ai_dzi_jobs', db, columns);
        (await db.schema.hasColumn('social_ai_dzi_jobs', 'album_id')).should.equal(false);

        await migration.up({connection: db});
        Object.keys(await db('social_ai_dzi_jobs').columnInfo()).sort()
            .should.eql(Object.keys(schema.social_ai_dzi_jobs).filter(key => key !== '@@INDEXES@@' && key !== 'claim_token').sort());
        await migration.up({connection: db});

        await migration.down({connection: db});
        (await db.schema.hasColumn('social_ai_dzi_jobs', 'album_id')).should.equal(false);
    });

    it('表が無ければ何もしない', async function () {
        await migration.up({connection: db});
        (await db.schema.hasTable('social_ai_dzi_jobs')).should.equal(false);
    });
});
