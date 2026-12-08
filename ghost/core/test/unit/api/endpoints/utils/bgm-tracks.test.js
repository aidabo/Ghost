const assert = require('assert/strict');
const bgm = require('../../../../../core/server/api/endpoints/utils/bgm-tracks');

// 図解動画の BGM の決まり（front docs/planning/explainer-bgm-assets-plan.md）
describe('bgm-tracks', function () {
    const full = {title: '夏の霧', author: '甘茶の音楽工房', source_url: 'https://example.com', license: 'ok', checked_at: '2026-12-06', credit_required: false};

    it('is complete only with every required field (source_url, seconds and lufs are optional)', function () {
        assert.equal(bgm.isComplete(full), true);
        assert.equal(bgm.isComplete({...full, credit_required: 1}), true);
        assert.equal(bgm.isComplete({...full, source_url: null}), true);
        assert.equal(bgm.isComplete({...full, source_url: ''}), true);
        assert.ok(!bgm.REQUIRED.includes('source_url'));
        for (const field of ['title', 'author', 'license', 'checked_at']) {
            assert.equal(bgm.isComplete({...full, [field]: ''}), false, field);
            assert.equal(bgm.isComplete({...full, [field]: null}), false, field);
        }
        assert.equal(bgm.isComplete({...full, credit_required: null}), false);
        assert.equal(bgm.isComplete(null), false);
    });

    it('reads the size limit from BGM_UPLOAD_MAX_MB (default 20 MB)', function () {
        assert.equal(bgm.maxBytes({}), 20 * 1024 * 1024);
        assert.equal(bgm.maxBytes({BGM_UPLOAD_MAX_MB: '5'}), 5 * 1024 * 1024);
        assert.equal(bgm.maxBytes({BGM_UPLOAD_MAX_MB: 'x'}), 20 * 1024 * 1024);
        assert.equal(bgm.maxBytes({BGM_UPLOAD_MAX_MB: '0'}), 20 * 1024 * 1024);
    });

    it('takes mp3 and m4a only', function () {
        assert.ok(bgm.CONTENT_TYPES.has('audio/mpeg'));
        assert.ok(bgm.CONTENT_TYPES.has('audio/mp4'));
        assert.ok(!bgm.CONTENT_TYPES.has('audio/wav'));
        assert.ok(bgm.EXTENSIONS.test('a.MP3'));
        assert.ok(bgm.EXTENSIONS.test('a.m4a'));
        assert.ok(!bgm.EXTENSIONS.test('a.wav'));
    });

    it('does not read a row for an id that is not a gallery id', async function () {
        assert.equal(await bgm.loadUsableBgm(() => {
            throw new Error('must not query');
        }, 'natsunokiri'), null);
    });
});
