// スタッフ通知のメールを、サイトの言葉（settings.locale）で作る（docs/mail-front-links.md 4.7）。
// 画面の言葉（ja・en・zh）の t は services/lib/mail-i18n.js。受信者ごとの言葉は未決 6 なので、
// 今はサイトの言葉（settings.locale）を使う。
const assert = require('assert/strict');

const StaffServiceEmails = require('../../../../../core/server/services/staff/StaffServiceEmails');

const ENV_NAMES = ['FRONT_END_URL', 'GHOST_FRONT_END_URL', 'MEMBERS_FRONTEND_URL', 'FRONTEND_URL', 'NEXT_PUBLIC_FRONT_URL'];

function serviceFor(locale, title = 'Blog') {
    return new StaffServiceEmails({
        logging: {warn() {}},
        models: {User: {getEmailAlertUsers: async () => []}},
        mailer: {send: async () => {}},
        settingsHelpers: {getDefaultEmail: () => ({address: 'noreply@ghost.test', name: 'Blog'}), getDefaultEmailDomain: () => 'ghost.test'},
        settingsCache: {get: key => ({title, accent_color: '#000000', timezone: 'Etc/UTC', locale}[key])},
        blogIcon: {getIconUrl: () => null},
        urlUtils: {
            urlFor: () => 'http://ghost.test/ghost/',
            urlJoin: (...parts) => parts.join('/'),
            getSiteUrl: () => 'http://ghost.test/'
        },
        labs: {isSet: () => false}
    });
}

const donation = {
    donation: {amount: '$5.00', name: 'Alice', donationMessage: 'A & B'},
    memberData: {adminUrl: 'http://ghost.test/ghost/#/members/1'},
    siteTitle: 'Blog',
    siteUrl: 'http://ghost.test/',
    siteDomain: 'ghost.test',
    accentColor: '#000000',
    fromEmail: 'noreply@ghost.test',
    toEmail: 'staff@example.com',
    staffUrl: 'http://ghost.test/ghost/#/settings/staff/staff'
};

const freeSignup = {
    memberData: {name: 'Alice', showEmail: false},
    siteTitle: 'Blog',
    siteUrl: 'http://ghost.test/',
    siteDomain: 'ghost.test',
    accentColor: '#000000',
    fromEmail: 'noreply@ghost.test',
    toEmail: 'staff@example.com',
    staffUrl: 'http://ghost.test/ghost/#/settings/staff/staff'
};

describe('StaffServiceEmails: the site language (ja/en/zh)', function () {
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

    it('translates the subject with the site language', function () {
        const t = serviceFor('ja').mailTranslator();
        assert.equal(t('🥳 Free member signup: {{name}}', {name: 'Alice'}), '🥳 無料会員の登録: Alice');
        assert.equal(serviceFor('en').mailTranslator()('🥳 Free member signup: {{name}}', {name: 'Alice'}), '🥳 Free member signup: Alice');
        assert.equal(serviceFor('zh').mailTranslator()('🥳 Free member signup: {{name}}', {name: 'Alice'}), '🥳 免费会员注册：Alice');
    });

    it('renders the HTML in Japanese', async function () {
        const {html} = await serviceFor('ja').renderEmailTemplate('donation', donation);
        assert.ok(html.includes('チャリン！投げ銭が届きました。'), 'the heading is Japanese');
        assert.ok(html.includes('差出人:'), 'the label is Japanese');
        assert.ok(html.includes('これらのメールは不要ですか？'), 'the footer is Japanese');
        assert.ok(!html.includes('Cha-ching! You received a tip.'), 'no English heading');
    });

    it('renders the text in Japanese, without HTML escapes', async function () {
        const {text} = await serviceFor('ja').renderEmailTemplate('donation', donation);
        assert.ok(text.includes('チャリン！'), 'the heading is Japanese');
        assert.ok(text.includes('A & B'), 'the message is not HTML-escaped');
        assert.ok(!text.includes('A &amp; B'), 'no &amp; in the text mail');
        assert.ok(text.includes('ghost.test から staff@example.com に送信しました。'), 'the footer is Japanese');
    });

    it('renders the free signup mail in Japanese', async function () {
        const {html, text} = await serviceFor('ja').renderEmailTemplate('new-free-signup', freeSignup);
        assert.ok(html.includes('新しい無料会員が登録しました'), 'the heading is Japanese');
        assert.ok(html.includes('名前:'), 'the label is Japanese');
        assert.ok(text.includes('おめでとうございます！'), 'the text heading is Japanese');
        assert.ok(text.includes('新しい無料会員が登録しました: "Alice"'), 'the member name is kept');
    });

    it('renders every staff notification template (no broken keys)', async function () {
        const service = serviceFor('ja');
        const base = {
            siteTitle: 'Blog',
            siteUrl: 'http://ghost.test/',
            siteDomain: 'ghost.test',
            accentColor: '#000000',
            fromEmail: 'noreply@ghost.test',
            toEmail: 'staff@example.com',
            staffUrl: 'http://ghost.test/ghost/#/settings/staff/staff'
        };
        const cases = [
            ['donation', {donation: {amount: '$5.00', name: 'Alice', donationMessage: 'Thanks'}}],
            ['mention-report', {mentions: [{sourceSiteTitle: 'Site', sourceUrl: 'https://s.example.com', sourceTitle: 'Post'}], hasMoreMentions: false}],
            ['new-free-signup', {memberData: {name: 'Alice', showEmail: false}}],
            ['new-paid-started', {memberData: {name: 'Alice', showEmail: false}, tierData: {name: 'Gold', details: '$5/month'}}],
            ['new-paid-cancellation', {memberData: {name: 'Alice', showEmail: false}, tierData: {name: 'Gold', details: ''}, subscriptionData: {cancelNow: true, cancellationReason: 'Too expensive', expiryAt: '1 Jan 2026'}}],
            ['recommendation-received', {recommendation: {title: 'Other site', url: 'https://other.example.com', recommendingBack: true}}]
        ];

        for (const [template, extra] of cases) {
            const {html, text} = await service.renderEmailTemplate(template, {...base, ...extra});
            assert.ok(html.length > 1000, `${template}: html`);
            assert.ok(text.length > 20, `${template}: text`);
            assert.ok(html.includes('このメールの送信元:'), `${template}: the footer is Japanese`);
        }
    });

    it('keeps English when the site language is en or unset', async function () {
        for (const locale of ['en', undefined]) {
            const {html} = await serviceFor(locale).renderEmailTemplate('donation', donation);
            assert.ok(html.includes('Cha-ching! You received a tip.'), `English heading (${locale})`);
            assert.ok(html.includes('This message was sent from'), `English footer (${locale})`);
        }
    });

    // 受信者ごとの言葉（docs/mail-user-locale.md）。サイトが en でも、受信者が ja なら日本語
    it('uses the recipient language before the site language', async function () {
        const {html, text} = await serviceFor('en').renderEmailTemplate('donation', {...donation, recipientLocale: 'ja'});
        assert.ok(html.includes('チャリン！投げ銭が届きました。'), 'the recipient language wins (html)');
        assert.ok(text.includes('チャリン！'), 'the recipient language wins (text)');
    });

    it('uses the recipient.locale for the mention/recommendation mails', async function () {
        const {html} = await serviceFor('en').renderEmailTemplate('recommendation-received', {
            recommendation: {title: 'Other site', url: 'https://other.example.com', recommendingBack: true},
            recipient: {email: 'staff@example.com', slug: 'staff', locale: 'ja'}
        });
        assert.ok(html.includes('サイトがあなたを推薦し返しました'), 'the recipient language wins');
    });

    it('uses the site language when the recipient has none', async function () {
        const {html} = await serviceFor('ja').renderEmailTemplate('donation', donation);
        assert.ok(html.includes('チャリン！投げ銭が届きました。'));
        assert.ok(!html.includes('recipientLocale'), 'no template leak');
    });
});
