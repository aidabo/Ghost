const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');

const endpointPath = require.resolve('../../../../core/server/api/endpoints/social-ai-dzi-jobs');

// 思い出アルバムの PDF から自動で作った DZI（album_id のある行。front docs/planning/memory-album-plan.md §13・PR 8）。
// 人の手で作れない・見えない・触れない。integration の worker（album: true）だけが取る・進める・消す。
const USER = 'aaaaaaaaaaaaaaaaaaaaaaa1';
const ALBUM = 'cccccccccccccccccccccc01';
const ALBUM_JOB = 'eeeeeeeeeeeeeeeeeeeeee01';
const STAFF_JOB = 'eeeeeeeeeeeeeeeeeeeeee02';
const REMOVING_JOB = 'eeeeeeeeeeeeeeeeeeeeee03';

const worker = (data = {}, options = {}) => ({data, options: {...options, context: {integration: {id: 'integration-1'}}}});
const staff = (data = {}, options = {}) => ({data, options: {...options, context: {user: USER}}});
const rejects = (promise, errorType) => assert.rejects(promise, error => error.errorType === errorType || assert.fail(`${error.errorType}: ${error.message}`));
// claim の応答だけが返す鍵（read・一覧には出ない）。試験では行から読む
let tokenDb;
const tok = async id => (await tokenDb('social_ai_dzi_jobs').where({id}).first()).claim_token;
const sqlTime = offsetSeconds => new Date(Date.now() + offsetSeconds * 1000).toISOString().slice(0, 19).replace('T', ' ');

describe('Social AI DZI jobs endpoint: album zoom jobs', function () {
    let database;
    let api;
    let models;
    let added;
    let pageOptions;

    const modelOf = row => ({get: key => row[key], set: (key, value) => {
        row[key] = value;
    }, unset: (key) => {
        delete row[key];
    }, toJSON: () => row});

    const load = () => {
        const originalLoad = Module._load;
        const fakeStaffScope = {
            getStaffScope: async () => ({isSystemAdmin: false, isNoGroupReader: false}),
            andFilter: (filter, clause) => (filter ? `(${filter})+(${clause})` : clause),
            canReadRowAsNoGroupReader: () => false,
            actsAsNewsroomEditor: () => false,
            bypassesRowCheck: () => false
        };
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && parent.filename === endpointPath) {
                if (request === '../../models') {
                    return models;
                }
                if (request === './utils/staff-scope') {
                    return fakeStaffScope;
                }
                if (request === '../../adapters/storage') {
                    return {getStorage: () => null};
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

    before(async function () {
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        tokenDb = database;
        for (const table of ['social_ai_dzi_jobs', 'social_ai_dzi_job_projects', 'social_media_assets']) {
            const columns = Object.fromEntries(Object.entries(schema[table])
                .map(([key, value]) => [key, value && value.references ? {...value, references: undefined, cascadeDelete: undefined, setNullDelete: undefined} : value]));
            await commands.createTable(table, database, columns);
        }
        models = {
            Base: {knex: database},
            SocialAiDziJob: {
                prototype: {tableName: 'social_ai_dzi_jobs'},
                add: async (attrs) => {
                    added = attrs;
                    return modelOf({id: 'ffffffffffffffffffffff01', ...attrs});
                },
                findOne: async ({id}) => {
                    const row = await database('social_ai_dzi_jobs').where({id}).first();
                    return row ? modelOf(row) : null;
                },
                findPage: async (options) => {
                    pageOptions = options;
                    return {data: [], meta: {}};
                }
            },
            SocialGroupMember: {canEditGroupContent: async () => true}
        };
        api = load();
    });

    beforeEach(async function () {
        added = null;
        pageOptions = null;
        await database('social_ai_dzi_jobs').del();
        const row = (id, extra = {}) => ({id, user_id: null, group_id: null, album_id: ALBUM, status: 'queued', is_public: false, progress: 0,
            source_path: `album-pdf:albums/${ALBUM}/${'d'.repeat(24)}.pdf`, publication_name: 'album', edition: '',
            created_at: '2026-12-13 00:00:00', created_by: USER, updated_at: '2026-12-13 00:00:01', updated_by: USER, ...extra});
        await database('social_ai_dzi_jobs').insert([
            row(ALBUM_JOB),
            row(STAFF_JOB, {album_id: null, user_id: USER, source_path: 'https://cdn.example/a.pdf', updated_at: '2026-12-13 00:00:02'}),
            row(REMOVING_JOB, {status: 'removing', updated_at: '2026-12-13 00:00:00'})
        ]);
    });

    after(async function () {
        await database.destroy();
    });

    describe('人の手では作れない', function () {
        it('album-pdf: の source_path は断る（人も integration も）', async function () {
            for (const source of ['album-pdf:albums/x.pdf', '  ALBUM-PDF:albums/x.pdf']) {
                await rejects(api.add.query(staff({socialaidzijobs: [{source_path: source, publication_name: 'a', edition: 'b'}]})), 'ValidationError');
                await rejects(api.add.query(worker({socialaidzijobs: [{source_path: source, publication_name: 'a', edition: 'b'}]})), 'ValidationError');
            }
            assert.equal(added, null);
        });

        it('album_id は受けない（空にして作る）', async function () {
            await api.add.query(staff({socialaidzijobs: [{source_path: 'https://cdn.example/a.pdf', publication_name: 'a', edition: 'b', album_id: ALBUM}]}));
            assert.equal(added.album_id, null);
            assert.equal(added.user_id, USER);
        });
    });

    describe('人には見えない・触れない', function () {
        it('browse は album_id:null で絞る', async function () {
            await api.browse.query(staff({}, {}));
            assert.match(pageOptions.filter, /album_id:null/);
            await api.browse.query(staff({}, {filter: 'status:completed'}));
            assert.equal(pageOptions.filter, '(status:completed)+(album_id:null)');
        });

        it('read・取り消し・消す・公開・プロジェクトは、人には 404', async function () {
            await rejects(api.read.query(staff({}, {id: ALBUM_JOB})), 'NotFoundError');
            await rejects(api.cancel.query(staff({}, {id: ALBUM_JOB})), 'NotFoundError');
            await rejects(api.destroy.query(staff({}, {id: ALBUM_JOB})), 'NotFoundError');
            await rejects(api.publish.query(staff({}, {id: ALBUM_JOB})), 'NotFoundError');
            await rejects(api.listProjects.query(staff({}, {id: ALBUM_JOB})), 'NotFoundError');
            await rejects(api.linkProject.query(staff({project_id: 'p'}, {id: ALBUM_JOB})), 'NotFoundError');
            assert.equal((await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).first()).status, 'queued');
            // 人の DZI はこれまでどおり読める
            assert.equal((await api.read.query(staff({}, {id: STAFF_JOB}))).get('id'), STAFF_JOB);
        });

        it('integration でも公開にはしない', async function () {
            await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).update({status: 'completed'});
            await rejects(api.publish.query(worker({}, {id: ALBUM_JOB})), 'ValidationError');
            assert.equal(Boolean((await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).first()).is_public), false);
        });

        it('progress・complete・fail は人には 404（偽の pages を書けない）', async function () {
            await rejects(api.progress.query(staff({progress: 10}, {id: ALBUM_JOB})), 'NotFoundError');
            await rejects(api.complete.query(staff({pages: [{dziUrl: 'https://evil.example/x.dzi'}]}, {id: ALBUM_JOB})), 'NotFoundError');
            await rejects(api.fail.query(staff({error: 'x'}, {id: ALBUM_JOB})), 'NotFoundError');
            assert.equal((await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).first()).pages, null);
        });
    });

    describe('claim', function () {
        it('album: true と言わない worker・人は、アルバムの DZI を取らない（古い worker は album-pdf: を読めない）', async function () {
            const first = await api.claim.query(worker({worker_id: 'old'}));
            assert.equal(first.id, STAFF_JOB);
            assert.deepEqual(await api.claim.query(worker({worker_id: 'old'})), []);
            await rejects(api.claim.query(staff({worker_id: 'user', album: true})), 'NoPermissionError');
            assert.equal((await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).first()).status, 'queued');
        });

        it('album: true の worker は removing とアルバムの DZI を取る。removing は状態を変えない', async function () {
            const taken = [];
            for (let i = 0; i < 3; i += 1) {
                taken.push(await api.claim.query(worker({worker_id: 'new', album: true})));
            }
            assert.deepEqual(taken.map(row => [row.id, row.status, row.album_id]), [
                [REMOVING_JOB, 'removing', ALBUM],
                [ALBUM_JOB, 'running', ALBUM],
                [STAFF_JOB, 'running', null]
            ]);
            const removing = await database('social_ai_dzi_jobs').where({id: REMOVING_JOB}).first();
            assert.equal(removing.status, 'removing');
            assert.equal(removing.claim_worker_id, 'new');
            // lease の間は取り直さない
            assert.deepEqual(await api.claim.query(worker({worker_id: 'other', album: true})), []);
        });

        it('lease が残っている removing（作っている途中で消された）は、切れてから取る', async function () {
            await database('social_ai_dzi_jobs').whereIn('id', [ALBUM_JOB, STAFF_JOB]).del();
            await database('social_ai_dzi_jobs').where({id: REMOVING_JOB}).update({claim_worker_id: 'render', claim_expires_at: sqlTime(120)});
            assert.deepEqual(await api.claim.query(worker({worker_id: 'new', album: true})), []);
            await database('social_ai_dzi_jobs').where({id: REMOVING_JOB}).update({claim_expires_at: sqlTime(-1)});
            assert.equal((await api.claim.query(worker({worker_id: 'new', album: true}))).id, REMOVING_JOB);
        });
    });

    describe('worker の進み・片付け', function () {
        it('アルバムの DZI は running のまま進む。removing になったら 409（worker は止まる）', async function () {
            await api.claim.query(worker({worker_id: 'new', album: true}));
            const claimed = await api.claim.query(worker({worker_id: 'new', album: true}));
            assert.equal(claimed.id, ALBUM_JOB);
            const progressed = await api.progress.query(worker({progress: 50, status: 'removing', worker_id: 'new', claim_token: await tok(ALBUM_JOB)}, {id: ALBUM_JOB}));
            assert.equal(progressed.status, 'running');
            await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).update({status: 'removing'});
            await rejects(api.progress.query(worker({progress: 60, worker_id: 'new'}, {id: ALBUM_JOB})), 'ConflictError');
            await rejects(api.complete.query(worker({pages: [], worker_id: 'new'}, {id: ALBUM_JOB})), 'ConflictError');
            await rejects(api.fail.query(worker({error: 'x', worker_id: 'new'}, {id: ALBUM_JOB})), 'ConflictError');
            assert.equal((await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).first()).status, 'removing');
        });

        it('claim した worker だけが進める・終える・失敗にする。claim していない integration・別の worker id は 409', async function () {
            await api.claim.query(worker({worker_id: 'new', album: true})); // removing
            const claimed = await api.claim.query(worker({worker_id: 'new', album: true}));
            assert.equal(claimed.id, ALBUM_JOB);
            const fake = {pages: [{pageNum: 1, dziUrl: 'https://evil.example/x.dzi'}]};
            for (const payload of [{}, {worker_id: 'other'}, {claim_worker_id: 'other'}]) {
                await rejects(api.progress.query(worker({progress: 10, ...payload}, {id: ALBUM_JOB})), 'ConflictError');
                await rejects(api.complete.query(worker({...fake, ...payload}, {id: ALBUM_JOB})), 'ConflictError');
                await rejects(api.fail.query(worker({error: 'x', ...payload}, {id: ALBUM_JOB})), 'ConflictError');
            }
            const stored = await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).first();
            assert.equal(stored.status, 'running');
            assert.equal(stored.pages, null);
            assert.equal(stored.claim_worker_id, 'new');
            // claim した worker は進められる（worker id は本文の worker_id か claim_worker_id）
            await api.progress.query(worker({progress: 50, claim_worker_id: 'new', claim_token: await tok(ALBUM_JOB)}, {id: ALBUM_JOB}));
            const done = await api.complete.query(worker({worker_id: 'new', claim_token: await tok(ALBUM_JOB), pages: [{pageNum: 1, dziUrl: 'https://cdn.example/a.dzi'}]}, {id: ALBUM_JOB}));
            assert.equal(done.status, 'completed');
        });

        it('読んだ後に removing になったら（アルバムを消した・作り直した）、progress・complete・fail は 409 で、removing のまま', async function () {
            await api.claim.query(worker({worker_id: 'new', album: true})); // removing
            await api.claim.query(worker({worker_id: 'new', album: true}));
            // 行を読んだ直後・UPDATE の前に markAlbumZoomRemoving が入る
            const racy = (table) => {
                const qb = database(table);
                const update = qb.update.bind(qb);
                qb.update = (...args) => database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).update({status: 'removing'})
                    .then(() => update(...args));
                return qb;
            };
            Object.setPrototypeOf(racy, database);
            models.Base.knex = racy;
            try {
                const token = await tok(ALBUM_JOB);
                await rejects(api.progress.query(worker({progress: 50, worker_id: 'new', claim_token: token}, {id: ALBUM_JOB})), 'ConflictError');
                await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).update({status: 'running'});
                await rejects(api.complete.query(worker({worker_id: 'new', claim_token: token, pages: [{pageNum: 1}]}, {id: ALBUM_JOB})), 'ConflictError');
                await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).update({status: 'running'});
                await rejects(api.fail.query(worker({worker_id: 'new', claim_token: token, error: 'x'}, {id: ALBUM_JOB})), 'ConflictError');
            } finally {
                models.Base.knex = database;
            }
            const stored = await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).first();
            assert.equal(stored.status, 'removing');
            assert.equal(stored.pages, null);
        });

        it('lease が切れた後は、同じ worker id でも progress・complete・fail・DELETE は 409。取り直された後の旧 worker も 409', async function () {
            const removing = await api.claim.query(worker({worker_id: 'old', album: true}));
            assert.equal(removing.id, REMOVING_JOB);
            await api.claim.query(worker({worker_id: 'old', album: true}));
            await database('social_ai_dzi_jobs').whereIn('id', [ALBUM_JOB, REMOVING_JOB]).update({claim_expires_at: sqlTime(-10)});
            await rejects(api.progress.query(worker({progress: 50, worker_id: 'old'}, {id: ALBUM_JOB})), 'ConflictError');
            await rejects(api.complete.query(worker({worker_id: 'old', pages: [{pageNum: 1}]}, {id: ALBUM_JOB})), 'ConflictError');
            await rejects(api.fail.query(worker({worker_id: 'old', error: 'x'}, {id: ALBUM_JOB})), 'ConflictError');
            await rejects(api.destroy.query(worker({}, {id: REMOVING_JOB, worker_id: 'old'})), 'ConflictError');
            assert.ok(await database('social_ai_dzi_jobs').where({id: REMOVING_JOB}).first());
            // 別の worker が取り直す（ギャラリーの行も取りうるので、3 回まで）
            const taken = [];
            for (let i = 0; i < 3; i++) {
                const claimed = await api.claim.query(worker({worker_id: 'next', album: true}));
                taken.push(claimed && claimed.id);
            }
            assert.ok(taken.includes(REMOVING_JOB) && taken.includes(ALBUM_JOB));
            await rejects(api.progress.query(worker({progress: 50, worker_id: 'old'}, {id: ALBUM_JOB})), 'ConflictError');
            await rejects(api.complete.query(worker({worker_id: 'old', pages: [{pageNum: 1}]}, {id: ALBUM_JOB})), 'ConflictError');
            await rejects(api.destroy.query(worker({}, {id: REMOVING_JOB, worker_id: 'old'})), 'ConflictError');
            const stored = await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).first();
            assert.equal(stored.claim_worker_id, 'next');
            assert.equal(stored.pages, null);
        });

        it('progress は lease を延ばす（長い冊子でも途中で切れない）', async function () {
            await api.claim.query(worker({worker_id: 'new', album: true})); // removing
            await api.claim.query(worker({worker_id: 'new', album: true}));
            await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).update({claim_expires_at: sqlTime(5)});
            await api.progress.query(worker({progress: 10, worker_id: 'new', claim_ttl_seconds: 300, claim_token: await tok(ALBUM_JOB)}, {id: ALBUM_JOB}));
            const stored = await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).first();
            assert.ok(String(stored.claim_expires_at) > sqlTime(200));
        });

        it('claim の応答だけが鍵（claim_token）を返す。read は worker id も鍵も返さず、worker id だけ（鍵なし・違う鍵）では 409', async function () {
            await api.claim.query(worker({worker_id: 'new', album: true})); // removing
            const claimed = await api.claim.query(worker({worker_id: 'new', album: true}));
            assert.equal(claimed.id, ALBUM_JOB);
            assert.ok(typeof claimed.claim_token === 'string' && claimed.claim_token.length >= 32);
            assert.equal(claimed.claim_token, await tok(ALBUM_JOB));
            const read = (await api.read.query(worker({}, {id: ALBUM_JOB}))).toJSON();
            assert.equal(read.claim_worker_id, null);
            assert.equal(read.claim_token, undefined);
            // read で worker id を知っても、鍵が無ければ進められない
            for (const token of [undefined, '', 'guess']) {
                const extra = token === undefined ? {} : {claim_token: token};
                await rejects(api.progress.query(worker({progress: 50, worker_id: 'new', ...extra}, {id: ALBUM_JOB})), 'ConflictError');
                await rejects(api.complete.query(worker({worker_id: 'new', pages: [{pageNum: 1}], ...extra}, {id: ALBUM_JOB})), 'ConflictError');
                await rejects(api.fail.query(worker({worker_id: 'new', error: 'x', ...extra}, {id: ALBUM_JOB})), 'ConflictError');
                await rejects(api.destroy.query(worker({}, {id: REMOVING_JOB, worker_id: 'new', ...extra})), 'ConflictError');
            }
            const stored = await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).first();
            assert.equal(stored.status, 'running');
            assert.equal(stored.pages, null);
            // 終わったら鍵を消す
            await api.complete.query(worker({worker_id: 'new', claim_token: claimed.claim_token, pages: [{pageNum: 1, dziUrl: 'https://cdn.example/a.dzi'}]}, {id: ALBUM_JOB}));
            assert.equal(await tok(ALBUM_JOB), null);
        });

        it('値の変わらない progress でも 409 にしない（同じ秒にもう一度）', async function () {
            await api.claim.query(worker({worker_id: 'new', album: true})); // removing
            await api.claim.query(worker({worker_id: 'new', album: true}));
            const body = {progress: 30, worker_id: 'new', claim_token: await tok(ALBUM_JOB)};
            await api.progress.query(worker(body, {id: ALBUM_JOB}));
            await api.progress.query(worker(body, {id: ALBUM_JOB}));
        });

        it('queued の（だれも claim していない）アルバムの DZI は、integration でも完了にできない', async function () {
            await rejects(api.complete.query(worker({worker_id: 'any', pages: []}, {id: ALBUM_JOB})), 'ConflictError');
            await rejects(api.fail.query(worker({worker_id: 'any', error: 'x'}, {id: ALBUM_JOB})), 'ConflictError');
        });

        it('removing の行を消せるのは、それを claim した worker だけ', async function () {
            await rejects(api.destroy.query(worker({}, {id: REMOVING_JOB})), 'ConflictError');
            const claimed = await api.claim.query(worker({worker_id: 'remover', album: true}));
            assert.equal(claimed.id, REMOVING_JOB);
            await rejects(api.destroy.query(worker({}, {id: REMOVING_JOB, worker_id: 'other'})), 'ConflictError');
            await rejects(api.destroy.query(worker({}, {id: REMOVING_JOB})), 'ConflictError');
            // removing でない（今使っている）アルバムの DZI は消せない
            await rejects(api.destroy.query(worker({}, {id: ALBUM_JOB, worker_id: 'remover'})), 'ConflictError');
            assert.ok(await database('social_ai_dzi_jobs').where({id: REMOVING_JOB}).first());
            await api.destroy.query(worker({}, {id: REMOVING_JOB, worker_id: 'remover', claim_token: await tok(REMOVING_JOB)}));
            assert.equal(await database('social_ai_dzi_jobs').where({id: REMOVING_JOB}).first(), undefined);
        });

        it('integration の DELETE はアルバムの DZI の行だけを消す（ギャラリーの行は触らない）', async function () {
            await database('social_media_assets').insert({id: 'ffffffffffffffffffffff07', user_id: null, owner_scope: 'deepzoom', asset_type: 'pdf', storage_key: 'k', storage_url: 'https://cdn.example/k',
                dzi_job_id: REMOVING_JOB, created_at: '2026-12-13 00:00:00', updated_at: '2026-12-13 00:00:00'});
            const before = await database('social_media_assets').count({n: '*'}).first();
            await database('social_ai_dzi_jobs').where({id: REMOVING_JOB}).update({claim_worker_id: 'remover', claim_token: 't-remover', claim_expires_at: sqlTime(300)});
            const result = await api.destroy.query(worker({}, {id: REMOVING_JOB, worker_id: 'remover', claim_token: 't-remover'}));
            assert.equal(result.status, 'deleted');
            assert.equal(await database('social_ai_dzi_jobs').where({id: REMOVING_JOB}).first(), undefined);
            assert.deepEqual(await database('social_media_assets').count({n: '*'}).first(), before);
            assert.equal(Number(before.n), 1);
        });
    });

    // ふつうの（アルバムでない）DZI も同じ約束: claim した worker（worker id＋claim の応答の鍵・lease が切れていない）だけが
    // progress・complete・fail を通せる。ジョブ id を知る別の integration・人は、偽の pages で完了にできない
    describe('ふつうの DZI も claim の鍵で進める', function () {
        const claimOrdinary = async (workerId = 'plain') => {
            const claimed = await api.claim.query(worker({worker_id: workerId}));
            assert.equal(claimed.id, STAFF_JOB);
            return claimed;
        };

        it('claim の応答は鍵を返し、read・一覧（listByProject）は返さない', async function () {
            const claimed = await claimOrdinary();
            assert.ok(typeof claimed.claim_token === 'string' && claimed.claim_token.length >= 32);
            const read = (await api.read.query(worker({}, {id: STAFF_JOB}))).toJSON();
            assert.equal(read.claim_token, undefined);
            await database('social_ai_dzi_job_projects').insert({id: 'ffffffffffffffffffffff21', dzi_job_id: STAFF_JOB, project_id: 'ffffffffffffffffffffff22', created_at: '2026-12-13 00:00:00'});
            const listed = await api.listByProject.query(worker({}, {id: 'ffffffffffffffffffffff22'}));
            assert.equal(listed.data.length, 1);
            assert.equal(listed.data[0].id, STAFF_JOB);
            assert.equal(listed.data[0].claim_token, undefined);
            await database('social_ai_dzi_job_projects').del();
        });

        it('claim は integration だけ。人（staff のセッション）は取れない（取っても進められず running のまま止まるので）', async function () {
            await rejects(api.claim.query(staff({worker_id: 'user'})), 'NoPermissionError');
            const stored = await database('social_ai_dzi_jobs').where({id: STAFF_JOB}).first();
            assert.equal(stored.status, 'queued');
            assert.equal(stored.claim_worker_id, null);
            assert.equal(stored.claim_token, null);
        });

        it('listByProject はアルバムの DZI の worker id を出さない', async function () {
            await database('social_ai_dzi_jobs').where({id: ALBUM_JOB}).update({claim_worker_id: 'album-worker', claim_token: 't'});
            await database('social_ai_dzi_job_projects').insert({id: 'ffffffffffffffffffffff23', dzi_job_id: ALBUM_JOB, project_id: 'ffffffffffffffffffffff24', created_at: '2026-12-13 00:00:00'});
            const listed = await api.listByProject.query(worker({}, {id: 'ffffffffffffffffffffff24'}));
            assert.equal(listed.data[0].id, ALBUM_JOB);
            assert.equal(listed.data[0].claim_worker_id, null);
            assert.equal(listed.data[0].claim_token, undefined);
            await database('social_ai_dzi_job_projects').del();
        });

        it('鍵が無い・違う・別の worker id の integration は 409。行は変わらない', async function () {
            const claimed = await claimOrdinary();
            const fake = {pages: [{pageNum: 1, dziUrl: 'https://evil.example/x.dzi'}]};
            for (const payload of [{}, {worker_id: 'plain'}, {worker_id: 'plain', claim_token: 'guess'}, {worker_id: 'other', claim_token: claimed.claim_token}]) {
                await rejects(api.progress.query(worker({progress: 10, ...payload}, {id: STAFF_JOB})), 'ConflictError');
                await rejects(api.complete.query(worker({...fake, ...payload}, {id: STAFF_JOB})), 'ConflictError');
                await rejects(api.fail.query(worker({error: 'x', ...payload}, {id: STAFF_JOB})), 'ConflictError');
            }
            const stored = await database('social_ai_dzi_jobs').where({id: STAFF_JOB}).first();
            assert.equal(stored.status, 'running');
            assert.equal(stored.pages, null);
            assert.equal(stored.progress, 0);
        });

        it('人（staff のセッション）は鍵があっても progress・complete・fail を通せない', async function () {
            const claimed = await claimOrdinary();
            const body = {worker_id: 'plain', claim_token: claimed.claim_token};
            await rejects(api.progress.query(staff({progress: 10, ...body}, {id: STAFF_JOB})), 'NoPermissionError');
            await rejects(api.complete.query(staff({pages: [{pageNum: 1}], ...body}, {id: STAFF_JOB})), 'NoPermissionError');
            await rejects(api.fail.query(staff({error: 'x', ...body}, {id: STAFF_JOB})), 'NoPermissionError');
            assert.equal((await database('social_ai_dzi_jobs').where({id: STAFF_JOB}).first()).status, 'running');
        });

        it('queued（だれも claim していない）は、integration でも完了・失敗にできない', async function () {
            await rejects(api.complete.query(worker({worker_id: 'any', pages: []}, {id: STAFF_JOB})), 'ConflictError');
            await rejects(api.fail.query(worker({worker_id: 'any', error: 'x'}, {id: STAFF_JOB})), 'ConflictError');
            assert.equal((await database('social_ai_dzi_jobs').where({id: STAFF_JOB}).first()).status, 'queued');
        });

        it('claim した worker は進めて終えられる。progress は running のまま・持ち主を変えず・lease を Ghost が延ばす', async function () {
            const claimed = await claimOrdinary();
            await database('social_ai_dzi_jobs').where({id: STAFF_JOB}).update({claim_expires_at: sqlTime(5)});
            const body = {worker_id: 'plain', claim_token: claimed.claim_token};
            const progressed = await api.progress.query(worker({...body, progress: 40, status: 'completed', claim_worker_id: 'other',
                claim_expires_at: sqlTime(-100), claim_ttl_seconds: 300, pages: [{pageNum: 1}]}, {id: STAFF_JOB}));
            assert.equal(progressed.status, 'running');
            assert.equal(progressed.progress, 40);
            const stored = await database('social_ai_dzi_jobs').where({id: STAFF_JOB}).first();
            assert.equal(stored.claim_worker_id, 'plain');
            assert.ok(String(stored.claim_expires_at) > sqlTime(200));
            // 値の変わらない progress でも 409 にしない
            await api.progress.query(worker({...body, progress: 40, claim_ttl_seconds: 300, pages: [{pageNum: 1}]}, {id: STAFF_JOB}));
            const done = await api.complete.query(worker({...body, pages: [{pageNum: 1, dziUrl: 'https://cdn.example/a.dzi'}]}, {id: STAFF_JOB}));
            assert.equal(done.status, 'completed');
            assert.equal(done.claim_token, undefined);
            assert.equal(await tok(STAFF_JOB), null);
            // 終わった後は同じ鍵でも動かせない
            await rejects(api.fail.query(worker({...body, error: 'x'}, {id: STAFF_JOB})), 'ConflictError');
        });

        it('fail も claim した worker だけ。lease が切れた後は 409', async function () {
            const claimed = await claimOrdinary();
            const body = {worker_id: 'plain', claim_token: claimed.claim_token};
            await database('social_ai_dzi_jobs').where({id: STAFF_JOB}).update({claim_expires_at: sqlTime(-10)});
            await rejects(api.progress.query(worker({...body, progress: 10}, {id: STAFF_JOB})), 'ConflictError');
            await rejects(api.fail.query(worker({...body, error: 'x'}, {id: STAFF_JOB})), 'ConflictError');
            // 取り直した worker は失敗にできる
            const again = await claimOrdinary('next');
            const failed = await api.fail.query(worker({worker_id: 'next', claim_token: again.claim_token, error: 'broken pdf'}, {id: STAFF_JOB}));
            assert.equal(failed.status, 'failed');
            assert.equal(await tok(STAFF_JOB), null);
        });

        it('取り消した（canceled）後の progress は 409 で、running に戻さない', async function () {
            const claimed = await claimOrdinary();
            await api.cancel.query(staff({}, {id: STAFF_JOB}));
            await rejects(api.progress.query(worker({worker_id: 'plain', claim_token: claimed.claim_token, progress: 50, status: 'running'}, {id: STAFF_JOB})), 'ConflictError');
            assert.equal((await database('social_ai_dzi_jobs').where({id: STAFF_JOB}).first()).status, 'canceled');
        });
    });

    describe('DELETE の鍵は本文で受ける（URL に残さない）', function () {
        it('本文の worker_id・claim_token で removing の行を消せる', async function () {
            await database('social_ai_dzi_jobs').where({id: REMOVING_JOB}).update({claim_worker_id: 'remover', claim_token: 't-remover', claim_expires_at: sqlTime(300)});
            await rejects(api.destroy.query(worker({worker_id: 'remover', claim_token: 'guess'}, {id: REMOVING_JOB})), 'ConflictError');
            const result = await api.destroy.query(worker({worker_id: 'remover', claim_token: 't-remover'}, {id: REMOVING_JOB}));
            assert.equal(result.status, 'deleted');
            assert.equal(await database('social_ai_dzi_jobs').where({id: REMOVING_JOB}).first(), undefined);
        });
    });
});
