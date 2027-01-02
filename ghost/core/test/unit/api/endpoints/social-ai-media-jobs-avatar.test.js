const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');
const avatarPayload = require('../../../../core/server/api/endpoints/utils/media-avatar-payload');
const budgetUtils = require('../../../../core/server/api/endpoints/utils/video-job-budget');

const jobsPath = require.resolve('../../../../core/server/api/endpoints/social-ai-media-jobs');

const USER = 'aaaaaaaaaaaaaaaaaaaaaaa1';
const OTHER = 'aaaaaaaaaaaaaaaaaaaaaaa2';
const ADMIN = 'aaaaaaaaaaaaaaaaaaaaaaa3';
const OWN_PHOTO = 'ddddddddddddddddddddddd1';
const OTHER_PHOTO = 'ddddddddddddddddddddddd2';
const PROFILE_IMAGE = 'ddddddddddddddddddddddd3';
const PROFILE_OK = 'eeeeeeeeeeeeeeeeeeeeeee1';
const PROFILE_PENDING = 'eeeeeeeeeeeeeeeeeeeeeee2';
const PROFILE_RETIRED = 'eeeeeeeeeeeeeeeeeeeeeee3';
const PROFILE_NO_IMAGE = 'eeeeeeeeeeeeeeeeeeeeeee4';
const OWN_VIDEO = 'ccccccccccccccccccccccc1';
const OTHER_VIDEO = 'ccccccccccccccccccccccc2';
const GROUP_VIDEO = 'ccccccccccccccccccccccc3';
const ADMIN_VIDEO = 'ccccccccccccccccccccccc4';
const MISSING_VIDEO = 'ccccccccccccccccccccccc9';
const GROUP = 'bbbbbbbbbbbbbbbbbbbbbbb1';

const staff = (user, data = {}, options = {}) => ({data, options: {...options, context: {user}}});
const worker = (data = {}, options = {}) => ({data, options: {...options, context: {integration: {id: 'integration-1'}}}});

const avatarInput = (extra = {}) => ({
    video_asset_id: OWN_VIDEO,
    presenter: {profile_id: PROFILE_OK},
    lines: [{text: 'こんにちは。今日は家族の写真を紹介します。'}],
    voice: {provider: 'qwen', speed: 0.85},
    aspect: '16:9',
    source_duration_seconds: 20,
    ...extra
});
const addAvatar = (user, avatar, extra = {}) => staff(user, {socialaimediajobs: [{
    job_type: 'media_avatar',
    file_url: 'https://example.test/clip.mp4',
    input_file_name: 'clip.mp4',
    target_lang: 'ja',
    avatar,
    ...extra
}]});

// expected: the error's fields ({errorType, code}) or a predicate on the error.
const rejects = (promise, expected) => assert.rejects(promise, error => (typeof expected === 'function'
    ? expected(error)
    : Object.entries(expected).every(([key, value]) => error[key] === value)) || assert.fail(`${error.errorType}/${error.code}: ${error.message}`));

describe('Media jobs: media_avatar (video-i2v-plan PR 6a-G)', function () {
    let database;
    let models;
    let jobs;
    const savedEnv = {};
    const ENV = ['VIDEO_JOB_MAX_COST_USD', 'VIDEO_JOB_MONTHLY_MAX_COST_USD', 'VIDEO_JOB_VOICE_LINE_COST_USD',
        'VIDEO_JOB_MAX_SECONDS', 'VIDEO_JOB_MONTHLY_MAX_JOBS', 'VIDEO_JOB_MAX_CLIP_LINES', 'MEDIA_AVATAR_FACE_SECOND_COST_USD'];

    const load = (path) => {
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && parent.filename === path) {
                if (request === '../../models') {
                    return models;
                }
                if (request === './utils/staff-scope') {
                    return {
                        getStaffScope: async id => ({isSystemAdmin: id === ADMIN}),
                        canManageJobAsNewsroomEditor: async () => false,
                        andFilter: (a, b) => (a ? `${a}+${b}` : b),
                        nqlId: id => id
                    };
                }
                if (request === './utils/social-media-assets') {
                    return {upsertAsset: async () => {}};
                }
                if (request === '../../adapters/storage') {
                    return {getStorage: () => null};
                }
                if (request === '../../../shared/settings-cache') {
                    return {get: key => (key === 'timezone' ? 'Asia/Tokyo' : undefined)};
                }
            }
            return originalLoad.call(this, request, parent, isMain);
        });
        try {
            delete require.cache[path];
            return require(path);
        } finally {
            stub.restore();
            delete require.cache[path];
        }
    };

    const now = () => '2026-11-30 00:00:00';

    before(async function () {
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const table of ['users', 'social_media_assets', 'social_ai_media_jobs', 'social_ai_video_jobs', 'social_ai_video_cost_months',
            'social_ai_avatar_profiles', 'social_ai_avatar_profile_versions']) {
            await commands.createTable(table, database, schema[table]);
        }
        const user = id => ({
            id, name: id, slug: id, password: 'x', email: `${id}@example.test`, status: 'active', visibility: 'public',
            created_at: '2026-01-01 00:00:00', created_by: id
        });
        await database('users').insert([user(USER), user(OTHER), user(ADMIN)]);
        // The model's add, as Bookshelf would do it: defaults, then insert
        // (inside the caller's transaction).
        const SocialAiMediaJob = {
            prototype: {tableName: 'social_ai_media_jobs'},
            add: async (data, options = {}) => {
                const db = options.transacting || database;
                const id = Math.random().toString(16).slice(2, 14).padEnd(24, '0');
                const row = {
                    id, job_type: 'media_translation', visibility: 'private', scope_type: 'user', status: 'queued', progress: 0,
                    priority: 0, mode: 'subtitle_only', source_lang: 'auto', subtitle_render: 'none', output_playback_speed: 'normal',
                    retry_count: 0, settings_json: '{}', artifacts_json: '[]',
                    ...data,
                    created_at: now(), created_by: data.user_id, updated_at: now(), updated_by: data.user_id
                };
                const columns = Object.keys(schema.social_ai_media_jobs).filter(key => !key.startsWith('@@'));
                await db('social_ai_media_jobs').insert(Object.fromEntries(Object.entries(row).filter(([key]) => columns.includes(key))));
                const saved = await db('social_ai_media_jobs').where({id}).first();
                return {toJSON: () => saved, get: key => saved[key]};
            },
            findOne: async ({id}) => {
                const saved = await database('social_ai_media_jobs').where({id}).first();
                return saved ? {toJSON: () => saved, get: key => saved[key]} : null;
            },
            findPage: async options => ({data: await database('social_ai_media_jobs'), options})
        };
        models = {
            Base: {knex: database},
            SocialAiMediaJob,
            SocialGroup: {findOne: async () => null, canAccessGroup: async () => false}
        };
        jobs = load(jobsPath);
    });

    beforeEach(async function () {
        ENV.forEach((name) => {
            savedEnv[name] = process.env[name];
            delete process.env[name];
        });
        for (const table of ['social_ai_media_jobs', 'social_ai_video_jobs', 'social_ai_video_cost_months',
            'social_ai_avatar_profile_versions', 'social_ai_avatar_profiles', 'social_media_assets']) {
            await database(table).del();
        }
        const asset = (id, userId) => ({
            id, user_id: userId, group_id: null, owner_scope: 'user', storage_key: `gallery/${id}.jpg`,
            storage_key_hash: id, storage_url: `https://cdn.example.test/${id}.jpg`, asset_type: 'image', created_at: '2026-01-01 00:00:00'
        });
        await database('social_media_assets').insert([asset(OWN_PHOTO, USER), asset(OTHER_PHOTO, OTHER), asset(PROFILE_IMAGE, ADMIN)]);
        const video = (id, userId, extra = {}) => ({
            ...asset(id, userId), storage_key: `gallery/${id}.mp4`, storage_url: `https://cdn.example.test/${id}.mp4`,
            asset_type: 'video', original_filename: `${id}.mp4`, ...extra
        });
        await database('social_media_assets').insert([
            video(OWN_VIDEO, USER), video(OTHER_VIDEO, OTHER), video(ADMIN_VIDEO, ADMIN),
            video(GROUP_VIDEO, USER, {group_id: GROUP, owner_scope: 'group'})
        ]);
        const profile = (id, status, rights) => ({
            id, slug: id, display_name: `案内役 ${id.slice(-1)}`, voice_provider: 'qwen', voice_name: 'Ono Anna', locale: 'ja-JP',
            status, rights_status: rights, created_at: now(), updated_at: now()
        });
        await database('social_ai_avatar_profiles').insert([
            profile(PROFILE_OK, 'active', 'approved'), profile(PROFILE_PENDING, 'active', 'pending'),
            profile(PROFILE_RETIRED, 'retired', 'approved'), profile(PROFILE_NO_IMAGE, 'active', 'approved')
        ]);
        const version = (profileId, imageAssetId) => ({
            id: `f${profileId.slice(1)}`, profile_id: profileId, version: 1, image_asset_id: imageAssetId, status: 'active',
            created_at: now(), updated_at: now()
        });
        await database('social_ai_avatar_profile_versions').insert([
            version(PROFILE_OK, PROFILE_IMAGE), version(PROFILE_PENDING, PROFILE_IMAGE),
            version(PROFILE_RETIRED, PROFILE_IMAGE), version(PROFILE_NO_IMAGE, null)
        ]);
    });

    afterEach(function () {
        ENV.forEach((name) => {
            if (savedEnv[name] === undefined) {
                delete process.env[name];
            } else {
                process.env[name] = savedEnv[name];
            }
        });
    });

    after(async function () {
        await database.destroy();
    });

    describe('input check (utils/media-avatar-payload)', function () {
        it('needs exactly one presenter, and the people consent for an uploaded photo', function () {
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({presenter: {}}), {lang: 'ja'}), /exactly one/);
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({presenter: {profile_id: PROFILE_OK, photo_asset_id: OWN_PHOTO}}), {lang: 'ja'}), /exactly one/);
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({presenter: {photo_asset_id: OWN_PHOTO}}), {lang: 'ja'}),
                error => error.code === 'MEDIA_AVATAR_PEOPLE_CONSENT_REQUIRED');
            const ok = avatarPayload.validateMediaAvatarInput(avatarInput({presenter: {photo_asset_id: OWN_PHOTO, people_consent: true}}), {lang: 'ja'});
            assert.equal(ok.photoAssetId, OWN_PHOTO);
        });

        it('refuses unknown fields, a bad shape and a video longer than the avatar length (139 s at 7 USD)', function () {
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({image_url: 'https://x'}), {lang: 'ja'}), /not a known field/);
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({aspect: '1:1'}), {lang: 'ja'}), /aspect/);
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({voice: {speed: 3}}), {lang: 'ja'}), /speed/);
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({source_duration_seconds: undefined}), {lang: 'ja'}), /source_duration_seconds/);
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({source_duration_seconds: 140}), {lang: 'ja'}),
                error => error.code === 'VIDEO_JOB_TOO_LONG' && error.errorDetails.reason === 'too_long' && error.errorDetails.max_seconds === 139);
            assert.equal(avatarPayload.validateMediaAvatarInput(avatarInput({source_duration_seconds: 139}), {lang: 'ja'}).avatar.used_seconds, 139);
            // Trimmed to 50 s of a 190 s video: allowed.
            assert.equal(avatarPayload.validateMediaAvatarInput(avatarInput({source_duration_seconds: 190, trim_start: 140}), {lang: 'ja'}).avatar.used_seconds, 50);
            // An old VIDEO_JOB_MAX_SECONDS still set wins when it is smaller.
            process.env.VIDEO_JOB_MAX_SECONDS = '60';
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({source_duration_seconds: 61}), {lang: 'ja'}),
                error => error.code === 'VIDEO_JOB_TOO_LONG' && error.errorDetails.max_seconds === 60);
        });

        it('keeps the dialog defaults: speed 0.85, original sound 0 with a script and 1 without, captions on, portrait', function () {
            const scripted = avatarPayload.validateMediaAvatarInput({video_asset_id: OWN_VIDEO, presenter: {profile_id: PROFILE_OK}, lines: ['一言'], source_duration_seconds: 10}, {lang: 'ja'}).avatar;
            assert.equal(scripted.voice.speed, 0.85);
            assert.equal(scripted.original_audio_volume, 0);
            // Captions default to the narration, as the dialog does (plan 5.4): a job made without the dialog (MCP) gets them too.
            assert.equal(scripted.captions, 'narration');
            assert.equal(scripted.aspect, '9:16');
            assert.equal(scripted.fit, 'contain-blur');
            const transcribed = avatarPayload.validateMediaAvatarInput({video_asset_id: OWN_VIDEO, presenter: {profile_id: PROFILE_OK}, source_duration_seconds: 10}, {lang: 'ja'}).avatar;
            assert.equal(transcribed.original_audio_volume, 1);
        });

        it('estimates voice lines and face seconds by chunks, and refuses over the per-job cap shared with video jobs', function () {
            // 21 chars at 7 chars/s × 0.85 = 3.5 s; narration 0.3 + 3.5 = 3.8 s, 1 chunk:
            // face = ceil(3.8 + 1.5) = 6 s (rounding up + the 1 s asked beyond the chunk); 1 voice line.
            const one = avatarPayload.validateMediaAvatarInput(avatarInput(), {lang: 'ja'}).estimate;
            assert.deepEqual([one.voice_lines, one.face_seconds, one.total_usd], [1, 6, 0.302]);
            assert.equal(one.narration_seconds, 3.8);
            // No script: the trimmed video (20 s) may be spoken, 2 lines, 2 chunks: ceil(20 + 3) = 23.
            const whole = avatarPayload.validateMediaAvatarInput(avatarInput({lines: []}), {lang: 'ja'}).estimate;
            assert.deepEqual([whole.voice_lines, whole.face_seconds, whole.total_usd], [2, 23, 1.154]);
            // The estimate carries the copy the runner checks against (plan §6).
            assert.equal(one.max_cost_usd, 7);
            assert.equal(one.max_seconds, 139);
            assert.deepEqual(one.prices, {face_second_usd: 0.05, voice_line_usd: 0.002});
            process.env.VIDEO_JOB_MAX_COST_USD = '0.1';
            // The USD is checked first (the length comes from it), with the numbers in details.
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({lines: []}), {lang: 'ja'}),
                error => error.code === 'VIDEO_JOB_BUDGET_EXCEEDED' && error.errorDetails.reason === 'job_cost'
                    && error.errorDetails.estimate_usd === 1.154 && error.errorDetails.max_job_usd === 0.1);
        });

        it('face_scope: all by default, first and first_last limit face seconds, and none permits no presenter', function () {
            process.env.VIDEO_JOB_MAX_SECONDS = '120';
            process.env.VIDEO_JOB_MAX_CLIP_LINES = '40';
            // 6 lines of 59 chars ≈ 9.9 s (a 1-minute narration): every line is its own chunk.
            const lines = Array.from({length: 6}, () => ({text: 'あ'.repeat(59)}));
            const input = extra => avatarInput({lines, source_duration_seconds: 62, ...extra});
            const old = avatarPayload.validateMediaAvatarInput(input(), {lang: 'ja'});
            assert.equal(old.avatar.face_scope, 'all');
            assert.equal(old.estimate.face_scope, 'all');
            const all = avatarPayload.validateMediaAvatarInput(input({face_scope: 'all'}), {lang: 'ja'}).estimate;
            assert.deepEqual(all, old.estimate);
            // all: 0.3 + 6 × 9.92 + 5 × 0.3 = 61.3 s in 6 chunks → ceil(61.3 + 9) = 71 s of face.
            assert.equal(all.face_seconds, 71);
            const first = avatarPayload.validateMediaAvatarInput(input({face_scope: 'first'}), {lang: 'ja'});
            assert.equal(first.avatar.face_scope, 'first');
            // first: 0.3 + 9.92 in 1 chunk → ceil(10.2 + 1.5) = 12 s of face; the voice is still made for all 6 lines.
            assert.deepEqual([first.estimate.face_scope, first.estimate.voice_lines, first.estimate.face_seconds], ['first', 6, 12]);
            assert.equal(first.estimate.total_usd, 0.612);
            const firstLast = avatarPayload.validateMediaAvatarInput(input({face_scope: 'first_last'}), {lang: 'ja'});
            assert.deepEqual([firstLast.estimate.face_scope, firstLast.estimate.face_seconds], ['first_last', 24]);
            assert.equal(firstLast.estimate.max_seconds, 120);
            const oneLineFirstLast = avatarPayload.validateMediaAvatarInput(input({face_scope: 'first_last', lines: [{text: '一言だけです。'}]}), {lang: 'ja'});
            const oneLineFirst = avatarPayload.validateMediaAvatarInput(input({face_scope: 'first', lines: [{text: '一言だけです。'}]}), {lang: 'ja'});
            assert.equal(oneLineFirstLast.estimate.face_seconds, oneLineFirst.estimate.face_seconds);
            assert.equal(all.total_usd, 3.562);
            // The length and the held seconds are those of the whole narration, whatever the scope.
            assert.equal(first.estimate.narration_seconds, all.narration_seconds);
            // A first line over 15 s takes 2 chunks (the runner splits it at its quietest point).
            const longFirst = avatarPayload.validateMediaAvatarInput(input({face_scope: 'first', lines: [{text: 'あ'.repeat(119)}, ...lines.slice(1)], source_duration_seconds: 80}), {lang: 'ja'}).estimate;
            assert.equal(longFirst.face_seconds, Math.ceil(0.3 + 119 / 5.95 + 3 - 1e-9));
            // A "sentence" is a line (the dialog asks for one sentence per line; the runner times the narration line
            // by line): two sentences written on the first line are its face, the same as the runner makes.
            const twoOnFirst = avatarPayload.validateMediaAvatarInput(input({face_scope: 'first', lines: [{text: `${'あ'.repeat(29)}。${'い'.repeat(29)}`}, ...lines.slice(1)]}), {lang: 'ja'}).estimate;
            assert.equal(twoOnFirst.face_seconds, 12);
            // Without a script: the first segment of the transcription is not known before the job runs, so one
            // chunk (13 s, the size the estimate takes for a transcription) is counted → ceil(13 + 1.5) = 15 s.
            // The runner checks the real first segment against the per-job cap before sending.
            const transcribed = avatarPayload.validateMediaAvatarInput(avatarInput({lines: [], face_scope: 'first', source_duration_seconds: 60}), {lang: 'ja'}).estimate;
            assert.deepEqual([transcribed.voice_lines, transcribed.face_seconds], [6, 15]);
            // Not less than one Wan3 call of the runner (a chunk up to 14 s, asked as ceil(14 + 1) = 15 s).
            assert.ok(transcribed.face_seconds >= Math.ceil(14 + 1));
            // A video shorter than a chunk: the face is only as long as the video.
            assert.equal(avatarPayload.validateMediaAvatarInput(avatarInput({lines: [], face_scope: 'first', source_duration_seconds: 5}), {lang: 'ja'}).estimate.face_seconds, 7);
            const none = avatarPayload.validateMediaAvatarInput(input({face_scope: 'none', presenter: undefined}), {lang: 'ja'});
            assert.equal(none.avatar.presenter, null);
            assert.equal(none.estimate.face_scope, 'none');
            assert.equal(none.estimate.face_seconds, 0);
            assert.equal(none.estimate.face_usd, 0);
            assert.equal(none.estimate.total_usd, 0.012);
            assert.throws(() => avatarPayload.validateMediaAvatarInput(input({face_scope: 'none', presenter: {profile_id: PROFILE_OK}}), {lang: 'ja'}), /must be omitted/);
            ['half', 1].forEach((face_scope) => {
                assert.throws(() => avatarPayload.validateMediaAvatarInput(input({face_scope}), {lang: 'ja'}), error => error.code === 'MEDIA_AVATAR_INVALID_INPUT');
            });
        });

        it('first is not bounded by the face seconds: the voice-only length (180 s at 7 USD), the cost still checked', function () {
            // 7 USD: all may be at most 139 s (face + voice a second); first the technical 180 s.
            const lines = Array.from({length: 16}, () => ({text: 'あ'.repeat(59)}));
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({lines, source_duration_seconds: 165}), {lang: 'ja'}),
                error => error.code === 'VIDEO_JOB_BUDGET_EXCEEDED' || error.code === 'VIDEO_JOB_TOO_LONG');
            const first = avatarPayload.validateMediaAvatarInput(avatarInput({lines, source_duration_seconds: 165, face_scope: 'first'}), {lang: 'ja'}).estimate;
            assert.equal(first.face_seconds, 12);
            // The copy the runner checks against carries the scope's length.
            assert.equal(first.max_seconds, 180);
            assert.equal(avatarPayload.validateMediaAvatarInput(avatarInput(), {lang: 'ja'}).estimate.max_seconds, 139);
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({lines: lines.slice(0, 1), source_duration_seconds: 185, face_scope: 'first'}), {lang: 'ja'}),
                error => error.code === 'VIDEO_JOB_TOO_LONG' && error.errorDetails.max_seconds === 180);
            // An old length env still set wins when smaller (never looser than before), for first too.
            process.env.VIDEO_JOB_MAX_SECONDS = '60';
            assert.equal(avatarPayload.validateMediaAvatarInput(avatarInput({face_scope: 'first'}), {lang: 'ja'}).estimate.max_seconds, 60);
            delete process.env.VIDEO_JOB_MAX_SECONDS;
            // A tiny per-job cap still refuses the first line's face.
            process.env.VIDEO_JOB_MAX_COST_USD = '0.5';
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({lines, source_duration_seconds: 165, face_scope: 'first'}), {lang: 'ja'}),
                error => error.code === 'VIDEO_JOB_BUDGET_EXCEEDED' && error.errorDetails.estimate_usd === 0.632);
        });

        it('counts the sentence gaps (0.3 s) as face seconds: a 2-minute narration is about 10 chunks', function () {
            process.env.VIDEO_JOB_MAX_SECONDS = '120';
            process.env.VIDEO_JOB_MAX_CLIP_LINES = '40';
            // 28 lines of 23 chars ≈ 3.87 s each: 0.3 + 28 × 3.87 + 27 × 0.3 = 116.6 s.
            const lines = Array.from({length: 28}, () => ({text: 'あ'.repeat(23)}));
            const estimate = avatarPayload.validateMediaAvatarInput(avatarInput({lines, source_duration_seconds: 120}), {lang: 'ja'}).estimate;
            assert.equal(estimate.narration_seconds, 116.6);
            // Packed up to 15 s: 3 lines a chunk → 10 chunks: ceil(116.6 + 15) = 132.
            assert.equal(estimate.face_seconds, 132);
            assert.equal(avatarPayload.narrationPlan(lines, 7 * 0.85).chunks, 10);
        });

        it('counts the chunks the runner makes (packed between lines up to 15 s), never fewer', function () {
            // 7 lines of 48 chars ≈ 8.07 s: two do not fit in 15 s, so 7 calls (not ceil(58.6 / 13) = 5).
            const lines = Array.from({length: 7}, () => ({text: 'あ'.repeat(48)}));
            assert.equal(avatarPayload.narrationPlan(lines, 7 * 0.85).chunks, 7);
            const estimate = avatarPayload.validateMediaAvatarInput(avatarInput({lines, source_duration_seconds: 60}), {lang: 'ja'}).estimate;
            assert.equal(estimate.face_seconds, Math.ceil(estimate.narration_seconds + 7 * 1.5));
            // A 20 s line takes 2 chunks.
            assert.equal(avatarPayload.narrationPlan([{text: 'あ'.repeat(119)}], 7 * 0.85).chunks, 2);
            // After a line over 15 s the next lines start a new chunk: the 20 s line takes 2, the two 3.4 s lines after it 1 together.
            const long = {text: 'あ'.repeat(119)};
            const short = [{text: 'い'.repeat(20)}, {text: 'う'.repeat(20)}];
            assert.equal(avatarPayload.narrationPlan(short, 7 * 0.85).chunks, 1);
            assert.equal(avatarPayload.narrationPlan([long, ...short], 7 * 0.85).chunks, 2 + 1);
        });

        it('refuses a script longer than the video before anything is made, with the numbers to fix it (plan 4.1)', function () {
            // 10 lines of 40 chars ≈ 6.72 s each: 0.3 + 67.2 + 2.7 = 70.2 s for a 60 s video: 10.2 s over,
            // 5.2 s past the 5 s grace = 5.23 × 5.95 ≈ 32 characters to cut.
            const lines = Array.from({length: 10}, () => ({text: 'あ'.repeat(40)}));
            let caught;
            try {
                avatarPayload.validateMediaAvatarInput(avatarInput({lines, source_duration_seconds: 60}), {lang: 'ja'});
            } catch (error) {
                caught = error;
            }
            assert.equal(caught?.code, 'MEDIA_AVATAR_SCRIPT_TOO_LONG');
            assert.deepEqual(caught.errorDetails, {narration_seconds: 70.2, video_seconds: 60, over_seconds: 10.2, over_chars: 32});
            // Trimmed to more than 5 s fewer than the narration (3 lines ≈ 21.1 s for 10 s): refused too.
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({lines: lines.slice(0, 3), source_duration_seconds: 60, trim_end: 10}), {lang: 'ja'}),
                error => error.code === 'MEDIA_AVATAR_SCRIPT_TOO_LONG' && error.errorDetails.video_seconds === 10);
            // English counts words (about 6 characters a word).
            let english;
            try {
                avatarPayload.validateMediaAvatarInput(avatarInput({lines: [{text: 'word '.repeat(60).trim()}], source_duration_seconds: 10}), {lang: 'en'});
            } catch (error) {
                english = error;
            }
            assert.equal(english?.code, 'MEDIA_AVATAR_SCRIPT_TOO_LONG');
            // 299 chars at 14 × 0.85 = 25.1 s + 0.3 = 25.4 s; 15.4 s over, 10.4 s past the grace = 124 chars ≈ 21 words.
            assert.deepEqual(english.errorDetails, {narration_seconds: 25.4, video_seconds: 10, over_seconds: 15.4, over_chars: 21});
            // Without a script the runner checks the real voice (it is placed at the video's own times).
            assert.doesNotThrow(() => avatarPayload.validateMediaAvatarInput(avatarInput({lines: [], source_duration_seconds: 10}), {lang: 'ja'}));
        });

        it('the endpoint refuses a script longer than the video and adds nothing; the API answer carries errors[0].details', async function () {
            const lines = Array.from({length: 10}, () => ({text: 'あ'.repeat(40)}));
            let caught;
            await assert.rejects(jobs.add.query(addAvatar(USER, avatarInput({lines, source_duration_seconds: 60}))), (error) => {
                caught = error;
                return error.code === 'MEDIA_AVATAR_SCRIPT_TOO_LONG';
            });
            assert.equal((await database('social_ai_media_jobs')).length, 0);
            // Ghost's JSON error renderer (the one the admin API uses) puts errorDetails in errors[0].details.
            const {jsonErrorRenderer} = require('@tryghost/mw-error-handler');
            let body;
            jsonErrorRenderer(caught, {method: 'POST', url: '/ghost/api/admin/social/ai/media/jobs/'}, {json: (value) => {
                body = value;
            }}, () => {});
            assert.equal(body.errors[0].code, 'MEDIA_AVATAR_SCRIPT_TOO_LONG');
            assert.deepEqual(body.errors[0].details, {narration_seconds: 70.2, video_seconds: 60, over_seconds: 10.2, over_chars: 32});
            // The message has the numbers too (for MCP and other callers that do not show details).
            assert.match(caught.message, /about 10\.2 s longer .* up to 5 s longer is made by holding the last frame\. Cut about 32 characters/);
        });

        it('a narration up to 5 s longer than the video is made (the last frame held); past 5 s is refused, asking to cut at least 1 character', function () {
            assert.equal(avatarPayload.SCRIPT_OVER_GRACE_SECONDS, 5);
            // 1 line: 0.3 + 60 chars / 5.95 ≈ 10.38 s.
            const line = {text: 'あ'.repeat(60)};
            const narration = 0.3 + 60 / (7 * 0.85);
            const make = video => avatarPayload.validateMediaAvatarInput(avatarInput({lines: [line], source_duration_seconds: video, trim_end: undefined}), {lang: 'ja'});
            // Exactly as long: nothing held. 2 s and 5 s over: made, the extra seconds held.
            assert.equal(make(narration + 1e-6).estimate.hold_seconds, 0);
            assert.equal(make(narration - 2).estimate.hold_seconds, 2);
            assert.equal(make(narration - 5 + 1e-6).estimate.hold_seconds, 5);
            // 5.1 s over: refused (0.1 s past the grace = 1 character).
            let caught;
            try {
                make(narration - 5.1);
            } catch (error) {
                caught = error;
            }
            assert.equal(caught?.code, 'MEDIA_AVATAR_SCRIPT_TOO_LONG');
            assert.equal(caught.errorDetails.over_seconds, 5.1);
            assert.equal(caught.errorDetails.over_chars, 1);
            // A tiny excess past the grace still asks for at least 1 character, and is never said to be only "5 s" longer.
            caught = null;
            try {
                make(narration - 5.01);
            } catch (error) {
                caught = error;
            }
            assert.equal(caught?.code, 'MEDIA_AVATAR_SCRIPT_TOO_LONG');
            assert.equal(caught.errorDetails.over_chars, 1);
            assert.equal(caught.errorDetails.over_seconds, 5.1);
            // estimate() alone carries the held seconds too (not only the input check).
            assert.equal(avatarPayload.estimate({lines: [line], voice: {speed: 0.85}, used_seconds: narration - 2}, 'ja').hold_seconds, 2);
        });

        it('counts the held seconds in the length of the finished video', function () {
            process.env.VIDEO_JOB_MAX_SECONDS = '120';
            process.env.VIDEO_JOB_MAX_CLIP_LINES = '40';
            // 20 lines: 6 + 685 / 5.95 ≈ 121.1 s. A 118 s video: 3.1 s held → 121.1 s, over the 120 s limit.
            const lines = [...Array.from({length: 19}, () => ({text: 'あ'.repeat(32)})), {text: 'い'.repeat(77)}];
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({lines, source_duration_seconds: 118}), {lang: 'ja'}),
                error => error.code === 'VIDEO_JOB_TOO_LONG' && error.errorDetails.estimate_seconds === 121.1);
            // A 117 s script for the same 118 s video holds nothing and passes.
            const shorter = [...Array.from({length: 19}, () => ({text: 'あ'.repeat(32)})), {text: 'い'.repeat(50)}];
            assert.equal(avatarPayload.validateMediaAvatarInput(avatarInput({lines: shorter, source_duration_seconds: 118}), {lang: 'ja'}).estimate.hold_seconds, 0);
        });

        it('captions none asked explicitly is kept; a 15 to 30 s line goes all the way through add', async function () {
            assert.equal(avatarPayload.validateMediaAvatarInput(avatarInput({captions: 'none'}), {lang: 'ja'}).avatar.captions, 'none');
            const created = (await jobs.add.query(addAvatar(USER, avatarInput({lines: [{text: 'あ'.repeat(119)}], source_duration_seconds: 30})))).toJSON();
            assert.equal(JSON.parse(created.settings_json).avatar.lines[0].text.length, 119);
        });

        it('refuses a line longer than 30 s (the runner splits a line over 15 s at its quietest point)', function () {
            // 300 Japanese characters at 7 × 0.85 chars/s = 50 s.
            assert.throws(() => avatarPayload.validateMediaAvatarInput(avatarInput({lines: [{text: 'あ'.repeat(300)}], source_duration_seconds: 60}), {lang: 'ja'}),
                error => error.code === 'MEDIA_AVATAR_LINE_TOO_LONG');
            // 178 chars ≈ 29.9 s: allowed now (it was over the old 15 s).
            assert.equal(avatarPayload.validateMediaAvatarInput(avatarInput({lines: [{text: 'あ'.repeat(178)}], source_duration_seconds: 60}), {lang: 'ja'}).estimate.narration_seconds, 30.2);
        });

        it('lets an old runner (no job_types) claim translations only', function () {
            assert.deepEqual(avatarPayload.claimableJobTypes(undefined), ['media_translation']);
            assert.deepEqual(avatarPayload.claimableJobTypes(['media_translation', 'media_avatar']), ['media_translation', 'media_avatar']);
            assert.deepEqual(avatarPayload.claimableJobTypes('media_avatar'), ['media_avatar']);
            // Named but unknown (a typo): refused, never read as an old runner.
            assert.throws(() => avatarPayload.claimableJobTypes(['media_avatr']), error => error.code === 'MEDIA_JOB_INVALID_TYPE');
            assert.throws(() => avatarPayload.claimableJobTypes(['media_avatar', 'x']), error => error.code === 'MEDIA_JOB_INVALID_TYPE');
            assert.throws(() => avatarPayload.normalizeJobType('media_other'), error => error.code === 'MEDIA_JOB_INVALID_TYPE');
        });
    });

    describe('add', function () {
        it('resolves an approved profile\'s image and voice, records the estimate and holds it in the month', async function () {
            const created = (await jobs.add.query(addAvatar(USER, avatarInput()))).toJSON();
            assert.equal(created.job_type, 'media_avatar');
            assert.equal(created.tts_voice, 'Ono Anna');
            assert.equal(created.cost_month.length, 7);
            assert.equal(created.cost_estimate_micros, 302000);
            assert.equal(created.cost_reserved_micros, 302000);
            const settings = JSON.parse(created.settings_json);
            assert.equal(settings.avatar.presenter.image_url, `https://cdn.example.test/${PROFILE_IMAGE}.jpg`);
            assert.equal(settings.avatar.presenter.display_name, '案内役 1');
            assert.equal(settings.avatar.voice.voice, 'Ono Anna');
            assert.equal(settings.avatar.estimate.total_usd, 0.302);
        });

        it('stores face_scope and the estimate of the scope on the job (the runner reads both)', async function () {
            const lines = Array.from({length: 6}, () => ({text: 'あ'.repeat(59)}));
            const created = (await jobs.add.query(addAvatar(USER, avatarInput({lines, source_duration_seconds: 62, face_scope: 'first'})))).toJSON();
            const settings = JSON.parse(created.settings_json);
            assert.equal(settings.avatar.face_scope, 'first');
            assert.equal(settings.avatar.estimate.face_seconds, 12);
            // The copy the runner compares against: the first scope's length (voice_only, 180 s at 7 USD).
            assert.equal(settings.avatar.estimate.max_seconds, 180);
            assert.equal(created.cost_estimate_micros, 612000);
            const old = (await jobs.add.query(addAvatar(USER, avatarInput()))).toJSON();
            assert.equal(JSON.parse(old.settings_json).avatar.face_scope, 'all');
        });

        it('creates a no-presenter media_avatar job without charging avatar generation', async function () {
            const created = (await jobs.add.query(addAvatar(USER, avatarInput({face_scope: 'none', presenter: undefined})))).toJSON();
            const savedAvatar = JSON.parse(created.settings_json).avatar;
            assert.equal(savedAvatar.face_scope, 'none');
            assert.equal(savedAvatar.presenter.profile_id, null);
            assert.equal(savedAvatar.presenter.photo_asset_id, null);
            assert.equal(savedAvatar.estimate.face_seconds, 0);
            assert.equal(savedAvatar.estimate.face_usd, 0);
            assert.equal(created.cost_estimate_micros, 2000);
        });

        it('stores the first_last scope and charges only the first and last sentence face', async function () {
            const lines = Array.from({length: 6}, () => ({text: 'あ'.repeat(59)}));
            const created = (await jobs.add.query(addAvatar(USER, avatarInput({lines, source_duration_seconds: 62, face_scope: 'first_last'})))).toJSON();
            const savedAvatar = JSON.parse(created.settings_json).avatar;
            assert.equal(savedAvatar.face_scope, 'first_last');
            assert.equal(savedAvatar.estimate.face_seconds, 24);
            assert.equal(created.cost_estimate_micros, 1212000);
        });

        it('takes the video from the creator\'s own gallery asset, not from the request\'s file_url', async function () {
            const created = (await jobs.add.query(addAvatar(USER, avatarInput(), {
                file_url: 'https://evil.test/other.mp4', input_asset_url: 'https://evil.test/direct.mp4', input_file_name: 'other.mp4'
            }))).toJSON();
            assert.equal(created.input_asset_url, `https://cdn.example.test/${OWN_VIDEO}.mp4`);
            assert.equal(created.input_file_name, `${OWN_VIDEO}.mp4`);
            const settings = JSON.parse(created.settings_json);
            assert.equal(settings.avatar.video_asset_id, OWN_VIDEO);
            assert.equal(settings.file_url, undefined);
            assert.equal(settings.input_asset_url, undefined);
        });

        it('needs a video: avatar.video_asset_id, or (an older front) a file_url', async function () {
            const noVideo = avatarInput();
            delete noVideo.video_asset_id;
            await rejects(jobs.add.query(addAvatar(USER, noVideo, {file_url: undefined})), {code: 'MEDIA_AVATAR_INVALID_INPUT'});
            await rejects(jobs.add.query(addAvatar(USER, avatarInput({video_asset_id: 'not-an-id'}))), {code: 'MEDIA_AVATAR_INVALID_INPUT'});
            assert.equal((await database('social_ai_media_jobs')).length, 0);
        });

        it('an older front (file_url only) still works, but only with the creator\'s own video', async function () {
            const noVideo = avatarInput();
            delete noVideo.video_asset_id;
            // The gallery's url and an upload's storageUrl are the asset's storage_url.
            const created = (await jobs.add.query(addAvatar(USER, noVideo, {file_url: `https://cdn.example.test/${OWN_VIDEO}.mp4`}))).toJSON();
            assert.equal(created.input_asset_url, `https://cdn.example.test/${OWN_VIDEO}.mp4`);
            assert.equal(JSON.parse(created.settings_json).avatar.video_asset_id, OWN_VIDEO);
            // Another user's video, the creator's group video, an unknown URL
            // and the creator's photo are all refused.
            for (const url of [`https://cdn.example.test/${OTHER_VIDEO}.mp4`, `https://cdn.example.test/${GROUP_VIDEO}.mp4`, 'https://evil.test/x.mp4']) {
                await rejects(jobs.add.query(addAvatar(USER, noVideo, {file_url: url})), {errorType: 'NoPermissionError'});
            }
            await rejects(jobs.add.query(addAvatar(USER, noVideo, {file_url: `https://cdn.example.test/${OWN_PHOTO}.jpg`})), {errorType: 'ValidationError'});
            // A remake from an older front sends the old job's file_url and base_job_id.
            const remake = (await jobs.add.query(addAvatar(USER, {...noVideo, base_job_id: created.id}, {file_url: created.input_asset_url}))).toJSON();
            assert.equal(JSON.parse(remake.settings_json).avatar.base_job_id, created.id);
            assert.equal((await database('social_ai_media_jobs')).length, 2);
        });

        it('uses only a video the creator uploaded to their own area (same rule as clip-presenter)', async function () {
            // Another user's video, the creator's video in a group, and — like
            // clip-presenter — not an admin either (a video of people is not
            // pulled in by an admin).
            await rejects(jobs.add.query(addAvatar(USER, avatarInput({video_asset_id: OTHER_VIDEO}))), {errorType: 'NoPermissionError'});
            await rejects(jobs.add.query(addAvatar(USER, avatarInput({video_asset_id: GROUP_VIDEO}))), {errorType: 'NoPermissionError'});
            await rejects(jobs.add.query(addAvatar(ADMIN, avatarInput({video_asset_id: OWN_VIDEO}))), {errorType: 'NoPermissionError'});
            // An admin cannot make a job for another user: neither with the
            // admin's video nor with that user's own video.
            await rejects(jobs.add.query(addAvatar(ADMIN, avatarInput({video_asset_id: ADMIN_VIDEO}), {user_id: USER})), {errorType: 'NoPermissionError'});
            await rejects(jobs.add.query(addAvatar(ADMIN, avatarInput({video_asset_id: OWN_VIDEO}), {user_id: USER})),
                error => error.errorType === 'NoPermissionError' && /only be made for yourself/.test(error.message));
            const ownAdmin = (await jobs.add.query(addAvatar(ADMIN, avatarInput({video_asset_id: ADMIN_VIDEO})))).toJSON();
            assert.equal(ownAdmin.input_asset_url, `https://cdn.example.test/${ADMIN_VIDEO}.mp4`);
            assert.equal((await database('social_ai_media_jobs')).length, 1);
        });

        it('an integration names the user, and only that user\'s own video is used', async function () {
            const asWorker = (userId, videoId) => worker({socialaimediajobs: [{
                job_type: 'media_avatar', target_lang: 'ja', user_id: userId, avatar: avatarInput({video_asset_id: videoId})
            }]});
            const created = (await jobs.add.query(asWorker(USER, OWN_VIDEO))).toJSON();
            assert.equal(created.user_id, USER);
            assert.equal(created.input_asset_url, `https://cdn.example.test/${OWN_VIDEO}.mp4`);
            await rejects(jobs.add.query(asWorker(OTHER, OWN_VIDEO)), {errorType: 'NoPermissionError'});
            // No user named: no owner, so no video can be checked.
            await rejects(jobs.add.query(asWorker(undefined, OWN_VIDEO)), error => error.errorType === 'NoPermissionError' && /A user is required/.test(error.message));
            assert.equal((await database('social_ai_media_jobs')).length, 1);
        });

        it('refuses a missing asset and an asset that is not a video', async function () {
            await rejects(jobs.add.query(addAvatar(USER, avatarInput({video_asset_id: MISSING_VIDEO}))), {errorType: 'NotFoundError'});
            await rejects(jobs.add.query(addAvatar(USER, avatarInput({video_asset_id: OWN_PHOTO}))), {errorType: 'ValidationError'});
            assert.equal((await database('social_ai_media_jobs')).length, 0);
        });

        it('keeps a chosen voice over the profile\'s', async function () {
            const created = (await jobs.add.query(addAvatar(USER, avatarInput({voice: {voice: 'Cherry'}})))).toJSON();
            assert.equal(JSON.parse(created.settings_json).avatar.voice.voice, 'Cherry');
        });

        it('refuses a profile that is not active, not approved or has no image', async function () {
            for (const id of [PROFILE_PENDING, PROFILE_RETIRED, PROFILE_NO_IMAGE, 'eeeeeeeeeeeeeeeeeeeeeee9']) {
                await rejects(jobs.add.query(addAvatar(USER, avatarInput({presenter: {profile_id: id}}))), {code: 'MEDIA_AVATAR_PROFILE_NOT_USABLE'});
            }
            assert.equal((await database('social_ai_media_jobs')).length, 0);
        });

        it('uses the creator\'s own photo, never another user\'s private one', async function () {
            const created = (await jobs.add.query(addAvatar(USER, avatarInput({presenter: {photo_asset_id: OWN_PHOTO, people_consent: true}})))).toJSON();
            assert.equal(JSON.parse(created.settings_json).avatar.presenter.image_url, `https://cdn.example.test/${OWN_PHOTO}.jpg`);
            await rejects(jobs.add.query(addAvatar(USER, avatarInput({presenter: {photo_asset_id: OTHER_PHOTO, people_consent: true}}))), {errorType: 'NoPermissionError'});
        });

        it('refuses over the monthly budget (video jobs and avatar jobs share it) and adds nothing', async function () {
            process.env.VIDEO_JOB_MONTHLY_MAX_COST_USD = '0.35';
            await jobs.add.query(addAvatar(USER, avatarInput()));
            await rejects(jobs.add.query(addAvatar(USER, avatarInput())), {code: 'VIDEO_JOB_MONTHLY_BUDGET_EXCEEDED'});
            assert.equal((await database('social_ai_media_jobs')).length, 1);
        });

        it('takes base_job_id only from a media_avatar job of the same creator', async function () {
            const base = (await jobs.add.query(addAvatar(USER, avatarInput()))).toJSON();
            const remake = (await jobs.add.query(addAvatar(USER, avatarInput({base_job_id: base.id})))).toJSON();
            assert.equal(JSON.parse(remake.settings_json).avatar.base_job_id, base.id);
            await rejects(jobs.add.query(addAvatar(OTHER, avatarInput({video_asset_id: OTHER_VIDEO, base_job_id: base.id}))), {code: 'MEDIA_AVATAR_BASE_JOB_NOT_USABLE'});
        });

        it('leaves a translation as it was and refuses `avatar` on it', async function () {
            const translation = (await jobs.add.query(staff(USER, {socialaimediajobs: [{file_url: 'https://example.test/a.mp4', target_lang: 'en'}]}))).toJSON();
            assert.equal(translation.job_type, 'media_translation');
            assert.equal(translation.cost_month, null);
            await rejects(jobs.add.query(staff(USER, {socialaimediajobs: [{file_url: 'https://example.test/a.mp4', target_lang: 'en', avatar: avatarInput()}]})),
                {code: 'MEDIA_AVATAR_INVALID_INPUT'});
        });
    });

    // front docs/planning/video-limits-simplify-plan.md §1, §10: a translation
    // (a long video, about 6 minutes) is outside every video limit — the
    // per-job USD, the month's USD and count, and the length — and counts in
    // no month. Fixed here before the limits are reworked.
    describe('media_translation is outside the video limits', function () {
        it('adds translations under caps that refuse any avatar, with no cost_month and nothing in the month', async function () {
            process.env.VIDEO_JOB_MAX_COST_USD = '0.001';
            process.env.VIDEO_JOB_MONTHLY_MAX_COST_USD = '0';
            process.env.VIDEO_JOB_MONTHLY_MAX_JOBS = '0';
            process.env.VIDEO_JOB_MAX_SECONDS = '1';
            for (let index = 0; index < 3; index += 1) {
                const translation = (await jobs.add.query(staff(USER, {socialaimediajobs: [{
                    file_url: `https://example.test/long-${index}.mp4`, target_lang: 'en', source_duration_seconds: 360
                }]}))).toJSON();
                assert.equal(translation.job_type, 'media_translation');
                assert.equal(translation.cost_month, null);
                assert.equal(Number(translation.cost_estimate_micros || 0), 0);
                assert.equal(Number(translation.cost_reserved_micros || 0), 0);
            }
            assert.equal((await database('social_ai_media_jobs').where({job_type: 'media_translation'})).length, 3);
            const usage = await budgetUtils.monthUsage(database, budgetUtils.monthOf(new Date(), 'Asia/Tokyo'));
            assert.deepEqual(usage, {micros: 0, jobs: 0});
            // The same caps do refuse an avatar job (so they were in effect).
            await rejects(jobs.add.query(addAvatar(USER, avatarInput())),
                error => ['VIDEO_JOB_BUDGET_EXCEEDED', 'VIDEO_JOB_TOO_LONG', 'VIDEO_JOB_MONTHLY_BUDGET_EXCEEDED', 'VIDEO_JOB_MONTHLY_COUNT_EXCEEDED'].includes(error.code));
        });
    });

    describe('claim, finish and cancel', function () {
        it('gives an avatar job only to a runner that names media_avatar', async function () {
            await jobs.add.query(addAvatar(USER, avatarInput()));
            assert.deepEqual(await jobs.claim.query(worker({worker_id: 'old'})), []);
            await rejects(jobs.claim.query(worker({worker_id: 'typo', job_types: ['media_avatr']})), {code: 'MEDIA_JOB_INVALID_TYPE'});
            const claimed = await jobs.claim.query(worker({worker_id: 'new', job_types: ['media_translation', 'media_avatar']}));
            assert.equal(claimed.job_type, 'media_avatar');
            assert.equal(claimed.avatar.presenter.profile_id, PROFILE_OK);
            assert.equal(claimed.cost_estimate_usd, 0.302);
            // The runner gets the checked gallery URL, never the request's file_url.
            assert.equal(claimed.input_asset_url, `https://cdn.example.test/${OWN_VIDEO}.mp4`);
        });

        it('records the real cost on complete and on fail', async function () {
            const a = (await jobs.add.query(addAvatar(USER, avatarInput()))).toJSON();
            await jobs.claim.query(worker({worker_id: 'w', job_types: ['media_avatar']}));
            await jobs.complete.query(worker({cost_usd: 0.05}, {id: a.id}));
            assert.equal((await database('social_ai_media_jobs').where({id: a.id}).first()).cost_actual_micros, 50000);
            const b = (await jobs.add.query(addAvatar(USER, avatarInput()))).toJSON();
            await jobs.claim.query(worker({worker_id: 'w', job_types: ['media_avatar']}));
            await jobs.fail.query(worker({cost_usd: 0.01, error_code: 'face_failed'}, {id: b.id}));
            const failed = await database('social_ai_media_jobs').where({id: b.id}).first();
            assert.equal(failed.status, 'failed');
            assert.equal(failed.cost_actual_micros, 10000);
        });

        it('gives the hold back when a queued job nobody took is canceled', async function () {
            const a = (await jobs.add.query(addAvatar(USER, avatarInput()))).toJSON();
            await jobs.cancel.query(staff(USER, {}, {id: a.id}));
            assert.equal((await database('social_ai_media_jobs').where({id: a.id}).first()).cost_reserved_micros, 0);
        });

        it('refuses retry of an avatar job (a remake uses base_job_id)', async function () {
            const a = (await jobs.add.query(addAvatar(USER, avatarInput()))).toJSON();
            await jobs.fail.query(worker({error_code: 'x'}, {id: a.id}));
            await rejects(jobs.retry.query(staff(USER, {}, {id: a.id})), {code: 'MEDIA_AVATAR_NO_RETRY'});
        });
    });

    describe('the budget cannot be written from the request (deepseek review)', function () {
        it('drops cost, status and claim fields from the body of both kinds', async function () {
            const forged = {cost_month: '2026-11', cost_actual_micros: 4000000000, cost_reserved_micros: 9, status: 'completed',
                claim_worker_id: 'x', completed_at: '2026-11-01 00:00:00', retry_count: 5};
            const translation = (await jobs.add.query(staff(USER, {socialaimediajobs: [{file_url: 'https://example.test/a.mp4', target_lang: 'en', ...forged}]}))).toJSON();
            assert.equal(translation.cost_month, null);
            assert.equal(translation.cost_actual_micros, null);
            assert.equal(translation.status, 'queued');
            assert.equal(translation.claim_worker_id, null);
            const avatar = (await jobs.add.query(addAvatar(USER, avatarInput(), forged))).toJSON();
            assert.equal(avatar.cost_actual_micros, null);
            assert.equal(avatar.cost_reserved_micros, 302000);
            assert.equal(avatar.status, 'queued');
            assert.equal(avatar.retry_count, 0);
        });

        it('takes cost_usd only from a worker integration on a claimed job', async function () {
            const a = (await jobs.add.query(addAvatar(USER, avatarInput()))).toJSON();
            await jobs.fail.query(staff(USER, {cost_usd: 4000, error_code: 'x'}, {id: a.id}));
            assert.equal((await database('social_ai_media_jobs').where({id: a.id}).first()).cost_actual_micros, null);
        });

        it('never lowers a reported cost', async function () {
            const a = (await jobs.add.query(addAvatar(USER, avatarInput()))).toJSON();
            await jobs.claim.query(worker({worker_id: 'w', job_types: ['media_avatar']}));
            await jobs.progress.query(worker({progress: 50}, {id: a.id}));
            await jobs.fail.query(worker({cost_usd: 0.05, error_code: 'x'}, {id: a.id}));
            await jobs.complete.query(worker({cost_usd: 0.01}, {id: a.id})).catch(() => {});
            assert.equal((await database('social_ai_media_jobs').where({id: a.id}).first()).cost_actual_micros, 50000);
        });

        it('does not put a finished avatar job back in the queue through progress', async function () {
            const a = (await jobs.add.query(addAvatar(USER, avatarInput()))).toJSON();
            await jobs.claim.query(worker({worker_id: 'w', job_types: ['media_avatar']}));
            await jobs.fail.query(worker({error_code: 'x'}, {id: a.id}));
            await rejects(jobs.progress.query(staff(USER, {status: 'queued'}, {id: a.id})), {errorType: 'ValidationError'});
            assert.equal((await database('social_ai_media_jobs').where({id: a.id}).first()).status, 'failed');
        });

        it('keeps the hold when a runner claimed the job between the read and the cancel', async function () {
            const a = (await jobs.add.query(addAvatar(USER, avatarInput()))).toJSON();
            const original = models.SocialAiMediaJob.findOne;
            models.SocialAiMediaJob.findOne = async (args) => {
                const loaded = await original(args);
                // A runner claims right after the endpoint read the row.
                await database('social_ai_media_jobs').where({id: a.id}).update({status: 'running', claim_worker_id: 'w'});
                return loaded;
            };
            try {
                await jobs.cancel.query(staff(USER, {}, {id: a.id}));
            } finally {
                models.SocialAiMediaJob.findOne = original;
            }
            assert.equal((await database('social_ai_media_jobs').where({id: a.id}).first()).cost_reserved_micros, 302000);
        });

        it('estimates with the same language it stores (no target_lang = ja)', async function () {
            const frame = addAvatar(USER, avatarInput());
            delete frame.data.socialaimediajobs[0].target_lang;
            const created = (await jobs.add.query(frame)).toJSON();
            assert.equal(created.target_lang, 'ja');
            assert.equal(created.cost_estimate_micros, 302000);
        });

        it('an avatar job\'s hold counts against a video job of the same month', async function () {
            process.env.VIDEO_JOB_MONTHLY_MAX_COST_USD = '0.35';
            await jobs.add.query(addAvatar(USER, avatarInput()));
            const budget = require('../../../../core/server/api/endpoints/utils/video-job-budget');
            const month = budget.monthOf(new Date(), 'Asia/Tokyo');
            await assert.rejects(database.transaction(trx => budget.assertMonthlyBudget(trx, {month, chargeMicros: 50000, newVideo: true})),
                error => error.code === 'VIDEO_JOB_MONTHLY_BUDGET_EXCEEDED');
        });
    });

    describe('browse', function () {
        it('narrows the list to one job_type and refuses an unknown one', async function () {
            const frame = staff(USER, {}, {job_type: 'media_avatar'});
            const page = await jobs.browse.query(frame);
            assert.equal(page.options.filter, 'job_type:media_avatar');
            await rejects(jobs.browse.query(staff(USER, {}, {job_type: 'nope'})), {errorType: 'ValidationError'});
        });
    });

    describe('migration', function () {
        it('adds the same cost columns as schema.js, idempotently, and removes them', async function () {
            const migration = require('../../../../core/server/data/migrations/versions/5.116/2026-11-30-00-00-00-add-media-job-cost-columns');
            const old = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
            try {
                const before = {...schema.social_ai_media_jobs};
                ['cost_month', 'cost_estimate_micros', 'cost_reserved_micros', 'cost_actual_micros'].forEach(key => delete before[key]);
                await commands.createTable('users', old, schema.users);
                await commands.createTable('social_groups', old, schema.social_groups);
                await commands.createTable('social_ai_media_jobs', old, before);
                await migration.up({connection: old});
                await migration.up({connection: old});
                const expected = Object.keys(schema.social_ai_media_jobs).filter(key => !key.startsWith('@@')).sort();
                assert.deepEqual(Object.keys(await old('social_ai_media_jobs').columnInfo()).sort(), expected);
                await migration.down({connection: old});
                assert.equal(await old.schema.hasColumn('social_ai_media_jobs', 'cost_month'), false);
            } finally {
                await old.destroy();
            }
        });
    });
});
