// プロジェクトのギャラリーの一覧（GET /social/gallery/project）の行に、chart の人物の画像の人物を付ける:
// person_name（chart の job と画像を結ぶ表の person_name）と person_note（同じ表の caption。worker が
// chart の CSV の肩書・メモを入れる）。思い出アルバムの名札に使う（front の projectAlbum.ts）。
// 返すのは名前と説明だけで、job は返さない。見える範囲の決まりは変えない。
const assert = require('assert/strict');
const sinon = require('sinon');
const knex = require('knex');
const models = require('../../../../core/server/models');
const staffScope = require('../../../../core/server/api/endpoints/utils/staff-scope');
const {tables: schema} = require('../../../../core/server/data/schema');

const PROJECT = '0000000000000000000000p1';
const JOB = '0000000000000000000000c1';
const JOB2 = '0000000000000000000000c2';
const NOW = new Date('2026-12-14T00:00:00Z');
const LATER = new Date('2026-12-14T01:00:00Z');

const createTable = (db, name) => db.schema.createTable(name, (t) => {
    Object.entries(schema[name]).forEach(([column, spec]) => {
        if (column.startsWith('@@')) {
            return;
        }
        if (spec.type === 'dateTime') {
            t.dateTime(column);
        } else if (spec.type === 'integer' || spec.type === 'bigInteger') {
            t.integer(column);
        } else if (spec.type === 'boolean') {
            t.boolean(column);
        } else {
            t.text(column);
        }
    });
});

describe('Social gallery: project listing returns the chart person of a portrait (person_name, person_note)', function () {
    let db;
    let endpoint;
    let originalKnex;

    before(async function () {
        models.init();
        endpoint = require('../../../../core/server/api/endpoints/social-gallery');
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const name of Object.keys(schema)) {
            await createTable(db, name);
        }
        originalKnex = models.Base.knex;
        models.Base.knex = db;
    });

    after(async function () {
        models.Base.knex = originalKnex;
        await db.destroy();
    });

    beforeEach(async function () {
        const plain = {isSystemAdmin: false, isNoGroupReader: false, publicGroupIds: []};
        sinon.stub(staffScope, 'getStaffScope').resolves(plain);
        sinon.stub(staffScope, 'getNewsroomReadScope').resolves(plain);

        await db('social_ai_projects').insert({id: PROJECT, name: '红楼梦', user_id: 'owner', group_id: null, status: 'published'});
        await db('social_ai_chart_jobs').insert([
            {id: JOB, user_id: 'owner', project_id: PROJECT, payload: '{"secret":"x"}', status: 'completed', created_at: NOW, updated_at: NOW, created_by: 'owner', updated_by: 'owner'},
            {id: JOB2, user_id: 'owner', project_id: PROJECT, payload: '{}', status: 'completed', created_at: LATER, updated_at: LATER, created_by: 'owner', updated_by: 'owner'}
        ]);
        const image = (id, name, fields = {}) => ({
            id,
            storage_key: `gallery/projects/${PROJECT}/artifacts/images/${name}.png`,
            storage_url: `https://cdn.example/${id}.png`,
            original_filename: `${name}.png`,
            asset_type: 'image',
            owner_scope: 'chart_jobs',
            user_id: 'owner',
            project_id: PROJECT,
            chart_job_id: JOB,
            created_at: NOW,
            ...fields
        });
        await db('social_media_assets').insert([
            image('i1', '刘姥姥'),
            image('i2', '袭人'),
            // Re-published by the second job (H1): the newest link wins.
            image('i3', '贾惜春', {chart_job_id: JOB2}),
            // The chart CSV of the same job: no person.
            {...image('c1', 'people'), storage_key: `gallery/projects/${PROJECT}/artifacts/csv/people.csv`, asset_type: 'csv', original_filename: 'people.csv'},
            // An image of the project not made by a chart job.
            {...image('u1', 'upload'), chart_job_id: null, storage_key: `gallery/projects/${PROJECT}/artifacts/images/upload.png`}
        ]);
        await db('social_ai_chart_job_media').insert([
            {id: 'm1', chart_job_id: JOB, media_id: 'i1', role: 'output', person_name: '刘姥姥', caption: '贾府的远亲', sort_order: 0, created_at: NOW},
            {id: 'm2', chart_job_id: JOB, media_id: 'i2', role: 'output', person_name: '袭人', caption: null, sort_order: 1, created_at: NOW},
            {id: 'm3', chart_job_id: JOB, media_id: 'i3', role: 'output', person_name: '惜春', caption: '旧的说明', sort_order: 2, created_at: NOW},
            {id: 'm3b', chart_job_id: JOB2, media_id: 'i3', role: 'output', person_name: '贾惜春', caption: '贾府四小姐', sort_order: 0, created_at: LATER},
            {id: 'm4', chart_job_id: JOB, media_id: 'c1', role: 'output', person_name: null, sort_order: 3, created_at: NOW},
            // A non-output link never names the image.
            {id: 'm5', chart_job_id: JOB, media_id: 'i2', role: 'input', person_name: '别人', caption: 'x', sort_order: 4, created_at: LATER}
        ]);
    });

    afterEach(async function () {
        sinon.restore();
        for (const name of ['social_ai_projects', 'social_ai_chart_jobs', 'social_media_assets', 'social_ai_chart_job_media']) {
            await db(name).del();
        }
    });

    const listProject = (user, projectId) => endpoint.project.query({
        options: {project_id: projectId, type: 'all', context: {user}},
        data: {}
    });
    const byId = result => Object.fromEntries(result.data.map(row => [row.id, row]));

    it('a portrait carries the person name and the note (caption) of its output link', async function () {
        const rows = byId(await listProject('me', PROJECT));
        assert.equal(rows.i1.person_name, '刘姥姥');
        assert.equal(rows.i1.person_note, '贾府的远亲');
        // No note: null. A non-output link does not override.
        assert.equal(rows.i2.person_name, '袭人');
        assert.equal(rows.i2.person_note, null);
    });

    it('the link of the job the row belongs to now (H1) wins, even when another job linked it later', async function () {
        await db('social_ai_chart_job_media').insert({id: 'm2x', chart_job_id: JOB2, media_id: 'i2', role: 'output', person_name: '别名', caption: '别的说明', sort_order: 0, created_at: LATER});
        const rows = byId(await listProject('me', PROJECT));
        assert.equal(rows.i2.person_name, '袭人');
        // i3 belongs to JOB2 now: JOB2's link, not JOB's older one
        assert.equal(rows.i3.person_name, '贾惜春');
        assert.equal(rows.i3.person_note, '贾府四小姐');
    });

    it('the same job linking a file again: its newest link', async function () {
        await db('social_ai_chart_job_media').insert({id: 'm1z', chart_job_id: JOB, media_id: 'i1', role: 'output', person_name: '刘姥姥', caption: '新的说明', sort_order: 0, created_at: LATER});
        const rows = byId(await listProject('me', PROJECT));
        assert.equal(rows.i1.person_note, '新的说明');
    });

    it('no link of its own job: the newest; two at the same time: the larger link id, whatever order the rows were written', async function () {
        await db('social_media_assets').where({id: 'i1'}).update({chart_job_id: '0000000000000000000000c9'});
        await db('social_ai_chart_job_media').insert([
            {id: 'm6a', chart_job_id: JOB, media_id: 'i1', role: 'output', person_name: '刘姥姥（旧）', caption: '旧的说明', sort_order: 1, created_at: LATER},
            {id: 'm6b', chart_job_id: JOB2, media_id: 'i1', role: 'output', person_name: '刘姥姥（新）', caption: '新的说明', sort_order: 1, created_at: LATER}
        ]);
        const rows = byId(await listProject('me', PROJECT));
        assert.equal(rows.i1.person_name, '刘姥姥（新）');
        assert.equal(rows.i1.person_note, '新的说明');
    });

    it('deleting the job (its links go by cascade) leaves the image without a name (by design: a saved album keeps the name it copied)', async function () {
        await db('social_ai_chart_job_media').where({chart_job_id: JOB}).del();
        const rows = byId(await listProject('me', PROJECT));
        assert.equal(rows.i1.person_name, null);
        assert.equal(rows.i1.person_note, null);
    });

    it('rows without a person (the CSV, an upload) get nulls', async function () {
        const rows = byId(await listProject('me', PROJECT));
        assert.equal(rows.c1.person_name, null);
        assert.equal(rows.c1.person_note, null);
        assert.equal(rows.u1.person_name, null);
        assert.equal(rows.u1.person_note, null);
    });

    it('returns the person only, never the chart job (payload, job id)', async function () {
        const rows = byId(await listProject('me', PROJECT));
        const text = JSON.stringify(rows.i1);
        assert.ok(!text.includes('secret'));
        assert.equal(rows.i1.chart_job_id, undefined);
        assert.equal(rows.i1.payload, undefined);
    });

    describe('the group listing (a public group is read signed out)', function () {
        const GROUP = '0000000000000000000000g1';
        beforeEach(async function () {
            sinon.stub(models.SocialGroup, 'findOne').callsFake(async ({id}) => (id === GROUP ? {id: GROUP, get: key => (key === 'type' ? 'public' : null)} : null));
            sinon.stub(models.SocialGroup, 'ensureMediaFolderAlias').resolves('family');
            await db('social_media_assets').where({id: 'i1'}).update({group_id: GROUP, owner_scope: 'group'});
        });

        it('does not carry the chart person', async function () {
            const result = await endpoint.group.query({options: {group_id: GROUP, type: 'all', context: {}}, data: {}});
            const row = result.data.find(r => r.id === 'i1');
            assert.ok(row);
            assert.equal('person_name' in row, false);
            assert.equal('person_note' in row, false);
        });
    });
});
