// コメント通知のリンクを front にする（docs/mail-front-links.md 4.2）。
// - 記事のリンク（postUrl）は postId から front の /article/<id>/ にする（#ghost-comments はテンプレートが付ける）
// - サイトの URL（siteUrl）・表示名（siteDomain）も front に揃える
// - front の URL が未設定なら、今までどおり Ghost の URL のまま
const assert = require('assert/strict');

const CommentsServiceEmails = require('../../../../../core/server/services/comments/CommentsServiceEmails');
const SocialCommentsServiceEmails = require('../../../../../core/server/services/social-comments/CommentsServiceEmails');

const FRONT = 'https://front.example.com';
const GHOST_SITE = 'http://localhost:2368/';
const POST_URL = 'http://localhost:2368/my-post/';
const POST_ID = '64f0a1b2c3d4e5f60718293a';

const ENV_NAMES = ['FRONT_END_URL', 'GHOST_FRONT_END_URL', 'MEMBERS_FRONTEND_URL', 'FRONTEND_URL', 'NEXT_PUBLIC_FRONT_URL'];

function data(overrides = {}) {
    return {
        siteTitle: 'Example Site',
        siteUrl: GHOST_SITE,
        siteDomain: 'localhost',
        postTitle: 'My post',
        postId: POST_ID,
        postUrl: POST_URL,
        commentHtml: '<p>Hello</p>',
        commentDate: '1 Jan 2026',
        memberName: 'Member',
        memberExpertise: '',
        memberInitials: 'M',
        accentColor: '#15171A',
        fromEmail: 'noreply@example.com',
        toEmail: 'author@example.com',
        staffUrl: 'http://localhost:2368/ghost/#/settings/staff/author',
        ...overrides
    };
}

describe('CommentsServiceEmails: links to the front', function () {
    let saved;

    beforeEach(function () {
        saved = {};
        for (const key of ENV_NAMES) {
            saved[key] = process.env[key];
            delete process.env[key];
        }
    });

    afterEach(function () {
        for (const [key, value] of Object.entries(saved)) {
            if (value === undefined) {
                delete process.env[key];
            } else {
                process.env[key] = value;
            }
        }
    });

    for (const [name, Service] of [['comments', CommentsServiceEmails], ['social-comments', SocialCommentsServiceEmails]]) {
        describe(name, function () {
            it('sends the article link to the front when FRONT_END_URL is set', async function () {
                process.env.FRONT_END_URL = FRONT;
                const service = new Service({});

                const {html, text} = await service.renderEmailTemplate('new-comment', data());

                assert.ok(html.includes(`${FRONT}/article/${POST_ID}/#ghost-comments`), 'html has the front article link');
                assert.ok(text.includes(`${FRONT}/article/${POST_ID}/#ghost-comments`), 'text has the front article link');
                assert.ok(!html.includes(`href="${POST_URL}`), 'html has no Ghost article link');
                assert.ok(!html.includes(`href="${GHOST_SITE}"`), 'the site footer link is the front');
                assert.ok(html.includes(FRONT), 'html has the front URL');
                assert.ok(html.includes('front.example.com'), 'display name is the front host');
                // staffUrl（メール設定）は未決 1 なので Ghost の管理画面のまま（この PR では変えない）
            });

            it('keeps the Ghost URL when the front URL is not set', async function () {
                const service = new Service({});

                const {html, text} = await service.renderEmailTemplate('new-comment', data());

                assert.ok(html.includes(`${POST_URL}#ghost-comments`), 'html has the Ghost article link');
                assert.ok(text.includes(`${POST_URL}#ghost-comments`), 'text has the Ghost article link');
                assert.ok(html.includes('localhost'), 'display name is the Ghost host');
                assert.ok(!html.includes('front.example.com'), 'no front URL');
            });

            it('keeps the given postUrl when there is no postId', async function () {
                process.env.FRONT_END_URL = FRONT;
                const service = new Service({});

                const {html} = await service.renderEmailTemplate('new-comment', data({postId: undefined}));

                assert.ok(html.includes(`${POST_URL}#ghost-comments`), 'the given postUrl is kept');
                assert.ok(html.includes(FRONT), 'the site URL still goes to the front');
            });
        });
    }
});
