const assert = require('assert/strict');
const sinon = require('sinon');
const logging = require('@tryghost/logging');
const videoLimits = require('../../../../../core/server/api/endpoints/utils/video-limits');

const ENV = ['VIDEO_JOB_MAX_COST_USD', 'VIDEO_JOB_I2V_SECOND_COST_USD', 'MEDIA_AVATAR_FACE_SECOND_COST_USD',
    'VIDEO_JOB_VOICE_LINE_COST_USD', ...videoLimits.LEGACY_LENGTH_ENVS];

// front docs/planning/video-limits-simplify-plan.md §5, §9, §10, §11.
describe('video limits (one job\'s USD and the price table)', function () {
    const saved = {};
    beforeEach(function () {
        ENV.forEach((name) => {
            saved[name] = process.env[name];
            delete process.env[name];
        });
        videoLimits.resetLegacyWarning();
    });
    afterEach(function () {
        sinon.restore();
        ENV.forEach((name) => {
            if (saved[name] === undefined) {
                delete process.env[name];
            } else {
                process.env[name] = saved[name];
            }
        });
    });

    it('defaults: 7 USD a job, the face at 0.05, and each kind\'s length from the USD', function () {
        const limits = videoLimits.videoLimits();
        assert.equal(limits.max_cost_usd, 7);
        assert.deepEqual(limits.prices, {
            i2v_second_usd: 0.1, face_second_usd: 0.05, voice_line_usd: 0.002, resolution_rate: {'720P': 1, '1080P': 1.5}
        });
        // 7 / 0.0502 = 139, 7 / 0.1002 = 69, 7 / 0.1502 = 46; voice only = the technical 180.
        assert.deepEqual(limits.max_seconds, {media_avatar: 139, i2v: {'720P': 69, '1080P': 46}, voice_only: 180});
        // 69 s needs ceil(69 / 15) + 1 = 6 photos.
        assert.equal(limits.max_photos, 6);
        assert.equal(limits.max_clip_lines, 60);
        assert.deepEqual(limits.tech, {max_video_seconds: 180, max_photos: 20, max_lines: 60, i2v_clip_seconds: 15, face_chunk_seconds: 15});
    });

    it('a larger USD reaches longer videos, never past the technical caps', function () {
        process.env.VIDEO_JOB_MAX_COST_USD = '14';
        assert.deepEqual(videoLimits.videoLimits().max_seconds, {media_avatar: 180, i2v: {'720P': 139, '1080P': 93}, voice_only: 180});
        assert.equal(videoLimits.videoLimits().max_photos, 11);
        // 180 s (the technical cap) needs 13 photos.
        process.env.VIDEO_JOB_MAX_COST_USD = '1000';
        assert.equal(videoLimits.videoLimits().max_photos, 13);
        assert.equal(videoLimits.videoLimits().max_seconds.i2v['720P'], 180);
    });

    it('voice only is the technical cap unless one job\'s USD is tiny (0.0002 USD a second of voice)', function () {
        process.env.VIDEO_JOB_MAX_COST_USD = '0.01';
        assert.equal(videoLimits.videoLimits().max_seconds.voice_only, 50);
    });

    it('a price env overrides the code price (Ghost only) and moves the lengths', function () {
        process.env.MEDIA_AVATAR_FACE_SECOND_COST_USD = '0.02';
        process.env.VIDEO_JOB_I2V_SECOND_COST_USD = '0.2';
        const limits = videoLimits.videoLimits();
        assert.equal(limits.prices.face_second_usd, 0.02);
        assert.equal(limits.max_seconds.media_avatar, 180);
        assert.equal(limits.max_seconds.i2v['720P'], 34);
        // Empty means the default.
        process.env.MEDIA_AVATAR_FACE_SECOND_COST_USD = ' ';
        assert.equal(videoLimits.prices().face_second_usd, 0.05);
    });

    it('an old length env still set wins only when it is smaller', function () {
        sinon.stub(logging, 'warn');
        process.env.VIDEO_JOB_MAX_SECONDS = '60';
        process.env.VIDEO_JOB_MAX_CLIP_LINES = '20';
        process.env.VIDEO_JOB_PHOTO_STORY_MAX_PHOTOS = '8';
        let limits = videoLimits.videoLimits();
        assert.deepEqual(limits.max_seconds, {media_avatar: 60, i2v: {'720P': 60, '1080P': 46}, voice_only: 60});
        assert.equal(limits.max_clip_lines, 20);
        // 60 s reaches ceil(60 / 15) + 1 = 5 photos, smaller than the old 8.
        assert.equal(limits.max_photos, 5);
        // Larger than the new values: no effect.
        process.env.VIDEO_JOB_MAX_SECONDS = '600';
        process.env.VIDEO_JOB_MAX_CLIP_LINES = '100';
        process.env.VIDEO_JOB_PHOTO_STORY_MAX_PHOTOS = '30';
        limits = videoLimits.videoLimits();
        assert.deepEqual(limits.max_seconds, {media_avatar: 139, i2v: {'720P': 69, '1080P': 46}, voice_only: 180});
        assert.equal(limits.max_clip_lines, 60);
        assert.equal(limits.max_photos, 6);
    });

    it('says once that the old length envs are not needed, with names only (never the values)', function () {
        const warn = sinon.stub(logging, 'warn');
        process.env.VIDEO_JOB_MAX_SECONDS = '123';
        process.env.VIDEO_JOB_PHOTO_STORY_MAX_PHOTOS = '7';
        videoLimits.videoLimits();
        videoLimits.videoLimits();
        assert.equal(warn.callCount, 1);
        const message = warn.firstCall.args[0];
        assert.match(message, /VIDEO_JOB_MAX_SECONDS, VIDEO_JOB_PHOTO_STORY_MAX_PHOTOS/);
        assert.doesNotMatch(message, /123|\b7\b/);
    });

    it('says nothing when no old length env is set', function () {
        const warn = sinon.stub(logging, 'warn');
        videoLimits.videoLimits();
        assert.equal(warn.callCount, 0);
    });
});
