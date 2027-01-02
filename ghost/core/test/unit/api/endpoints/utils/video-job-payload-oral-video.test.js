const assert = require('assert/strict');
const {validateVideoJobPayload, estimate, limits} = require('../../../../../core/server/api/endpoints/utils/video-job-payload');

const photo = 'ddddddddddddddddddddddd1';
const video = 'ddddddddddddddddddddddd2';
const presenter = 'ddddddddddddddddddddddd3';
const audio = 'ddddddddddddddddddddddd4';
const consent = 'ddddddddddddddddddddddd5';

const scene = (key, asset = photo, duration_seconds) => ({
    key,
    title: `Scene ${key}`,
    ...(asset === video ? {video_asset_id: asset} : {image_asset_id: asset}),
    ...(duration_seconds === undefined ? {} : {duration_seconds})
});

const oral = (extra = {}) => ({
    template_id: 'oral-video',
    template_version: 1,
    lang: 'ja',
    aspect: '9:16',
    scenes: [scene('s1'), scene('s2')],
    lines: [
        {key: 'l1', scene_key: 's1', text: '冒頭の説明です。', start_seconds: 0, end_seconds: 3},
        {key: 'l2', scene_key: 's2', text: '最後の説明です。', start_seconds: 0, end_seconds: 4}
    ],
    voice: {source: 'tts', provider: 'qwen', tempo: 1},
    ...extra
});

const failsWith = (fn, code) => assert.throws(fn, error => error.code === code);
const originalTemplateIds = process.env.VIDEO_JOB_TEMPLATE_IDS;

describe('oral-video payload', function () {
    beforeEach(function () {
        delete process.env.VIDEO_JOB_TEMPLATE_IDS;
    });

    afterEach(function () {
        if (originalTemplateIds === undefined) {
            delete process.env.VIDEO_JOB_TEMPLATE_IDS;
        } else {
            process.env.VIDEO_JOB_TEMPLATE_IDS = originalTemplateIds;
        }
    });

    it('is enabled by default and accepts timed image scenes with no avatar charge by default', function () {
        assert.ok(limits().templateIds.includes('oral-video'));
        const result = validateVideoJobPayload(oral());
        assert.equal(result.payload.avatar.mode, 'none');
        assert.equal(result.estimate.avatar_mode, 'none');
        assert.equal(result.estimate.avatar_paid_generation, false);
        assert.equal(result.estimate.avatar_face_seconds, 0);
        assert.equal(result.estimate.avatar_usd, 0);
        assert.ok(result.estimate.cost_usd > 0);
        assert.equal(result.assetIds.includes(photo), true);
        assert.equal(estimate(result.payload).max_seconds, result.estimate.max_seconds);
    });

    it('estimates avatar only when paid generation is explicitly requested', function () {
        const payload = extra => oral({
            scenes: [scene('s1'), scene('s2'), scene('s3', photo, 6)],
            ...extra
        });
        const free = validateVideoJobPayload(payload({avatar: {mode: 'all', photo_asset_id: presenter}})).estimate;
        const paidAll = validateVideoJobPayload(payload({avatar: {mode: 'all', photo_asset_id: presenter, paid_generation: true, consent_id: consent}})).estimate;
        const paidFirstLast = validateVideoJobPayload(payload({avatar: {mode: 'first_last', photo_asset_id: presenter, paid_generation: true, consent_id: consent}})).estimate;
        assert.equal(free.avatar_face_seconds, 0);
        assert.equal(free.avatar_usd, 0);
        assert.ok(paidAll.avatar_face_seconds > paidFirstLast.avatar_face_seconds);
        assert.ok(paidFirstLast.avatar_face_seconds > 0);
        assert.ok(paidAll.cost_usd > free.cost_usd);
        assert.ok(paidFirstLast.cost_usd > free.cost_usd);
        // 有料の顔生成には写真の人物の同意（consent_id）が要る
        failsWith(() => validateVideoJobPayload(payload({avatar: {mode: 'all', photo_asset_id: presenter, paid_generation: true}})), 'VIDEO_JOB_CONSENT_REQUIRED');
        const paid = validateVideoJobPayload(payload({avatar: {mode: 'all', photo_asset_id: presenter, paid_generation: true, consent_id: consent}}));
        assert.equal(paid.consentId, consent);
        assert.equal(paid.photoAssetId, presenter);
    });

    it('accepts user recorded audio and video scenes and returns both media assets', function () {
        const payload = oral({
            scenes: [scene('s1', video, 10), scene('s2')],
            voice: {source: 'recording', audio_asset_id: audio}
        });
        const result = validateVideoJobPayload(payload);
        assert.deepEqual(result.videoAssetIds, [video]);
        assert.ok(result.assetIds.includes(audio));
        assert.equal(result.estimate.voice_usd, 0);
    });

    it('rejects malformed, reversed, overlapping, out-of-scene and over-limit subtitle timing', function () {
        failsWith(() => validateVideoJobPayload(oral({lines: [{key: 'l1', scene_key: 's1', text: 'x', start_seconds: 3, end_seconds: 3}]})), 'VIDEO_JOB_INVALID_PAYLOAD');
        failsWith(() => validateVideoJobPayload(oral({lines: [
            {key: 'l1', scene_key: 's1', text: 'first', start_seconds: 2, end_seconds: 4},
            {key: 'l2', scene_key: 's1', text: 'second', start_seconds: 1, end_seconds: 3}
        ]})), 'VIDEO_JOB_INVALID_PAYLOAD');
        failsWith(() => validateVideoJobPayload(oral({scenes: [scene('s1', video, 2), scene('s2')]})), 'VIDEO_JOB_INVALID_PAYLOAD');
        failsWith(() => validateVideoJobPayload(oral({lines: [{key: 'l1', scene_key: 's1', text: 'long', start_seconds: 0, end_seconds: 181}]})), 'VIDEO_JOB_TOO_LONG');
    });

    it('rejects invalid scene assets, voice and avatar fields', function () {
        failsWith(() => validateVideoJobPayload(oral({scenes: [{key: 's1', title: 'x', image_asset_id: photo, video_asset_id: video}]})), 'VIDEO_JOB_INVALID_PAYLOAD');
        failsWith(() => validateVideoJobPayload(oral({voice: {source: 'recording'}})), 'VIDEO_JOB_INVALID_PAYLOAD');
        failsWith(() => validateVideoJobPayload(oral({avatar: {mode: 'sometimes', photo_asset_id: presenter}})), 'VIDEO_JOB_INVALID_PAYLOAD');
        failsWith(() => validateVideoJobPayload(oral({avatar: {mode: 'none', photo_asset_id: presenter}})), 'VIDEO_JOB_INVALID_PAYLOAD');
        failsWith(() => validateVideoJobPayload(oral({avatar: {mode: 'all', photo_asset_id: presenter, lipsync: true}})), 'VIDEO_JOB_LIPSYNC_REMOVED');
    });
});
