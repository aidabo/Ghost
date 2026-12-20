// コメント通知のリンクを front にする（docs/mail-front-links.md 4.2）。
// - 記事のリンク（postUrl）は postId から front の /article/<id>/ にする（#ghost-comments はテンプレートが付ける）
// - サイトの URL（siteUrl）・表示名（siteDomain）も front に揃える
// - front の URL が未設定なら、今までどおり Ghost の URL のまま
const assert = require('assert/strict');

const CommentsServiceEmails = require('../../../../../core/server/services/comments/CommentsServiceEmails');
const SocialCommentsServiceEmails = require('../../../../../core/server/services/social-comments/CommentsServiceEmails');
const emailService = require('../../../../../core/server/services/email-service');

const FRONT = 'https://front.example.com';
const GHOST_SITE = 'http://localhost:2368/';
const POST_URL = 'http://localhost:2368/my-post/';
const POST_ID = '64f0a1b2c3d4e5f60718293a';

const ENV_NAMES = ['FRONT_END_URL', 'GHOST_FRONT_END_URL', 'MEMBERS_FRONTEND_URL', 'FRONTEND_URL', 'NEXT_PUBLIC_FRONT_URL'];

// 返信・通報の通知を本当の道（notify* → renderEmailTemplate → sendMail）で流すための小さな偽物
function fakeModel(attrs, related = {}) {
    return {
        id: attrs.id,
        get: key => attrs[key],
        related: name => related[name]
    };
}

function serviceWithFakes(Service, {locale, site} = {}) {
    const sent = [];
    const person = fakeModel({id: 'person-1', name: 'Member One', email: 'person@example.com', uuid: 'uuid-1', enable_comment_notifications: true, slug: 'owner', locale});
    const replier = fakeModel({id: 'person-2', name: 'Member Two', email: 'replier@example.com', uuid: 'uuid-2', locale});
    const parent = fakeModel({id: 'parent-1', status: 'published'}, {member: person, user: person});
    const post = fakeModel({id: POST_ID, title: 'My post'});
    const findPerson = async ({id}) => (id === 'person-2' ? replier : person);

    const service = new Service({
        logging: {warn() {}},
        mailer: {send: async msg => sent.push(msg)},
        settingsCache: {get: key => ({title: 'Example Site', timezone: 'Etc/UTC', accent_color: '#15171A', locale: site}[key])},
        settingsHelpers: {getMembersSupportAddress: () => 'noreply@example.com'},
        urlService: {getUrlByResourceId: () => POST_URL},
        urlUtils: {
            getSiteUrl: () => GHOST_SITE,
            urlFor: () => 'http://localhost:2368/ghost/',
            urlJoin: (...parts) => parts.join('')
        },
        models: {
            Post: {findOne: async () => post},
            Comment: {findOne: async () => parent},
            SocialPostComment: {findOne: async () => parent},
            Member: {findOne: findPerson},
            User: {findOne: findPerson, getOwnerUser: async () => person}
        }
    });

    // 返信は person-2 が person-1 のコメントへ。comments は member_id、social-comments は created_by を見る
    const reply = fakeModel({id: 'reply-1', parent_id: 'parent-1', post_id: POST_ID, member_id: 'person-2', user_id: 'person-2', created_by: 'person-2', html: '<p>Reply</p>', created_at: new Date('2026-01-01')});
    const comment = fakeModel({id: 'comment-1', post_id: POST_ID, member_id: 'person-2', created_by: 'person-2', html: '<p>Bad</p>', created_at: new Date('2026-01-01')});

    return {service, sent, reply, comment};
}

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
    let savedRenderer;

    beforeEach(function () {
        savedRenderer = emailService.renderer;
        emailService.renderer = {createUnsubscribeUrl: () => 'http://localhost:2368/unsubscribe/'};
        saved = {};
        for (const key of ENV_NAMES) {
            saved[key] = process.env[key];
            delete process.env[key];
        }
    });

    afterEach(function () {
        emailService.renderer = savedRenderer;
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
                // メール設定の変更は front の /settings（Ghost の管理画面はテナントの初期化だけ）
                assert.ok(html.includes(`${FRONT}/settings`), 'the email preferences link is the front settings');
                assert.ok(!html.includes('/ghost/#/settings/staff/'), 'no Ghost admin settings link');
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

            it('sends the article link to the front in the reply notification', async function () {
                process.env.FRONT_END_URL = FRONT;
                const {service, sent, reply} = serviceWithFakes(Service);

                await service.notifyParentCommentAuthor(reply);

                assert.equal(sent.length, 1, 'one reply mail is sent');
                const {html, text} = sent[0];
                assert.ok(html.includes(`${FRONT}/article/${POST_ID}/#ghost-comments`), 'html has the front article link');
                assert.ok(text.includes(`${FRONT}/article/${POST_ID}/#ghost-comments`), 'text has the front article link');
                assert.ok(!html.includes(POST_URL), 'html has no Ghost article link');
                assert.ok(!text.includes(POST_URL), 'text has no Ghost article link');
            });

            it('sends the article link to the front in the report notification', async function () {
                process.env.FRONT_END_URL = FRONT;
                const {service, sent, comment} = serviceWithFakes(Service);

                await service.notifiyReport(comment, {name: 'Reporter', email: 'reporter@example.com'});

                assert.equal(sent.length, 1, 'one report mail is sent');
                const {html, text} = sent[0];
                assert.ok(html.includes(`${FRONT}/article/${POST_ID}/#ghost-comments`), 'html has the front article link');
                assert.ok(text.includes(`${FRONT}/article/${POST_ID}/#ghost-comments`), 'text has the front article link');
                assert.ok(!html.includes(POST_URL), 'html has no Ghost article link');
                assert.ok(!text.includes(POST_URL), 'text has no Ghost article link');
            });

            // 受信者ごとの言葉（docs/mail-user-locale.md）。サイトが en でも、受信者が ja なら日本語
            it('uses the recipient language for a reply (site en, member ja)', async function () {
                const {service, sent, reply} = serviceWithFakes(Service, {locale: 'ja', site: 'en'});

                await service.notifyParentCommentAuthor(reply);

                assert.equal(sent.length, 1, 'one reply mail is sent');
                assert.ok(sent[0].subject.includes('返信がありました'), 'the subject is Japanese');
                assert.ok(sent[0].html.includes('あなたのコメントに返信がありました'), 'the heading is Japanese');
                assert.ok(sent[0].html.includes('コメントを見る'), 'the button is Japanese');
            });

            it('uses the owner language for a report (site en, owner ja)', async function () {
                const {service, sent, comment} = serviceWithFakes(Service, {locale: 'ja', site: 'en'});

                await service.notifiyReport(comment, {name: 'Reporter', email: 'reporter@example.com'});

                assert.equal(sent.length, 1, 'one report mail is sent');
                assert.ok(sent[0].subject.includes('通報されました'), 'the subject is Japanese');
                assert.ok(sent[0].html.includes('コメントを見る'), 'the button is Japanese');
            });

            it('uses the site language when the recipient has none', async function () {
                process.env.FRONT_END_URL = FRONT;
                const service = new Service({settingsCache: {get: key => ({locale: 'ja'}[key])}});

                const {html} = await service.renderEmailTemplate('new-comment', data());

                assert.ok(html.includes('あなたの記事に新しいコメントがありました'), 'the site language is used');
            });
        });
    }
});
