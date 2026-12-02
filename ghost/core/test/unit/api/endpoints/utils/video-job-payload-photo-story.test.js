const assert = require('assert/strict');
const {validateVideoJobPayload, estimate, limits} = require('../../../../../core/server/api/endpoints/utils/video-job-payload');

// front docs/planning/video-photo-story-plan.md PR 1: Ghost accepts the
// `photo-story` template (photos in any number, one narration, one prompt, a
// voice), counts its seconds (§4) and cost (§9), and refuses what the worker
// decides itself (motion, fit, avatar, captions, max_seconds). The shape
// follows the first photo unless the creator picks 16:9 or 9:16 (2026-12-02).

const PHOTOS = Array.from({length: 24}, (unused, index) => (index < 10 ? '0123456789abcdef'.slice(index, index + 1).repeat(24) : (index + 1).toString(16).padStart(24, 'e')));
const ENV = ['VIDEO_JOB_I2V_ENABLED', 'VIDEO_JOB_T2V_ENABLED', 'VIDEO_JOB_I2V_SECOND_COST_USD',
    'VIDEO_JOB_MAX_COST_USD', 'VIDEO_JOB_VOICE_LINE_COST_USD', 'VIDEO_JOB_TEMPLATE_IDS',
    'VIDEO_JOB_PHOTO_STORY_MAX_PHOTOS', 'VIDEO_JOB_MAX_SECONDS'];

const scenes = n => PHOTOS.slice(0, n).map((id, index) => ({key: `p${index + 1}`, image_asset_id: id}));

const story = (extra = {}) => ({
    template_id: 'photo-story',
    template_version: 1,
    lang: 'ja',
    scenes: scenes(3),
    lines: [{key: 'l1', text: 'あ'.repeat(15)}, {key: 'l2', text: 'い'.repeat(15)}],
    voice: {provider: 'qwen', voice: 'Ono Anna', tempo: 0.85},
    i2v: {model: 'wan2.7-i2v', prompt: 'a slow camera move', resolution: '720P', people_consent: true},
    ...extra
});

const failsWith = (fn, expected) => assert.throws(fn, (err) => {
    assert.equal(err.code, expected, err.message);
    return true;
});

describe('video job payload: photo-story (video-photo-story-plan PR 1)', function () {
    const saved = {};
    beforeEach(function () {
        ENV.forEach((name) => {
            saved[name] = process.env[name];
            delete process.env[name];
        });
        process.env.VIDEO_JOB_I2V_ENABLED = 'true';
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

    it('is in the default template list', function () {
        assert.ok(limits().templateIds.includes('photo-story'));
        assert.ok(limits().templateIds.includes('memories'));
    });

    it('is refused when an explicit VIDEO_JOB_TEMPLATE_IDS leaves it out', function () {
        process.env.VIDEO_JOB_TEMPLATE_IDS = 'intro,memories,clip-presenter';
        failsWith(() => validateVideoJobPayload(story()), 'VIDEO_JOB_UNKNOWN_TEMPLATE');
    });

    it('accepts photos + narration + prompt + voice and writes the defaults the estimate assumed', function () {
        const {payload, assetIds} = validateVideoJobPayload(story({i2v: {prompt: 'x', people_consent: true}}));
        assert.equal(payload.i2v.resolution, '720P');
        assert.equal(payload.i2v.duck_model_audio, true);
        assert.deepEqual(assetIds, PHOTOS.slice(0, 3));
    });

    it('estimates K = N-1 links of d = clamp(ceil((S + 0.6) / K), 2, 15) seconds (§4)', function () {
        // 30 kana at 7 chars/s x 0.85 tempo = 5.04 s; (5.04 + 0.6) / 2 = 2.82 -> 3 s per link.
        const est = estimate(story());
        assert.equal(est.i2v_clips, 2);
        assert.equal(est.i2v_seconds, 6);
        assert.equal(est.t2v_seconds, 0);
        assert.equal(est.video_seconds, 6);
        assert.equal(est.voice_lines, 2);
        // 6 s x 0.10 + 2 lines x 0.002 (§9).
        assert.equal(est.cost_usd, 0.604);
    });

    it('uses 4 s per link without narration (2026-12-01 decision: 8 photos fit in 3 USD)', function () {
        const est = estimate(story({lines: []}));
        assert.equal(est.i2v_clips, 2);
        assert.equal(est.i2v_seconds, 8);
        assert.equal(est.video_seconds, 8);
        assert.equal(est.cost_usd, 0.8);
    });

    it('makes one clip for one photo (first_frame only) and never less than 2 s', function () {
        const est = estimate(story({scenes: scenes(1), lines: [{key: 'l1', text: 'あ'}]}));
        assert.equal(est.i2v_clips, 1);
        assert.equal(est.i2v_seconds, 2);
    });

    it('counts 1080P at 1.5x', function () {
        const est = estimate(story({lines: [], i2v: {resolution: '1080P', people_consent: true}}));
        assert.equal(est.cost_usd, 1.2);
    });

    it('refuses narration longer than K x 15 s before anything is made (narration_too_long)', function () {
        // Two photos = one link of at most 15 s; 100 kana = 16.8 s of speech.
        failsWith(() => validateVideoJobPayload(story({
            scenes: scenes(2),
            lines: [{key: 'l1', text: 'あ'.repeat(100)}]
        })), 'narration_too_long');
    });

    it('refuses a job over the cost cap (VIDEO_JOB_BUDGET_EXCEEDED): 4 photos and 30 s of narration', function () {
        // §9 example: K = 3, d = 11 -> 33 s x 0.10 = 3.30 USD > 3 USD.
        process.env.VIDEO_JOB_MAX_COST_USD = '3';
        const text = 'あ'.repeat(178);
        failsWith(() => validateVideoJobPayload(story({
            scenes: scenes(4),
            lines: [{key: 'l1', text: text.slice(0, 89)}, {key: 'l2', text: text.slice(89)}]
        })), 'VIDEO_JOB_BUDGET_EXCEEDED');
    });

    it('refuses a video over VIDEO_JOB_MAX_SECONDS (VIDEO_JOB_TOO_LONG)', function () {
        // An old VIDEO_JOB_MAX_SECONDS still set wins when it is smaller than
        // the length one job's USD reaches. 2 photos without narration = 4 s.
        process.env.VIDEO_JOB_MAX_SECONDS = '3';
        failsWith(() => validateVideoJobPayload(story({scenes: scenes(2), lines: []})), 'VIDEO_JOB_TOO_LONG');
        // Exactly the limit passes.
        process.env.VIDEO_JOB_MAX_SECONDS = '4';
        assert.equal(validateVideoJobPayload(story({scenes: scenes(2), lines: []})).estimate.video_seconds, 4);
    });

    it('takes the photos one job\'s USD reaches: 6 at 7 USD and 720P (front video-limits-simplify-plan §5)', function () {
        // 6 photos with a short narration: 5 links x 2 s = 1.00 USD (§9).
        const {estimate: est} = validateVideoJobPayload(story({scenes: scenes(6), lines: [{key: 'l1', text: 'あ'}]}));
        assert.equal(est.i2v_seconds, 10);
        // Without narration each link is 4 s: 6 photos = 5 x 4 s = 2.00 USD; 1080P is 1.5x.
        const silent = validateVideoJobPayload(story({scenes: scenes(6), lines: []})).estimate;
        assert.equal(silent.i2v_seconds, 20);
        assert.equal(silent.cost_usd, 2);
        assert.equal(silent.max_seconds, 69);
        const hd = validateVideoJobPayload(story({scenes: scenes(6), lines: [], i2v: {resolution: '1080P', people_consent: true}})).estimate;
        assert.equal(hd.cost_usd, 3);
        assert.equal(hd.max_seconds, 46);
        // 69 s at 720P needs ceil(69 / 15) + 1 = 6 photos; a 7th is refused.
        failsWith(() => validateVideoJobPayload(story({scenes: scenes(7), lines: []})), 'VIDEO_JOB_TOO_LARGE');
        // 14 USD (a 2-minute story) reaches 139 s: 11 photos.
        process.env.VIDEO_JOB_MAX_COST_USD = '14';
        assert.ok(validateVideoJobPayload(story({scenes: scenes(11), lines: []})));
        failsWith(() => validateVideoJobPayload(story({scenes: scenes(12), lines: []})), 'VIDEO_JOB_TOO_LARGE');
        // Over the USD is told as the USD, not as too many photos.
        process.env.VIDEO_JOB_MAX_COST_USD = '0.5';
        failsWith(() => validateVideoJobPayload(story({scenes: scenes(6), lines: []})), 'VIDEO_JOB_BUDGET_EXCEEDED');
        delete process.env.VIDEO_JOB_MAX_COST_USD;
        // The shape takes at most the technical 20.
        failsWith(() => validateVideoJobPayload(story({scenes: scenes(21), lines: []})), 'VIDEO_JOB_TOO_LARGE');
        // An old VIDEO_JOB_PHOTO_STORY_MAX_PHOTOS still set wins when it is smaller.
        process.env.VIDEO_JOB_PHOTO_STORY_MAX_PHOTOS = '2';
        failsWith(() => validateVideoJobPayload(story({scenes: scenes(3), lines: []})), 'VIDEO_JOB_TOO_LARGE');
    });

    it('needs a photo in every scene and nothing else in a scene', function () {
        failsWith(() => validateVideoJobPayload(story({scenes: [{key: 'p1'}]})), 'VIDEO_JOB_INVALID_PAYLOAD');
        ['title', 'body', 'kicker', 'pan', 'kind', 'i2v_prompt'].forEach((field) => {
            const list = scenes(2);
            list[0][field] = field === 'pan' ? 0.5 : (field === 'kind' ? 't2v' : 'x');
            failsWith(() => validateVideoJobPayload(story({scenes: list})), 'VIDEO_JOB_INVALID_PAYLOAD');
        });
    });

    it('takes the shape the creator picks (16:9 or 9:16) and leaves it out for auto (follow the first photo)', function () {
        ['16:9', '9:16'].forEach((aspect) => {
            assert.equal(validateVideoJobPayload(story({aspect})).payload.aspect, aspect);
        });
        assert.equal('aspect' in validateVideoJobPayload(story()).payload, false);
        ['1:1', 'auto', '', null, 916].forEach((aspect) => {
            assert.throws(() => validateVideoJobPayload(story({aspect})), (err) => {
                assert.equal(err.code, 'VIDEO_JOB_INVALID_PAYLOAD');
                assert.match(err.message, /16:9, 9:16 for photo-story \(or left out/);
                return true;
            });
        });
    });

    it('costs the same with or without a shape (16:9 or 9:16 does not change the seconds or USD)', function () {
        const auto = validateVideoJobPayload(story()).estimate;
        ['16:9', '9:16'].forEach((aspect) => {
            const picked = validateVideoJobPayload(story({aspect})).estimate;
            assert.equal(picked.video_seconds, auto.video_seconds);
            assert.equal(picked.cost_usd, auto.cost_usd);
        });
    });

    it('refuses what the worker decides itself (motion, fit, avatar, captions, kind, clip)', function () {
        const extras = {
            motion: 'pan',
            fit: 'cover',
            avatar: {photo_asset_id: PHOTOS[0]},
            captions: 'narration',
            kind: 'image_to_video',
            clip: {}
        };
        Object.entries(extras).forEach(([field, value]) => {
            failsWith(() => validateVideoJobPayload(story({[field]: value})), 'VIDEO_JOB_INVALID_PAYLOAD');
        });
    });

    it('refuses i2v.max_seconds (the worker sets the seconds from the measured voice)', function () {
        failsWith(() => validateVideoJobPayload(story({i2v: {max_seconds: 5, people_consent: true}})), 'VIDEO_JOB_INVALID_PAYLOAD');
    });

    it('takes lines without scene_key (one narration, not tied to a photo)', function () {
        failsWith(() => validateVideoJobPayload(story({lines: [{key: 'l1', scene_key: 'p1', text: 'あ'}]})), 'VIDEO_JOB_INVALID_PAYLOAD');
        failsWith(() => validateVideoJobPayload(story({lines: [{key: 'l1', text: ''}]})), 'VIDEO_JOB_LINE_TOO_LONG');
        failsWith(() => validateVideoJobPayload(story({lines: [{key: 'l1', text: 'あ'.repeat(301)}]})), 'VIDEO_JOB_LINE_TOO_LONG');
    });

    it('accepts an empty prompt (the screen fills a sample) but not one over 5000 characters', function () {
        assert.doesNotThrow(() => validateVideoJobPayload(story({i2v: {people_consent: true}})));
        failsWith(() => validateVideoJobPayload(story({i2v: {prompt: 'x'.repeat(5001), people_consent: true}})), 'VIDEO_JOB_INVALID_PAYLOAD');
    });

    it('needs people_consent', function () {
        failsWith(() => validateVideoJobPayload(story({i2v: {prompt: 'x'}})), 'VIDEO_JOB_PEOPLE_CONSENT_REQUIRED');
        failsWith(() => validateVideoJobPayload(story({i2v: undefined})), 'VIDEO_JOB_PEOPLE_CONSENT_REQUIRED');
    });

    it('is off while image-to-video is off', function () {
        delete process.env.VIDEO_JOB_I2V_ENABLED;
        failsWith(() => validateVideoJobPayload(story()), 'VIDEO_JOB_I2V_DISABLED');
    });

    it('keeps the voice checks of the other templates', function () {
        failsWith(() => validateVideoJobPayload(story({voice: {provider: 'other'}})), 'VIDEO_JOB_INVALID_PAYLOAD');
        failsWith(() => validateVideoJobPayload(story({voice: {tempo: 3}})), 'VIDEO_JOB_INVALID_PAYLOAD');
    });

    it('does not change memories jobs (lines still need a scene_key there)', function () {
        failsWith(() => validateVideoJobPayload({
            template_id: 'memories',
            scenes: [{key: 's1', image_asset_id: PHOTOS[0]}],
            lines: [{key: 'l1', text: 'x'}]
        }), 'VIDEO_JOB_INVALID_PAYLOAD');
    });
});
