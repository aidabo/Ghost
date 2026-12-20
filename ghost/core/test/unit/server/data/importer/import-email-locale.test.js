// 取り込み完了のメールを、サイトの言葉（ja・en・zh）で作る（docs/mail-user-locale.md 段階 5）。
// 受信者（スタッフ）ごとの言葉は使わない（内部宛て。サイトの言葉 → en）。
const assert = require('assert/strict');
const sinon = require('sinon');

const settingsCache = require('../../../../../core/shared/settings-cache');
const urlUtils = require('../../../../../core/shared/url-utils');
const importerTemplate = require('../../../../../core/server/data/importer/email-template');
const membersImporterTemplate = require('../../../../../core/server/services/members/importer/email-template');
const importManager = require('../../../../../core/server/data/importer/import-manager');
const MembersCSVImporter = require('../../../../../core/server/services/members/importer/MembersCSVImporter');
const {mailT} = require('../../../../../core/server/services/lib/mail-i18n');

const site = new URL('http://ghost.test/');
const content = (overrides = {}) => importerTemplate({
    result: {problems: []},
    siteUrl: site,
    postsUrl: new URL('http://ghost.test/ghost/#/posts'),
    emailRecipient: 'a@example.com',
    t: mailT(undefined, 'ja'),
    ...overrides
});
const members = (overrides = {}) => membersImporterTemplate({
    result: {imported: 2, errors: []},
    siteUrl: site,
    membersUrl: new URL('http://ghost.test/ghost/#/members'),
    emailRecipient: 'a@example.com',
    t: mailT(undefined, 'ja'),
    ...overrides
});

describe('import completion mail: the site language', function () {
    afterEach(function () {
        sinon.restore();
    });

    it('content import: Japanese title, button and footer', function () {
        const html = content();
        assert.ok(html.includes('コンテンツの取り込みが完了しました'), 'the title is Japanese');
        assert.ok(html.includes('投稿を見る'), 'the button is Japanese');
        assert.ok(html.includes('このメールの送信元:'), 'the footer is Japanese');
    });

    it('content import: the error mail and the forum link', function () {
        const html = content({result: {data: {errors: [{}]}}});
        assert.ok(html.includes('取り込みに失敗しました'), 'the title is Japanese');
        assert.ok(html.includes('Ghost コミュニティフォーラム'), 'the forum name is Japanese');
        assert.match(html, /href="https:\/\/forum\.ghost\.org\/"/, 'the forum link is kept');
    });

    it('members import: Japanese title, count, button and footer', function () {
        const html = members();
        assert.ok(html.includes('会員の取り込みが完了しました'), 'the title is Japanese');
        assert.ok(html.includes('人 が会員として追加または更新され'), 'the count is Japanese');
        assert.ok(html.includes('会員を見る'), 'the button is Japanese');
        assert.ok(html.includes('このメールの送信元:'), 'the footer is Japanese');
    });

    it('members import: no rows added', function () {
        const html = members({result: {imported: 0, errors: [{}, {}]}});
        assert.ok(html.includes('会員は追加されませんでした'), 'no rows added');
        assert.ok(html.includes('エラーの一覧を書いた CSV'), 'the CSV note is Japanese');
        assert.ok(html.includes('もう一度試す'), 'the button is Japanese');
    });

    it('members import: skipped rows', function () {
        const html = members({result: {imported: 2, errors: [{}]}});
        assert.ok(html.includes('人 がエラーのためスキップされました'), 'skipped rows');
        assert.ok(html.includes('エラーの一覧を書いた CSV'), 'the CSV note is Japanese');
        assert.ok(html.includes('会員を見る'), 'the button is Japanese');
    });

    it('without a translator the mails stay English', function () {
        const html = importerTemplate({
            result: {problems: []},
            siteUrl: site,
            postsUrl: new URL('http://ghost.test/ghost/#/posts'),
            emailRecipient: 'a@example.com'
        });
        assert.ok(html.includes('Your content import is complete'));
        assert.ok(html.includes('View posts'));
    });

    it('the real call sites use the site language (settings.locale)', function () {
        sinon.stub(urlUtils, 'urlFor').returns('http://ghost.test/');
        const realGet = settingsCache.get.bind(settingsCache);
        sinon.stub(settingsCache, 'get').callsFake((key, options) => (key === 'locale' ? 'ja' : realGet(key, options)));

        const contentHtml = importManager.generateCompletionEmail({problems: []}, {emailRecipient: 'b@example.com'});
        assert.ok(contentHtml.includes('コンテンツの取り込みが完了しました'));

        const membersHtml = MembersCSVImporter.prototype.generateCompletionEmail.call(
            {_urlFor: () => 'http://ghost.test/'},
            {imported: 1, errors: []},
            {emailRecipient: 'b@example.com'}
        );
        assert.ok(membersHtml.includes('会員の取り込みが完了しました'));
    });
});
