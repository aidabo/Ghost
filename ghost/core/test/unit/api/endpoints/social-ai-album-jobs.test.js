const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');

const endpointPath = require.resolve('../../../../core/server/api/endpoints/social-ai-album-jobs');

// 思い出アルバムの PDF のジョブの worker の口（memory-album-plan §7 のやり方 B・PR 4）。
const USER = 'aaaaaaaaaaaaaaaaaaaaaaa1';
const FAMILY = 'bbbbbbbbbbbbbbbbbbbbbbb1';
const OTHER_FAMILY = 'bbbbbbbbbbbbbbbbbbbbbbb2';
const ALBUM = 'cccccccccccccccccccccc01';
const OTHER_ALBUM = 'cccccccccccccccccccccc02';
const JOB = 'eeeeeeeeeeeeeeeeeeeeee01';
const OTHER_JOB = 'eeeeeeeeeeeeeeeeeeeeee02';
const POST_A = 'dddddddddddddddddddddd01';
const POST_B = 'dddddddddddddddddddddd02';
const POST_OTHER = 'dddddddddddddddddddddd03';
const WORKER = 'worker-1';
const OTHER_WORKER = 'worker-2';

const worker = (data = {}, options = {}) => ({data, options: {...options, context: {integration: {id: 'integration-1'}}}});
// Staff Access Token（integration.id が null）・ブラウザの人
const staffToken = (data = {}, options = {}) => ({data, options: {...options, context: {user: USER, integration: {id: null}}}});

const rejects = (promise, errorType) => assert.rejects(promise, error => error.errorType === errorType || assert.fail(`${error.errorType}: ${error.message}`));

const sqlTime = offsetSeconds => new Date(Date.now() + offsetSeconds * 1000).toISOString().slice(0, 19).replace('T', ' ');

describe('Social AI album jobs endpoint (worker)', function () {
    let database;
    let api;

    const load = (models) => {
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && parent.filename === endpointPath && request === '../../models') {
                return models;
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

    const claim = (workerId = WORKER) => api.claim.query(worker({worker_id: workerId}));
    const content_ = (albumId, key) => api.content.query(worker({album_id: albumId, access_key: key}));
    const content = (albumId, key) => api.content.query(worker({album_id: albumId, access_key: key}));

    before(async function () {
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const table of ['users', 'posts', 'posts_meta', 'posts_authors', 'social_photo_albums', 'social_ai_album_jobs', 'social_album_print_orders',
            'social_ai_projects', 'social_ai_project_links', 'social_media_assets', 'estate_property_media', 'social_ai_chart_jobs',
            'social_ai_content_bundle_jobs', 'social_ai_media_jobs', 'social_ai_news_jobs', 'social_ai_video_jobs', 'social_ai_dzi_job_projects', 'social_ai_dzi_jobs', 'social_ai_chart_job_media']) {
            const columns = Object.fromEntries(Object.entries(schema[table])
                .map(([key, value]) => [key, value && value.references ? {...value, references: undefined, cascadeDelete: undefined, setNullDelete: undefined} : value]));
            await commands.createTable(table, database, columns);
        }
        api = load({Base: {knex: database}});
    });

    beforeEach(async function () {
        for (const table of ['social_album_print_orders', 'social_ai_album_jobs', 'social_photo_albums', 'posts', 'posts_meta', 'posts_authors', 'users']) {
            await database(table).del();
        }
        const now = '2026-12-13 00:00:00';
        const album = (id, groupId, extra = {}) => ({id, owner_id: USER, group_id: groupId, title: id, kind: 'book', template: 'classic', paper: 'a4-portrait', content: '{"photos":[]}', status: 'rendering', event_published: false, created_at: now, updated_at: now, ...extra});
        await database('social_photo_albums').insert([album(ALBUM, FAMILY), album(OTHER_ALBUM, OTHER_FAMILY)]);
        const job = (id, albumId, createdAt, extra = {}) => ({id, album_id: albumId, user_id: USER, action: 'render', status: 'queued', paper: 'a4-portrait', post_ids: JSON.stringify([POST_A, POST_B, POST_OTHER]), progress: 0, attempts: 0, created_at: createdAt, updated_at: createdAt, ...extra});
        await database('social_ai_album_jobs').insert([job(JOB, ALBUM, '2026-12-13 00:00:01'), job(OTHER_JOB, OTHER_ALBUM, '2026-12-13 00:00:02')]);
        const post = (id, groupId, extra = {}) => ({id, uuid: `00000000-0000-4000-8000-0000000000${id.slice(-2)}`, title: `title ${id}`, slug: id, status: 'published', visibility: 'members', type: 'post', group_id: groupId, lexical: '{"root":{"children":[]}}', feature_image: `https://cdn.example/${id}.jpg`, published_at: now, created_at: now, created_by: USER, email_recipient_filter: 'all', show_title_and_feature_image: true, ...extra});
        await database('posts').insert([post(POST_A, FAMILY), post(POST_B, FAMILY), post(POST_OTHER, OTHER_FAMILY)]);
        await database('users').insert({id: USER, name: '山田花子', slug: 'hanako', password: 'x', email: 'h@example.com', status: 'active', created_at: now, created_by: USER});
        await database('posts_authors').insert({id: 'ffffffffffffffffffffff01', post_id: POST_A, author_id: USER, sort_order: 0});
    });

    after(async function () {
        await database.destroy();
    });

    it('worker の鍵（custom integration）だけ。Staff Access Token・ブラウザは 403', async function () {
        await rejects(api.claim.query(staffToken({worker_id: WORKER})), 'NoPermissionError');
        await rejects(api.claim.query({data: {worker_id: WORKER}, options: {context: {user: USER}}}), 'NoPermissionError');
        await rejects(api.content.query(staffToken({album_id: ALBUM, access_key: 'a'.repeat(64)})), 'NoPermissionError');
        await rejects(api.progress.query(staffToken({worker_id: WORKER, progress: 10}, {id: JOB})), 'NoPermissionError');
    });

    it('claim は古い順に 1 本・1 つの worker だけが取る。鍵は答えにだけ載り、行にはハッシュ', async function () {
        const [first, second, third] = await Promise.all([claim(WORKER), claim(OTHER_WORKER), claim('worker-3')]);
        const claimed = [first, second, third].filter(row => row && row.id);
        assert.deepEqual(claimed.map(row => row.id).sort(), [JOB, OTHER_JOB]);
        assert.equal(new Set(claimed.map(row => row.claim_worker_id)).size, 2);
        for (const row of claimed) {
            assert.match(row.access_key, /^[0-9a-f]{64}$/);
            const stored = await database('social_ai_album_jobs').where({id: row.id}).first();
            assert.notEqual(stored.access_key_hash, row.access_key);
            assert.equal(stored.access_key_hash.length, 64);
            assert.equal(stored.attempts, 1);
        }
        // もう無い（空の答えは配列）
        assert.deepEqual(await claim('worker-4'), []);
    });

    it('progress は持っている worker だけ・lease を延ばす', async function () {
        const job = await claim(WORKER);
        await database('social_ai_album_jobs').where({id: job.id}).update({claim_expires_at: sqlTime(10)});
        const before = (await database('social_ai_album_jobs').where({id: job.id}).first()).claim_expires_at;
        const updated = await api.progress.query(worker({worker_id: WORKER, progress: 40}, {id: job.id}));
        assert.equal(updated.progress, 40);
        assert.ok(String(updated.claim_expires_at) > String(before));
        assert.ok(String(updated.claim_expires_at) >= sqlTime(290));
        await rejects(api.progress.query(worker({worker_id: OTHER_WORKER, progress: 50}, {id: job.id})), 'ConflictError');
        await rejects(api.progress.query(worker({worker_id: WORKER, progress: 101}, {id: job.id})), 'ValidationError');
    });

    it('progress は印刷用のページの鍵の期限も延ばす（長い冊子で途中から読めなくならない）', async function () {
        const job = await claim(WORKER);
        await database('social_ai_album_jobs').where({id: job.id}).update({access_key_expires_at: sqlTime(30)});
        await api.progress.query(worker({worker_id: WORKER, progress: 20}, {id: job.id}));
        const stored = await database('social_ai_album_jobs').where({id: job.id}).first();
        assert.ok(String(stored.access_key_expires_at) >= sqlTime(14 * 60));
        assert.equal((await content(ALBUM, job.access_key)).album.id, ALBUM);
    });

    it('lease が切れたら別の worker が取り直し、新しい鍵になる（前の鍵・前の worker は使えない）', async function () {
        const first = await claim(WORKER);
        await database('social_ai_album_jobs').where({id: OTHER_JOB}).update({status: 'completed'});
        await database('social_ai_album_jobs').where({id: first.id}).update({claim_expires_at: sqlTime(-1)});
        const second = await claim(OTHER_WORKER);
        assert.equal(second.id, first.id);
        assert.notEqual(second.access_key, first.access_key);
        assert.equal(second.attempts, 2);
        await rejects(content(ALBUM, first.access_key), 'NotFoundError');
        assert.equal((await content(ALBUM, second.access_key)).album.id, ALBUM);
        await rejects(api.progress.query(worker({worker_id: WORKER, progress: 10}, {id: first.id})), 'ConflictError');
    });

    it('3 回取り直しても終わらないジョブは失敗にし、アルバムの状態を戻す', async function () {
        await database('social_ai_album_jobs').where({id: OTHER_JOB}).del();
        await database('social_ai_album_jobs').where({id: JOB}).update({status: 'running', attempts: 3, claim_worker_id: 'old', claim_expires_at: sqlTime(-1)});
        assert.deepEqual(await claim(WORKER), []);
        const row = await database('social_ai_album_jobs').where({id: JOB}).first();
        assert.equal(row.status, 'failed');
        assert.equal(row.error, 'timeout');
        assert.equal((await database('social_photo_albums').where({id: ALBUM}).first()).status, 'draft');
    });

    describe('content（印刷用のページが鍵で読む）', function () {
        let key;

        beforeEach(async function () {
            const job = await claim(WORKER);
            assert.equal(job.id, JOB);
            key = job.access_key;
        });

        it('正しい鍵: そのアルバムと、固めた Post のうち同じ家族で今も見られるものだけ', async function () {
            const result = await content(ALBUM, key);
            assert.equal(result.album.id, ALBUM);
            assert.equal(result.album.paper, 'a4-portrait');
            assert.equal(result.album.owner_id, undefined);
            assert.deepEqual(result.posts.map(post => post.id).sort(), [POST_A, POST_B]);
            const postA = result.posts.find(post => post.id === POST_A);
            assert.deepEqual(postA.authors, [{name: '山田花子'}]);
            assert.equal(postA.feature_image, `https://cdn.example/${POST_A}.jpg`);
        });

        it('album.content も見られる写真だけに絞る（外した Post の id・写真の URL を返さない）', async function () {
            const photo = (postId, n) => ({id: `${postId}:${n}`, url: `https://cdn.example/${postId}-${n}.jpg`, postId});
            const content = {
                title: 't',
                coverPhotoId: `${POST_OTHER}:0`,
                photos: [photo(POST_A, 0), photo(POST_OTHER, 0), photo(POST_B, 0), {id: 'x:0', url: 'https://cdn.example/no-post.jpg', postId: ''}],
                posts: {[POST_A]: {includeText: true}, [POST_OTHER]: {includeText: true, editedText: 'secret'}},
                pageOverrides: [
                    {startPhotoId: `${POST_OTHER}:0`, layout: 'one'},
                    {startPhotoId: `${POST_A}:0`, layout: 'two', locked: true, photoIds: [`${POST_A}:0`, `${POST_OTHER}:0`]}
                ]
            };
            await database('social_photo_albums').where({id: ALBUM}).update({content: JSON.stringify(content)});
            await database('posts').where({id: POST_B}).update({status: 'draft'});
            const result = await content_(ALBUM, key);
            const text = JSON.stringify(result);
            assert.ok(!text.includes(POST_OTHER), 'other family post id leaked');
            assert.ok(!text.includes(POST_B), 'draft post id leaked');
            assert.ok(!text.includes('no-post.jpg'));
            assert.ok(!text.includes('secret'));
            const filtered = JSON.parse(result.album.content);
            assert.deepEqual(filtered.photos.map(p => p.postId), [POST_A]);
            assert.deepEqual(Object.keys(filtered.posts), [POST_A]);
            assert.equal(filtered.coverPhotoId, undefined);
            assert.deepEqual(filtered.pageOverrides, [{startPhotoId: `${POST_A}:0`, layout: 'two', locked: true, photoIds: [`${POST_A}:0`]}]);
            assert.equal(filtered.title, 't');
        });

        it('album.content のカレンダーの欄（calendar・markDate を含む）を印刷用のページに渡す', async function () {
            const calendar = {year: 2027, startMonth: 1, holidays: 'jp', markDate: '2027-05-03'};
            const albumContent = {template: 'calendar', calendar, photos: [{id: `${POST_A}:0`, url: 'https://cdn.example/a.jpg', postId: POST_A}]};
            await database('social_photo_albums').where({id: ALBUM}).update({content: JSON.stringify(albumContent)});
            const filtered = JSON.parse((await content_(ALBUM, key)).album.content);
            assert.deepEqual(filtered.calendar, calendar);
            assert.equal(filtered.template, 'calendar');
        });

        it('非公開（下書き）・消した Post は返さない。固めていない Post も返さない', async function () {
            await database('posts').where({id: POST_B}).update({status: 'draft'});
            const extra = 'dddddddddddddddddddddd09';
            await database('posts').insert({id: extra, uuid: '00000000-0000-4000-8000-000000000009', title: 'x', slug: 'x', status: 'published', visibility: 'members', type: 'post', group_id: FAMILY, created_at: '2026-12-13 00:00:00', created_by: USER, email_recipient_filter: 'all', show_title_and_feature_image: true});
            const result = await content(ALBUM, key);
            assert.deepEqual(result.posts.map(post => post.id), [POST_A]);
        });

        it('プロジェクトのアルバム: 入れた記事とプロジェクトの画像を返す（gallery に名前と日付）', async function () {
            const PROJECT = 'cccccccccccccccccccccc09';
            const IMAGE = 'aaaaaaaaaaaaaaaaaaaaab01';
            const OTHER_IMAGE = 'aaaaaaaaaaaaaaaaaaaaab02';
            const now = '2026-12-13 00:00:00';
            await database('social_ai_projects').del();
            await database('social_ai_project_links').del();
            await database('social_media_assets').del();
            await database('social_ai_projects').insert({id: PROJECT, name: 'p', status: 'draft', user_id: USER, group_id: FAMILY, created_at: now, created_by: USER, updated_at: now, updated_by: USER});
            await database('social_ai_project_links').insert({id: 'ffffffffffffffffffffff11', project_id: PROJECT, link_type: 'post', link_id: POST_A, created_at: now});
            await database('social_media_assets').insert([
                {id: IMAGE, storage_key: 'k/1', storage_url: 'https://cdn.example/g1.jpg', asset_type: 'image', owner_scope: 'chart_jobs', project_id: PROJECT, user_id: USER, display_name: '海の写真', original_filename: 'IMG_1.jpg', created_at: now},
                {id: OTHER_IMAGE, storage_key: 'k/2', storage_url: 'https://cdn.example/g2.jpg', asset_type: 'image', owner_scope: 'chart_jobs', project_id: null, created_at: now}
            ]);
            const photos = [
                {id: `${POST_A}:0`, url: 'https://cdn.example/a.jpg', postId: POST_A},
                {id: `${POST_B}:0`, url: 'https://cdn.example/b.jpg', postId: POST_B},
                {id: `gallery:${IMAGE}`, url: 'https://cdn.example/g1.jpg', postId: `gallery:${IMAGE}`},
                {id: `gallery:${OTHER_IMAGE}`, url: 'https://cdn.example/g2.jpg', postId: `gallery:${OTHER_IMAGE}`}
            ];
            await database('social_photo_albums').where({id: ALBUM}).update({group_id: null, project_id: PROJECT, content: JSON.stringify({photos})});
            await database('social_ai_album_jobs').where({id: JOB}).update({post_ids: JSON.stringify([POST_A, POST_B, `gallery:${IMAGE}`, `gallery:${OTHER_IMAGE}`])});
            const result = await content(ALBUM, key);
            assert.deepEqual(result.posts.map(post => post.id), [POST_A]);
            assert.equal(result.gallery.length, 1);
            assert.equal(result.gallery[0].id, IMAGE);
            assert.equal(result.gallery[0].name, '海の写真');
            assert.ok(result.gallery[0].created_at);
            // chart の人物の画像でなければ人物の欄は無い
            assert.equal('person_name' in result.gallery[0], false);
            const filtered = JSON.parse(result.album.content);
            assert.deepEqual(filtered.photos.map(p => p.postId), [POST_A, `gallery:${IMAGE}`]);
            assert.ok(!JSON.stringify(result).includes(OTHER_IMAGE));
        });

        it('chart の人物の画像は gallery に人物の名前と説明を返す（前に保存したアルバムの PDF の名札）', async function () {
            const now = '2026-12-13 00:00:00';
            const CHART_JOB = 'eeeeeeeeeeeeeeeeeeeeee09';
            const PROJECT = 'cccccccccccccccccccccc09';
            const IMAGE = 'aaaaaaaaaaaaaaaaaaaaab01';
            await database('social_ai_projects').del();
            await database('social_ai_project_links').del();
            await database('social_media_assets').del();
            await database('social_ai_chart_job_media').del();
            await database('social_ai_projects').insert({id: PROJECT, name: 'p', status: 'draft', user_id: USER, group_id: FAMILY, created_at: now, created_by: USER, updated_at: now, updated_by: USER});
            await database('social_media_assets').insert({id: IMAGE, storage_key: 'gallery/projects/p/artifacts/images/刘姥姥.png', storage_url: 'https://cdn.example/g1.png', asset_type: 'image', owner_scope: 'chart_jobs', project_id: PROJECT, user_id: USER, chart_job_id: CHART_JOB, original_filename: '刘姥姥.png', created_at: now});
            await database('social_ai_chart_job_media').insert({id: 'ffffffffffffffffffffff21', chart_job_id: CHART_JOB, media_id: IMAGE, role: 'output', person_name: '刘姥姥', caption: '贾府的远亲', sort_order: 0, created_at: now});
            const photos = [{id: `gallery:${IMAGE}`, url: 'https://cdn.example/g1.png', postId: `gallery:${IMAGE}`}];
            await database('social_photo_albums').where({id: ALBUM}).update({group_id: null, project_id: PROJECT, content: JSON.stringify({photos})});
            await database('social_ai_album_jobs').where({id: JOB}).update({post_ids: JSON.stringify([`gallery:${IMAGE}`])});
            const result = await content(ALBUM, key);
            assert.equal(result.gallery.length, 1);
            assert.equal(result.gallery[0].person_name, '刘姥姥');
            assert.equal(result.gallery[0].person_note, '贾府的远亲');
            // ジョブそのもの（id）は返さない
            assert.ok(!JSON.stringify(result.gallery).includes(CHART_JOB));
        });

        it('鍵が無い・違う・別のアルバムのもの・期限切れ・終わったジョブのものは 404', async function () {
            await rejects(content(ALBUM, ''), 'NotFoundError');
            await rejects(content(ALBUM, 'f'.repeat(64)), 'NotFoundError');
            await rejects(content(ALBUM, key.toUpperCase()), 'NotFoundError');
            // 別のアルバムの id で同じ鍵
            await rejects(content(OTHER_ALBUM, key), 'NotFoundError');
            // 別のアルバムのジョブの鍵で、このアルバム
            const other = await claim(OTHER_WORKER);
            assert.equal(other.id, OTHER_JOB);
            await rejects(content(ALBUM, other.access_key), 'NotFoundError');
            assert.equal((await content(OTHER_ALBUM, other.access_key)).album.id, OTHER_ALBUM);
            // 期限切れ
            await database('social_ai_album_jobs').where({id: JOB}).update({access_key_expires_at: sqlTime(-1)});
            await rejects(content(ALBUM, key), 'NotFoundError');
            // 終わったジョブ（鍵を消す）
            await database('social_ai_album_jobs').where({id: JOB}).update({access_key_expires_at: sqlTime(600)});
            assert.equal((await content(ALBUM, key)).album.id, ALBUM);
            await api.complete.query(worker({worker_id: WORKER, pdf_key: `albums/${ALBUM}/${JOB}.pdf`, page_count: 2}, {id: JOB}));
            await rejects(content(ALBUM, key), 'NotFoundError');
        });
    });

    it('complete: 決まった key だけ。アルバムに pdf_key を書き ready にする', async function () {
        const job = await claim(WORKER);
        const done = payload => api.complete.query(worker({worker_id: WORKER, page_count: 4, ...payload}, {id: job.id}));
        await rejects(done({pdf_key: `albums/${OTHER_ALBUM}/${job.id}.pdf`}), 'ValidationError');
        await rejects(done({pdf_key: `albums/${ALBUM}/${OTHER_JOB}.pdf`}), 'ValidationError');
        await rejects(done({pdf_key: `../albums/${ALBUM}/${job.id}.pdf`}), 'ValidationError');
        await rejects(done({pdf_key: `albums/${ALBUM}/${job.id}.pdf`, page_count: 0}), 'ValidationError');
        await rejects(api.complete.query(worker({worker_id: OTHER_WORKER, pdf_key: `albums/${ALBUM}/${job.id}.pdf`, page_count: 4}, {id: job.id})), 'ConflictError');

        const result = await done({pdf_key: `tenant-a/albums/${ALBUM}/${job.id}.pdf`});
        assert.equal(result.status, 'completed');
        assert.equal(result.page_count, 4);
        const stored = await database('social_ai_album_jobs').where({id: job.id}).first();
        assert.equal(stored.access_key_hash, null);
        const album = await database('social_photo_albums').where({id: ALBUM}).first();
        assert.equal(album.status, 'ready');
        assert.equal(album.pdf_key, `tenant-a/albums/${ALBUM}/${job.id}.pdf`);
    });

    it('complete: 作り直したら前の PDF の key を返す（worker が消す）', async function () {
        await database('social_photo_albums').where({id: ALBUM}).update({pdf_key: `albums/${ALBUM}/old.pdf`});
        const job = await claim(WORKER);
        const result = await api.complete.query(worker({worker_id: WORKER, pdf_key: `albums/${ALBUM}/${job.id}.pdf`, page_count: 2}, {id: job.id}));
        assert.equal(result.previous_pdf_key, `albums/${ALBUM}/old.pdf`);
        // 初めての PDF なら null
        const other = await claim(WORKER);
        const second = await api.complete.query(worker({worker_id: WORKER, pdf_key: `albums/${OTHER_ALBUM}/${other.id}.pdf`, page_count: 1}, {id: other.id}));
        assert.equal(second.previous_pdf_key, null);
    });

    it('complete: 携帯で拡大して見る DZI を自動で作り、前の DZI は removing にする（§13・PR 8）', async function () {
        await database('social_ai_dzi_jobs').del();
        await database('social_ai_dzi_jobs').insert({id: 'ffffffffffffffffffffff09', album_id: ALBUM, status: 'completed', is_public: false, progress: 100,
            source_path: `album-pdf:albums/${ALBUM}/old.pdf`, publication_name: 'old', edition: '', created_at: '2026-12-13 00:00:00', created_by: USER,
            updated_at: '2026-12-13 00:00:00', updated_by: USER});
        const job = await claim(WORKER);
        const key = `albums/${ALBUM}/${job.id}.pdf`;
        await api.complete.query(worker({worker_id: WORKER, pdf_key: key, page_count: 2}, {id: job.id}));
        const rows = await database('social_ai_dzi_jobs').where({album_id: ALBUM}).orderBy('created_at', 'asc');
        assert.deepEqual(rows.map(row => [row.source_path, row.status]), [[`album-pdf:albums/${ALBUM}/old.pdf`, 'removing'], [`album-pdf:${key}`, 'queued']]);
        const made = rows[1];
        // だれの一覧にも出ない（user_id・group_id は空）・公開しない・作った人は頼んだ人
        assert.equal(made.user_id, null);
        assert.equal(made.group_id, null);
        assert.equal(Boolean(made.is_public), false);
        assert.equal(made.created_by, USER);
        assert.equal(made.publication_name, ALBUM);
        // ほかのアルバムの DZI は変えない
        assert.equal((await database('social_ai_dzi_jobs').where({album_id: OTHER_ALBUM})).length, 0);
    });

    it('complete: DZI を作れなくても PDF は ready になる', async function () {
        const job = await claim(WORKER);
        await database.schema.renameTable('social_ai_dzi_jobs', 'social_ai_dzi_jobs_away');
        try {
            const result = await api.complete.query(worker({worker_id: WORKER, pdf_key: `albums/${ALBUM}/${job.id}.pdf`, page_count: 2}, {id: job.id}));
            assert.equal(result.status, 'completed');
            assert.equal((await database('social_photo_albums').where({id: ALBUM}).first()).status, 'ready');
        } finally {
            await database.schema.renameTable('social_ai_dzi_jobs_away', 'social_ai_dzi_jobs');
        }
    });

    it('complete・claim: 終わっていない印刷の依頼の PDF は keep_pdf_keys で残させる（PR 5）', async function () {
        const old = `albums/${ALBUM}/old.pdf`;
        const done = `albums/${ALBUM}/done.pdf`;
        await database('social_photo_albums').where({id: ALBUM}).update({pdf_key: old});
        const order = (id, pdfKey, status) => ({id, album_id: ALBUM, album_title: 't', requester_id: USER, pdf_key: pdfKey, copies: 1, status, created_at: '2026-12-13 00:00:00', updated_at: '2026-12-13 00:00:00'});
        await database('social_album_print_orders').insert([
            order('ddddddddddddddddddddddd1', old, 'received'),
            order('ddddddddddddddddddddddd2', done, 'sent')
        ]);
        const job = await claim(WORKER);
        assert.deepEqual(job.keep_pdf_keys, [old]);
        const result = await api.complete.query(worker({worker_id: WORKER, pdf_key: `albums/${ALBUM}/${job.id}.pdf`, page_count: 2}, {id: job.id}));
        // 依頼の PDF なので前の PDF としては返さない（worker は keep_pdf_keys を消さない）
        assert.equal(result.previous_pdf_key, null);
        assert.deepEqual(result.keep_pdf_keys, [old]);

        // 片付け（アルバムを消した後）も同じ
        await database('social_ai_album_jobs').insert({id: 'ddddddddddddddddddddddd9', album_id: ALBUM, action: 'cleanup', status: 'queued', progress: 0, attempts: 0, created_at: '2026-12-13 00:00:00', updated_at: '2026-12-13 00:00:00'});
        await database('social_ai_album_jobs').where({id: OTHER_JOB}).update({status: 'completed'});
        const cleanup = await claim(WORKER);
        assert.equal(cleanup.action, 'cleanup');
        assert.deepEqual(cleanup.keep_pdf_keys, [old]);
    });

    it('complete: 作っている間にアルバムが消されたら 404（worker は上げた PDF を消す）', async function () {
        const job = await claim(WORKER);
        await database('social_photo_albums').where({id: ALBUM}).del();
        await rejects(api.complete.query(worker({worker_id: WORKER, pdf_key: `albums/${ALBUM}/${job.id}.pdf`, page_count: 1}, {id: job.id})), 'NotFoundError');
        assert.equal((await database('social_ai_album_jobs').where({id: job.id}).first()).status, 'running');
    });

    it('fail: 前の PDF があればアルバムは ready に戻り、無ければ draft', async function () {
        const job = await claim(WORKER);
        await rejects(api.fail.query(worker({worker_id: WORKER, error: 'bad'}, {id: job.id})), 'ValidationError');
        const failed = await api.fail.query(worker({worker_id: WORKER, error: 'render'}, {id: job.id}));
        assert.equal(failed.status, 'failed');
        assert.equal(failed.error, 'render');
        assert.equal((await database('social_photo_albums').where({id: ALBUM}).first()).status, 'draft');

        await database('social_photo_albums').where({id: OTHER_ALBUM}).update({pdf_key: `albums/${OTHER_ALBUM}/old.pdf`});
        const other = await claim(WORKER);
        await api.fail.query(worker({worker_id: WORKER}, {id: other.id}));
        assert.equal((await database('social_photo_albums').where({id: OTHER_ALBUM}).first()).status, 'ready');
    });

    it('cleanup のジョブ: 鍵を作らず、key なしで完了できる', async function () {
        await database('social_ai_album_jobs').del();
        await database('social_ai_album_jobs').insert({id: JOB, album_id: ALBUM, action: 'cleanup', status: 'queued', progress: 0, attempts: 0, created_at: '2026-12-13 00:00:00', updated_at: '2026-12-13 00:00:00'});
        const job = await claim(WORKER);
        assert.equal(job.action, 'cleanup');
        assert.equal(job.access_key, undefined);
        const done = await api.complete.query(worker({worker_id: WORKER}, {id: job.id}));
        assert.equal(done.status, 'completed');
    });

    it('POST（本文あり）の :id は options で受ける', function () {
        for (const action of ['progress', 'complete', 'fail']) {
            assert.ok(api[action].options.includes('id'));
        }
    });
});
