const assert = require('assert/strict');
const {validateVideoJobPayload, estimate} = require('../../../../../core/server/api/endpoints/utils/video-job-payload');

// front docs/planning/video-i2v-plan.md PR 1: Ghost accepts image-to-video and
// text-to-video jobs and counts their seconds in the estimate and the budget.

const PHOTO = 'a'.repeat(24);
const PHOTO2 = 'b'.repeat(24);
const ENV = ['VIDEO_JOB_I2V_ENABLED', 'VIDEO_JOB_T2V_ENABLED', 'VIDEO_JOB_I2V_SECOND_COST_USD',
    'VIDEO_JOB_MAX_COST_USD', 'VIDEO_JOB_VOICE_LINE_COST_USD'];

const i2vPayload = (extra = {}) => ({
    template_id: 'memories',
    kind: 'image_to_video',
    i2v: {model: 'wan2.7-i2v', prompt: 'camera slowly pushes in', max_seconds: 10, resolution: '720P', people_consent: true},
    scenes: [
        {key: 's1', image_asset_id: PHOTO, title: 'a', i2v_prompt: 'leaves move'},
        {key: 's2', image_asset_id: PHOTO2}
    ],
    ...extra
});

const failsWith = (fn, expected) => assert.throws(fn, err => err.code === expected);

describe('video job payload: i2v / t2v (video-i2v-plan PR 1)', function () {
    const saved = {};
    beforeEach(function () {
        ENV.forEach((name) => {
            saved[name] = process.env[name];
            delete process.env[name];
        });
        process.env.VIDEO_JOB_I2V_ENABLED = 'true';
        process.env.VIDEO_JOB_T2V_ENABLED = 'true';
    });
    afterEach(function () {
        ENV.forEach((name) => {
            if (saved[name] === undefined) {
                delete process.env[name];
            } else {
                process.env[name] = saved[name];
            }
        });
    });

    it('leaves an old job (no kind) as it was: no i2v seconds', function () {
        const est = estimate({template_id: 'memories', scenes: [{key: 's1', image_asset_id: PHOTO}]});
        assert.equal(est.i2v_seconds, 0);
        assert.equal(est.t2v_seconds, 0);
    });

    it('accepts an image_to_video job, writes duck_model_audio, and estimates seconds x 0.10 USD', function () {
        const {payload, estimate: est} = validateVideoJobPayload(i2vPayload());
        assert.equal(payload.i2v.duck_model_audio, true);
        // No narration: each clip is exactly the chosen seconds (10), and the scene lasts as long (2026-11-29 decision).
        assert.equal(est.i2v_clips, 2);
        assert.equal(est.i2v_seconds, 20);
        assert.equal(est.t2v_seconds, 0);
        assert.equal(est.cost_usd, 2);
        assert.equal(est.video_seconds, 20);
    });

    it('caps a clip at input.i2v.max_seconds (not a worker env) and never below 2 s', function () {
        const long = 'あ'.repeat(200);
        const p = i2vPayload({
            lines: [{key: 'l1', scene_key: 's1', text: long}],
            i2v: {model: 'wan2.7-i2v', max_seconds: 4, resolution: '720P'}
        });
        // s1 follows its narration up to the cap; s2 has none, so it is the chosen seconds.
        const est = estimate(p);
        assert.equal(est.i2v_seconds, 4 + 4);
        const p15 = i2vPayload({lines: [{key: 'l1', scene_key: 's1', text: long}], i2v: {max_seconds: 15}});
        assert.equal(estimate(p15).i2v_seconds, 15 + 15);
    });

    it('defaults max_seconds to 5 and resolution 1080P costs 1.5x', function () {
        const long = 'あ'.repeat(200);
        const est = estimate(i2vPayload({lines: [{key: 'l1', scene_key: 's1', text: long}], i2v: {resolution: '1080P'}}));
        assert.equal(est.i2v_seconds, 5 + 5);
        assert.equal(est.cost_usd, 1.502);
    });

    it('reads the per-second rate from VIDEO_JOB_I2V_SECOND_COST_USD', function () {
        process.env.VIDEO_JOB_I2V_SECOND_COST_USD = '0.2';
        assert.equal(estimate(i2vPayload()).cost_usd, 4);
    });

    it('refuses an i2v job whose estimate is over VIDEO_JOB_MAX_COST_USD', function () {
        process.env.VIDEO_JOB_MAX_COST_USD = '0.5';
        failsWith(() => validateVideoJobPayload(i2vPayload()), 'VIDEO_JOB_BUDGET_EXCEEDED');
    });

    it('accepts a text_to_video job of t2v scenes (prompt only) and counts t2v seconds', function () {
        const {estimate: est} = validateVideoJobPayload({
            template_id: 'memories',
            kind: 'text_to_video',
            i2v: {model: 'wan2.7-t2v', prompt: '一台起重机在工地上缓缓吊起钢梁'},
            scenes: [{key: 's1', kind: 't2v'}]
        });
        // no narration: the chosen seconds (default 5); no people consent is needed (no photo is sent)
        assert.equal(est.t2v_clips, 1);
        assert.equal(est.t2v_seconds, 5);
        assert.equal(est.i2v_seconds, 0);
        assert.equal(est.cost_usd, 0.5);
    });

    it('mixes: a t2v scene inside an image_to_video job', function () {
        const est = validateVideoJobPayload(i2vPayload({
            scenes: [{key: 's1', image_asset_id: PHOTO}, {key: 's2', kind: 't2v', i2v_prompt: 'sunset over the sea'}]
        })).estimate;
        assert.equal(est.i2v_seconds, 10);
        assert.equal(est.t2v_seconds, 10);
    });

    it('refuses when i2v / t2v are not enabled', function () {
        delete process.env.VIDEO_JOB_I2V_ENABLED;
        failsWith(() => validateVideoJobPayload(i2vPayload()), 'VIDEO_JOB_I2V_DISABLED');
        delete process.env.VIDEO_JOB_T2V_ENABLED;
        process.env.VIDEO_JOB_I2V_ENABLED = 'true';
        failsWith(() => validateVideoJobPayload({template_id: 'memories', kind: 'text_to_video', i2v: {prompt: 'x'}, scenes: [{key: 's1', kind: 't2v'}]}), 'VIDEO_JOB_T2V_DISABLED');
    });

    it('review: text_to_video refuses a scene that is not t2v', function () {
        assert.throws(() => validateVideoJobPayload({template_id: 'memories', kind: 'text_to_video', i2v: {prompt: 'x'},
            scenes: [{key: 's1', kind: 't2v'}, {key: 's2', title: 'x'}]}), err => err.errorType === 'ValidationError');
    });

    it('review: writes the defaults it estimated with (resolution 720P, max_seconds 5) into payload.i2v', function () {
        const {payload} = validateVideoJobPayload(i2vPayload({i2v: {prompt: 'x', people_consent: true}}));
        assert.equal(payload.i2v.resolution, '720P');
        assert.equal(payload.i2v.max_seconds, 5);
    });

    it('a scene without narration is the chosen seconds, whatever its title (2026-11-29 decision)', function () {
        const est = estimate(i2vPayload({scenes: [{key: 's1', image_asset_id: PHOTO, title: 'x'.repeat(200)}]}));
        assert.equal(est.i2v_seconds, 10);
        assert.equal(estimate(i2vPayload({i2v: {max_seconds: 15}, scenes: [{key: 's1', image_asset_id: PHOTO}]})).video_seconds, 15);
        // the scene lasts at least the chosen seconds: a long title (200 x 0.12 + 1.5 = 25.5 s) or the 3 s minimum is longer
        assert.equal(estimate(i2vPayload({scenes: [{key: 's1', image_asset_id: PHOTO, title: 'x'.repeat(200)}]})).video_seconds, 26);
        const two = estimate(i2vPayload({i2v: {max_seconds: 2}, scenes: [{key: 's1', image_asset_id: PHOTO}]}));
        assert.equal(two.i2v_seconds, 2);
        assert.equal(two.video_seconds, 3);
    });

    it('a photo video needs i2v.people_consent true (recorded on the job); text_to_video does not', function () {
        failsWith(() => validateVideoJobPayload(i2vPayload({i2v: {prompt: 'x'}})), 'VIDEO_JOB_PEOPLE_CONSENT_REQUIRED');
        failsWith(() => validateVideoJobPayload(i2vPayload({i2v: {prompt: 'x', people_consent: false}})), 'VIDEO_JOB_PEOPLE_CONSENT_REQUIRED');
        assert.throws(() => validateVideoJobPayload(i2vPayload({i2v: {people_consent: 'yes'}})), err => err.errorType === 'ValidationError');
        assert.equal(validateVideoJobPayload(i2vPayload()).payload.i2v.people_consent, true);
        assert.ok(validateVideoJobPayload({template_id: 'memories', kind: 'text_to_video', i2v: {prompt: 'x'}, scenes: [{key: 's1', kind: 't2v'}]}));
    });

    it('review: a scene just over a whole second still rounds up (5.0000000005 s is a 6 s clip)', function () {
        // 28 characters of speech lasting 4.4000000005 s, + 0.6 s gap = 5.0000000005 s
        const tempo = 28 / 4.4000000005 / 7;
        const est = estimate(i2vPayload({
            lang: 'ja',
            voice: {tempo},
            i2v: {max_seconds: 15},
            lines: [{key: 'l1', scene_key: 's1', text: 'あ'.repeat(28)}],
            scenes: [{key: 's1', image_asset_id: PHOTO}]
        }));
        assert.equal(est.i2v_seconds, 6);
    });

    it('refuses bad shapes', function () {
        const bad = [
            i2vPayload({kind: 'video_to_video'}),
            i2vPayload({i2v: {model: 'wan 2.7/../x'}}),
            i2vPayload({i2v: {prompt: 'x'.repeat(5001)}}),
            i2vPayload({i2v: {max_seconds: 1}}),
            i2vPayload({i2v: {max_seconds: 16}}),
            i2vPayload({i2v: {max_seconds: 5.5}}),
            i2vPayload({i2v: {resolution: '4K'}}),
            i2vPayload({i2v: {duck_model_audio: 'yes'}}),
            i2vPayload({i2v: {api_key: 'x'}}),
            i2vPayload({i2v: 'x'}),
            i2vPayload({scenes: [{key: 's1', image_asset_id: PHOTO, i2v_prompt: 'x'.repeat(1001)}]}),
            i2vPayload({scenes: [{key: 's1', kind: 'video'}]}),
            // a t2v scene draws no photo, and needs some prompt
            i2vPayload({scenes: [{key: 's1', kind: 't2v', image_asset_id: PHOTO}]}),
            i2vPayload({i2v: {}, scenes: [{key: 's1', kind: 't2v'}]}),
            // image_to_video needs at least one photo; text_to_video takes none
            i2vPayload({scenes: [{key: 's1', title: 'no photo'}]}),
            {template_id: 'memories', kind: 'text_to_video', i2v: {prompt: 'x'}, scenes: [{key: 's1', image_asset_id: PHOTO}]},
            // i2v fields without a kind, and not for clip-presenter
            {template_id: 'memories', i2v: {prompt: 'x'}, scenes: [{key: 's1', image_asset_id: PHOTO}]},
            {template_id: 'memories', scenes: [{key: 's1', image_asset_id: PHOTO, i2v_prompt: 'x'}]},
            i2vPayload({template_id: 'clip-presenter'})
        ];
        bad.forEach((payload, index) => {
            assert.throws(() => validateVideoJobPayload(payload), err => err.errorType === 'ValidationError', `case ${index}`);
        });
        failsWith(() => validateVideoJobPayload(i2vPayload({kind: 'x'})), 'VIDEO_JOB_INVALID_PAYLOAD');
    });
});
