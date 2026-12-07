// ニュースレターの記事のリンクを front の /article/<id>/ にする（docs/mail-front-links.md §4.6）。
// front の URL（FRONT_END_URL など）が未設定なら、今までどおり Ghost の URL。
const assert = require('assert/strict');
const sinon = require('sinon');

const EmailServiceWrapper = require('../../../../../core/server/services/email-service/EmailServiceWrapper');
const urlSerializer = require('../../../../../core/server/api/endpoints/utils/serializers/output/utils/url');

const POST_ID = '64f0a1b2c3d4e5f60718293a';
const GHOST_POST_URL = 'http://ghost.test/my-post/';
const ENV_NAMES = ['FRONT_END_URL', 'GHOST_FRONT_END_URL', 'MEMBERS_FRONTEND_URL', 'FRONTEND_URL', 'NEXT_PUBLIC_FRONT_URL'];

const post = {
    id: POST_ID,
    toJSON: () => ({status: 'published', slug: 'my-post'})
};

describe('EmailServiceWrapper.getPostUrl (newsletter)', function () {
    let saved;

    beforeEach(function () {
        saved = {};
        for (const key of ENV_NAMES) {
            saved[key] = process.env[key];
            delete process.env[key];
        }
        sinon.stub(urlSerializer, 'forPost').callsFake((id, attrs) => {
            attrs.url = GHOST_POST_URL;
        });
    });

    afterEach(function () {
        sinon.restore();
        for (const [key, value] of Object.entries(saved)) {
            if (value === undefined) {
                delete process.env[key];
            } else {
                process.env[key] = value;
            }
        }
    });

    it('uses the front article URL when the front URL is set', function () {
        process.env.FRONT_END_URL = 'https://front.example.com';
        const wrapper = new EmailServiceWrapper();
        assert.equal(wrapper.getPostUrl(post), `https://front.example.com/article/${POST_ID}/`);
    });

    it('keeps the Ghost URL when the front URL is not set', function () {
        const wrapper = new EmailServiceWrapper();
        assert.equal(wrapper.getPostUrl(post), GHOST_POST_URL);
    });
});
