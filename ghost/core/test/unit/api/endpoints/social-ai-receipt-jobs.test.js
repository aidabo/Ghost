const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');
const realModels = require('../../../../core/server/models');
const ghostBookshelf = require('../../../../core/server/models/base');

const endpointPath = require.resolve('../../../../core/server/api/endpoints/social-ai-receipt-jobs');

const USER = 'aaaaaaaaaaaaaaaaaaaaaaa1';
const OTHER = 'aaaaaaaaaaaaaaaaaaaaaaa2';
const NO_EDIT = 'aaaaaaaaaaaaaaaaaaaaaaa3';
const RECEIPT_A = 'eeeeeeeeeeeeeeeeeeeeeee1';
const RECEIPT_B = 'eeeeeeeeeeeeeeeeeeeeeee2';
const RECEIPT_C = 'eeeeeeeeeeeeeeeeeeeeeee3';
const WORKER = 'worker-1';
const OTHER_WORKER = 'worker-2';

const staff = (user, data = {}, options = {}) => ({data, options: {...options, context: {user}}});
const worker = (data = {}, options = {}) => ({data, options: {...options, context: {integration: {id: 'integration-1'}}}});

const rejects = (promise, expected) => assert.rejects(promise, error => (typeof expected === 'function'
    ? expected(error)
    : Object.entries(expected).every(([key, value]) => error[key] === value)) || assert.fail(`${error.errorType}/${error.code}: ${error.message}`));

describe('Social AI receipt jobs endpoint', function () {
    let database;
    let models;
    let api;

    const load = () => {
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && parent.filename === endpointPath) {
                if (request === '../../models') {
                    return models;
                }
                if (request === './utils/staff-scope') {
                    return {isEditorOrAbove: async id => id !== NO_EDIT};
                }
                if (request === './utils/integration-context') {
                    return {getIntegrationId: frame => frame.options?.context?.integration?.id || null};
                }
            }
            return originalLoad.call(this, request, parent, isMain);
        });
        try {
            delete require.cache[endpointPath];
            return require(endpointPath);
        } finally {
            stub.restore();
            delete require.cache[endpointPath];
        }
    };

    const addJob = (ids, user = USER) => api.add.query(staff(user, {socialaireceiptjobs: [{receipt_ids: ids}]}));

    before(async function () {
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const table of ['users', 'social_receipts', 'social_ai_receipt_jobs']) {
            await commands.createTable(table, database, schema[table]);
        }
        // 行は本物のモデル（Ghost の base が id・日時を作る）で足す。knex は試験の sqlite にする
        realModels.init();
        sinon.stub(ghostBookshelf, 'knex').value(database);
        models = {Base: {knex: database}, SocialAiReceiptJob: realModels.SocialAiReceiptJob};
        api = load();
    });

    beforeEach(async function () {
        for (const table of ['social_ai_receipt_jobs', 'social_receipts']) {
            await database(table).del();
        }
        const receipt = id => ({
            id,
            status: 'uploaded',
            source: 'ai',
            created_by_user_id: USER,
            created_at: '2026-12-02 00:00:00',
            updated_at: '2026-12-02 00:00:00'
        });
        await database('social_receipts').insert([receipt(RECEIPT_A), receipt(RECEIPT_B), receipt(RECEIPT_C)]);
    });

    after(async function () {
        sinon.restore();
        await database.destroy();
    });

    it('add: 20 枚まで・同じ集合の 2 回目は同じジョブ', async function () {
        const first = await addJob([RECEIPT_A, RECEIPT_B]);
        assert.equal(first.status, 'queued');
        assert.equal(first.total, 2);
        assert.deepEqual(first.receipt_ids, [RECEIPT_A, RECEIPT_B]);
        assert.equal(first.created, true);

        const again = await addJob([RECEIPT_B, RECEIPT_A, RECEIPT_A]);
        assert.equal(again.id, first.id);
        assert.equal(again.created, false);
        assert.equal((await database('social_ai_receipt_jobs')).length, 1);
    });

    it('add: 21 枚・存在しない id・Editor 未満は断る', async function () {
        const many = Array.from({length: 21}, (_, index) => `${String(index + 1).padStart(23, '0')}1`);
        await rejects(addJob(many), {errorType: 'ValidationError'});
        await rejects(addJob([RECEIPT_A, 'ffffffffffffffffffffffff']), {errorType: 'ValidationError'});
        await rejects(addJob([RECEIPT_A], NO_EDIT), {errorType: 'NoPermissionError'});
    });

    it('add: 一部だけ重なる（別の集合で共通の id）と 409 で既存の job を返す', async function () {
        const first = await addJob([RECEIPT_A, RECEIPT_B]);
        await rejects(addJob([RECEIPT_B, RECEIPT_C]), error => error.errorType === 'ConflictError'
            && Array.isArray(error.context?.job_ids)
            && error.context.job_ids.includes(first.id));
    });

    it('add: 他の人が同じ集合を送っても二重に読まない（409・他人の id は伏せる）', async function () {
        const job = await addJob([RECEIPT_A, RECEIPT_B], USER);
        await rejects(addJob([RECEIPT_B, RECEIPT_A], OTHER), error => error.errorType === 'ConflictError'
            && Array.isArray(error.context?.job_ids)
            && error.context.job_ids.length === 0);
        assert.equal((await database('social_ai_receipt_jobs')).length, 1);
        assert.equal((await database('social_ai_receipt_jobs').where({id: job.id})).length, 1);
    });

    it('read: 他の人のジョブは 404', async function () {
        const job = await addJob([RECEIPT_A]);
        await rejects(api.read.query(staff(OTHER, {}, {id: job.id})), {errorType: 'NotFoundError'});
        const mine = await api.read.query(staff(USER, {}, {id: job.id}));
        assert.equal(mine.id, job.id);
    });

    it('claim: 1 本だけ取り、lease が切れた running は取り直せる（古い worker は 409）', async function () {
        const job = await addJob([RECEIPT_A]);
        const claimed = await api.claim.query(worker({worker_id: WORKER}));
        assert.equal(claimed.id, job.id);
        assert.equal(claimed.status, 'running');
        assert.equal(claimed.claim_worker_id, WORKER);

        // まだ lease があるので、2 本目は取れない
        const empty = await api.claim.query(worker({worker_id: OTHER_WORKER}));
        assert.deepEqual(empty, []);

        // lease を過去にする → 別の worker が取り直せる
        await database('social_ai_receipt_jobs').where({id: job.id}).update({claim_expires_at: '2000-01-01 00:00:00'});
        const reclaimed = await api.claim.query(worker({worker_id: OTHER_WORKER}));
        assert.equal(reclaimed.claim_worker_id, OTHER_WORKER);

        // 取り直したあと、古い worker の progress は 409
        await rejects(api.progress.query(worker({worker_id: WORKER, done: 1}, {id: job.id})), {errorType: 'ConflictError'});
    });

    it('worker の口は integration の鍵が要る（staff のセッションでは 403）', async function () {
        await addJob([RECEIPT_A]);
        await rejects(api.claim.query(staff(USER, {worker_id: WORKER})), {errorType: 'NoPermissionError'});
    });

    it('progress は累計・total を超えたら断る。complete は合計がそろったときだけ', async function () {
        const job = await addJob([RECEIPT_A, RECEIPT_B]);
        await api.claim.query(worker({worker_id: WORKER}));

        const halfway = await api.progress.query(worker({worker_id: WORKER, done: 1}, {id: job.id}));
        assert.equal(halfway.done, 1);
        await rejects(
            api.progress.query(worker({worker_id: WORKER, done: 3}, {id: job.id})),
            {errorType: 'ValidationError'}
        );
        await rejects(
            api.complete.query(worker({worker_id: WORKER}, {id: job.id})),
            {errorType: 'ValidationError'}
        );

        await api.progress.query(worker({
            worker_id: WORKER,
            done: 1,
            needs_review: 1,
            failed: 0,
            result: [{id: RECEIPT_A, status: 'extracted'}, {id: RECEIPT_B, status: 'needs_review'}]
        }, {id: job.id}));
        const completed = await api.complete.query(worker({worker_id: WORKER}, {id: job.id}));
        assert.equal(completed.status, 'completed');
        assert.equal(completed.claim_worker_id, null);
    });

    it('fail: 種類だけを残す。取り消しは queued だけ', async function () {
        const job = await addJob([RECEIPT_A]);
        await api.claim.query(worker({worker_id: WORKER}));
        const failed = await api.fail.query(worker({worker_id: WORKER, error: 'vision'}, {id: job.id}));
        assert.equal(failed.status, 'failed');
        assert.equal(failed.error, 'vision');

        const queued = await addJob([RECEIPT_B]);
        const cancelled = await api.destroy.query(staff(USER, {}, {id: queued.id}));
        assert.equal(cancelled.status, 'cancelled');

        const running = await addJob([RECEIPT_C]);
        await api.claim.query(worker({worker_id: WORKER}));
        await rejects(api.destroy.query(staff(USER, {}, {id: running.id})), {errorType: 'ConflictError'});
    });
});
