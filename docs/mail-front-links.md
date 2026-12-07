# メールのリンクを front の URL にする（残りの雛形）

2026-12-07。関連: [mail-front-logo.md](mail-front-logo.md)（ロゴと `toFront` の仕組み）・[mail-i18n.md](mail-i18n.md)。

## 1. 目的

Ghost が送るメールのリンクを、Ghost の URL（`url` 設定。本番では `http://localhost:2368` のことがある）ではなく
**front（01-ghost-front）の URL** にする。招待・パスワード再設定・会員のマジックリンクはすでに front を向いている。
残っているのは**スタッフ向けの通知メール**と、**コメント通知**など。

front の URL は今の仕組みと同じ `FRONT_END_URL`（無ければ `GHOST_FRONT_END_URL` → `MEMBERS_FRONTEND_URL` →
`FRONTEND_URL` → `NEXT_PUBLIC_FRONT_URL`）を使う（`ghost/core/core/server/services/lib/front-logo.js`）。
**どれも未設定なら今までどおり Ghost の URL のまま**（この企画で挙動を変えない）。

## 2. 現状

パスは `ghost/core/core/server/` から。

| メール | テンプレート | リンク | 今の値 |
|---|---|---|---|
| 招待・再設定・welcome | `services/mail/templates/*.html`・`raw/*` | `{{toFront(...)}}` | **front**（済み） |
| 会員のマジックリンク | `services/members/MembersConfigProvider.js` | `getMembersFrontendUrl()` | **front**（済み） |
| スタッフ通知（無料会員登録・有料開始/解約・マイルストーン・投げ銭・メンション・推薦） | `services/staff/email-templates/*.hbs` | `{{siteUrl}}`・`{{staffUrl}}`・`{{siteUrl}}ghost/#/mentions` など | **Ghost** |
| コメント通知（新規コメント・返信・通報） | `services/comments/email-templates/*.hbs`・`services/social-comments/...` | `{{postUrl}}`・`{{postUrl}}#ghost-comments`・`{{staffUrl}}`・`{{siteUrl}}` | **Ghost**（`postUrl` は `urlService.getUrlByResourceId`） |
| ログイン確認（2FA） | `services/auth/session/emails/signin.js`（`session-service.js` の `sendAuthCodeToUser` が `urlFor('home')` を渡す） | フッターの `siteUrl` | **Ghost** |
| 取り込み完了（投稿・会員） | `data/importer/import-manager.js`（`generateCompletionEmail`）・`services/members/importer/MembersCSVImporter.js`（`generateCompletionEmail`） | `siteUrl`・`postsUrl`/`membersUrl`（管理画面） | **Ghost** |
| API バージョン不一致 | `services/api-version-compatibility/templates/*.html` | フッターの `{{siteUrl}}`（ロゴは `frontLogoUrl`） | **Ghost** |
| ニュースレター | `services/mail/templates/newsletter.html` | `{{blog.url}}`・`{{blog.post[i].url}}` | **Ghost** |

描画の形はサービスごとに違う。どれも**`toFront` ヘルパは渡っていない**。

- スタッフ通知: `StaffServiceEmails.renderHTML`（Handlebars を compile）
- コメント通知・social-comments: `CommentsServiceEmails.renderEmailTemplate`（Handlebars を compile）
- ログイン確認・取り込み完了: JS の文字列テンプレート（`emails/signin.js`・各 importer）

`staffUrl` はコード側で `urlUtils.urlFor('admin', true)` から組み立てている。
`siteDomain`（フッターの表示名）も Ghost のホストのまま。

言葉については、招待・会員のマジックリンク・6 桁コードのメールだけが 3 言語（ja・en・zh、
[mail-i18n.md](mail-i18n.md)）。この表で Ghost の URL が残るメールは**英語のみ**。§4.7 で対応する。

## 3. 直し先（案）

| リンク | 直し先 | 備考 |
|---|---|---|
| `siteUrl`（ロゴ・フッター・「This message was sent from」） | front のトップ（`toFrontUrl`） | 安全。全テンプレ共通 |
| `siteDomain`（フッターの表示名） | front のホストに揃える | リンク先と表示名を一致させる |
| `staffUrl`（「Manage your preferences」） | front の `/settings`（**決め 2026-12-07**。PR #175） | `/settings/staff/<slug>` は front に無い（front の `/settings` に） |
| `{{siteUrl}}ghost/#/mentions`・`ghost/#/settings/recommendations`・取り込みの `postsUrl`/`membersUrl` | front に対応する画面が無い | **決め 2026-12-07: front にする**。画面が無いものは未解決タスク（[mail-open-tasks.md](mail-open-tasks.md)）。今は Ghost の管理画面 |
| `postUrl`（コメント通知） | front の `/article/<post.id>/`（`#ghost-comments` はそのまま） | front の記事は Ghost の post id で引く（01-ghost-front の `apps/host/src/app/article/[articleId]/page.tsx`） |
| API バージョン不一致のフッター | front のトップ | 内部宛て。優先度低 |
| ニュースレターの記事 URL | **決め 2026-12-07: 送っている** → front の `/article/<id>/`（#174） | 記事の中の手書きリンク（slug）は未対応 |

`FRONT_END_URL=https://jichitai.example.com` のときの例（ダミーの URL。実在しない）:

```
スタッフ通知のロゴ・フッター:
  <a href="http://localhost:2368/">http://localhost:2368/</a>
  → <a href="https://jichitai.example.com/">https://jichitai.example.com/</a>

フッターの表示名（siteDomain）:
  localhost → jichitai.example.com

コメント通知の記事:
  <a href="http://localhost:2368/summer-festival/">夏祭り</a>
  → <a href="https://jichitai.example.com/article/<post.id>/">夏祭り</a>
```

## 4. 実装の詳細（案）

パスは `ghost/core/core/server/` から。**env が未設定なら、どの関数も今の値（Ghost の URL）を返す**ので、
設定を戻せば元に戻る。

### 4.0 共通の関数（`services/lib/front-logo.js`）

```js
/** front のホスト（表示用 `siteDomain`）。base が無ければ null */
function frontHost(env = process.env) {
    const base = getFrontBaseUrl(env);
    try {
        return base ? new URL(base).host : null;
    } catch (e) {
        return null;
    }
}

/** front の記事 URL。postId か base が無ければ null（呼ぶ側は今の値を残す） */
function frontArticleUrl(postId, env = process.env) {
    const base = getFrontBaseUrl(env);
    const id = String(postId || '').trim();
    if (!base || !id) {
        return null;
    }
    return `${base}/article/${encodeURIComponent(id)}/`;
}
```

`getFrontBaseUrl`・`toFrontUrl` は既存。`frontHost`・`frontArticleUrl` を `module.exports` に足し、
`test/unit/server/services/lib/front-logo.test.js` に「base 無し → null」「id 無し → null」「`/` の重複なし」を足す。
**`null` を返したら、呼ぶ側は今の値（Ghost の URL）をそのまま残す**（これが env 未設定時のフォールバック）。

### 4.1 スタッフ通知（`services/staff/StaffServiceEmails.js`）

- 各 `notify*` が data を組み立てている。`renderHTML`・`renderText` の入口で **共通の変換**を通す。
  テストしやすいよう、純粋関数に切り出して export する:

```js
// siteUrl は必ず front。siteDomain も front のホストに揃える。
// 本文の CTA（mentions・recommendations）は front に画面がまだ無い（未解決。mail-open-tasks.md）ので、
// テンプレートの `{{siteUrl}}ghost/#/...` の連結をやめ、完成した URL を data で渡す。
function withFrontStaffData(data, {siteUrl, env = process.env}) {
    const frontSite = toFrontUrl(siteUrl, env);
    return {
        ...data,
        siteUrl: frontSite,
        siteDomain: frontHost(env) || data.siteDomain,
        // front に画面ができるまでは Ghost の管理画面（未解決。mail-open-tasks.md）
        mentionsUrl: urlJoin(siteUrl, 'ghost/#/mentions'),
        recommendationsUrl: urlJoin(siteUrl, 'ghost/#/settings/recommendations')
    };
}
```

- 呼び出し: `renderHTML`・`renderText` の入口で
  `data = withFrontStaffData(data, {siteUrl: this.urlUtils.getSiteUrl(), urlJoin: this.urlUtils.urlJoin.bind(this.urlUtils)})`。
  `urlJoin` はこのファイルにまだ import が無いので、**引数で渡す**（このままだと `urlUtils is not defined` になる）。
- テンプレートの変更（`{{siteUrl}}ghost/#/…` の**すべての出現**。2 ファイルで計 5 か所）:
  - `mention-report.hbs` の 2 か所（94 行の href・104 行の表示テキスト）を `{{mentionsUrl}}` に
  - `recommendation-received.hbs` の 3 か所（100 行・102 行の `…/recommendations/add?url=…`・118 行の表示テキスト）
    を `{{recommendationsUrl}}` に（`add?url=` の変種も置換対象。`encodeURIComponent recommendation.url` は
    URL の後ろに残す）
  - ほかの `{{siteUrl}}`（ロゴ・フッター）はそのままで、data が front になる
- `staffUrl` は PR 1b（**決め 2026-12-07: front の `/settings`**。PR #175）。PR 1a では触らない。
- 新しい試験: `test/unit/server/services/staff/staff-service-emails.test.js`（`withFrontStaffData` の単体＋
  `new-free-signup` を描画して front のホストが入る・`FRONT_END_URL` を外すと Ghost のまま）。

### 4.2 コメント通知（`services/comments/CommentsServiceEmails.js`・`services/social-comments/...`）

- 各 `notify*` の data に `postId: post.get('id')` を足す（今は `postUrl` だけ）。
- `renderEmailTemplate` の入口で変換する:

```js
data = {
    ...data,
    siteUrl: toFrontUrl(data.siteUrl),
    siteDomain: frontHost() || data.siteDomain,
    postUrl: frontArticleUrl(data.postId) || data.postUrl
};
```

- テンプレートは `{{postUrl}}` と `{{postUrl}}#ghost-comments` のまま。`postUrl` が
  `${front}/article/<id>/` になれば、アンカーは今までどおり付く。
- `staffUrl` は PR 1b（**決め 2026-12-07: front の `/settings`**。PR #175）。
- 新しい試験: `test/unit/server/services/comments/comments-service-emails.test.js`
  （`postId` あり → `${front}/article/<id>/`、env 無し → 今の `postUrl` のまま、`#ghost-comments` が残る）。

### 4.3 ログイン確認（2FA）（`services/auth/session/session-service.js`）

- 262 行目付近:
  ```js
  const ghostSiteUrl = urlUtils.urlFor('home', true);
  const siteUrl = toFrontUrl(ghostSiteUrl);
  // new URL(siteUrl).host はポートを含む（localhost:2368）。今の表示名はポートを外した localhost なので、
  // env 未設定のときに表示名だけ変わらないよう、既存の regex の結果にフォールバックする
  const siteDomain = frontHost() || String(
      ghostSiteUrl.match(/^https?:\/\/([^/:?#]+)(?:[/:?#]|$)/i)?.[1] || ''
  );
  ```
  （今は `siteUrl` と `siteDomain` を `urlFor('home')` から別々に作っている）
- 既存の `test/unit/server/services/auth/session/signin-email.test.js` に、`FRONT_END_URL` を設定すると
  フッターが front のホストになること・未設定なら Ghost のままを足す。

### 4.4 取り込み完了（`data/importer/import-manager.js`・`services/members/importer/MembersCSVImporter.js`）

- 投稿側（`import-manager.js`）:
  ```js
  const ghostSiteUrl = urlUtils.urlFor('home', null, true);
  const siteUrl = new URL(toFrontUrl(ghostSiteUrl) || ghostSiteUrl);
  ```
  （`toFrontUrl` が空を返すことがあるので `|| ghostSiteUrl` で `new URL` の例外を防ぐ）
- 会員側（`MembersCSVImporter.js`）: 同じだが、**`urlUtils` は無く `this._urlFor('home', null, true)`** を使う（299 行目）。
  `const ghostSiteUrl = this._urlFor('home', null, true);`
- `postsUrl`/`membersUrl`（管理画面）は front に行き先を作るまで Ghost のまま（未解決。mail-open-tasks.md）。
- 既存の `test/unit/server/data/importer/import-manager.test.js`・
  `test/unit/server/services/members/importer/MembersCSVImporter.test.js` に、フッターが front になることを足す。

### 4.5 API バージョン不一致（`services/api-version-compatibility/templates/*.html`）

- 描画は `EmailContentGenerator`（`toFront` を渡している）。**テンプレートだけ**直す:
  `generic-mismatch.html`・`zapier-mismatch.html` のフッター `{{siteUrl}}` を `{{toFront(siteUrl)}}` に。
- `test/unit/server/services/api-version-compatibility/api-version-compatibility-service.test.js` に、
  生成した HTML が front のホストになることを足す。

### 4.6 ニュースレター（`email-service`。決め 2026-12-07: 送っている）

- 実際のニュースレターは `ghost/email-service/lib/EmailRenderer.js`（`email-templates/template.hbs`）が
  `site.url`・`post.url`・最新記事の URL を組み立てる（`services/mail/templates/newsletter.html` ではない）。
- 記事の URL は `ghost/core/core/server/services/email-service/EmailServiceWrapper.js` の `getPostUrl` で
  `frontArticleUrl(post.id)` に。サイトのトップは `EmailRenderer` の `getSiteUrl` で `toFrontUrl` に（PR #174）。
- 記事の中の手書きリンク（Ghost の slug）は slug→id の対応が要るので未対応。
- 言葉は 1 通を全員に送るのでサイトの言葉のまま。

### 4.7 3 言語（ja・en・zh）対応

URL の修正とは別の PR にする（§6 の PR 4）。仕組みは [mail-i18n.md](mail-i18n.md) のまま使う。

- **言葉の選び方**: スタッフ通知・ログイン確認・取り込み・API 不一致・コメント通知は、
  メールを送る時点で画面の `locale` が無い（サーバーの出来事から送る）。**受信者の言葉**（スタッフは
  `users.locale`、会員は `members.locale`）→ 無ければサイトの言葉（`settings.locale`）。
  設計と段階は [mail-user-locale.md](mail-user-locale.md)（2026-12-07 の決定）。それまでの実装は
  サイトの言葉（スタッフ通知は PR 4 で実装済み）。
- **スタッフ通知・コメント通知（Handlebars）**: `renderHTML` で `helpers: {t}` を渡す。
  `const t = mailT(locale)` を描画ごとに作る（`@tryghost/i18n` の共有 `changeLanguage` は使わない。
  `mail-i18n.js` の `mailT` は言葉ごとに別の i18next を持つ）。テンプレートの英文を `{{t "…"}}` に置き換える。
  `.txt.js` の text 版は `t('…')` を直接呼ぶ。
- **ログイン確認・取り込み（JS の文字列テンプレート）**: `const t = mailT();` を作り、
  `emailTemplate({..., t})` で渡して `emails/signin.js`・`email-templates/*.js` の中の英文を `t('…')` に。
- **言葉の表**: キーは英語の文（`ghost/i18n/locales/<言語>/ghost.json`）。ja・zh の訳を入れる。
  新しいキーを足したら `cd ghost/i18n && yarn translate`。本番イメージは `ghost.json` を丸ごと COPY 済み
  （`mail-i18n.js` も COPY 済み）なので、Dockerfile の追加は要らない。
- **対象の順**: スタッフ通知 → コメント通知 → ログイン確認・取り込み → API 不一致。
  ニュースレターは Ghost の upstream の大きな雛形なので、§4.6 の判断（送っているか）と別に扱う（未決 7）。
- **試験**: `mailT` の ja・zh の訳が返ること（`invite-mail-i18n.test.js` と同じ並び）、
  `locale` が無い・サイトが ja のとき日本語で描画されること。サイトの言葉が未設定なら英語（キー）で落ちないこと。

## 5. テスト

| 対象 | 試験ファイル |
|---|---|
| `frontHost`・`frontArticleUrl` | `test/unit/server/services/lib/front-logo.test.js`（既存に追加） |
| スタッフ通知 | `test/unit/server/services/staff/staff-service-emails.test.js`（新規） |
| コメント通知 | `test/unit/server/services/comments/comments-service-emails.test.js`（新規） |
| ログイン確認 | `test/unit/server/services/auth/session/signin-email.test.js`（既存に追加） |
| 取り込み（投稿） | `test/unit/server/data/importer/import-manager.test.js`（既存に追加） |
| 取り込み（会員） | `test/unit/server/services/members/importer/MembersCSVImporter.test.js`（既存に追加） |
| API バージョン不一致 | `test/unit/server/services/api-version-compatibility/api-version-compatibility-service.test.js`（既存に追加） |

どの試験も、`FRONT_END_URL` を設定したとき **front のホストが入り Ghost のホストが入らない**こと、
`env -u FRONT_END_URL -u GHOST_FRONT_END_URL -u MEMBERS_FRONTEND_URL -u FRONTEND_URL -u NEXT_PUBLIC_FRONT_URL`
のとき**今までどおり Ghost の URL** になることを見る（`mail-front-logo.md` の並び）。

加えて、**スタッフ通知の全テンプレート**を `FRONT_END_URL` 付きで描画し、Ghost のホストと `ghost/#/` が
残らないことを 1 本で回す（`{{siteUrl}}ghost/#/…` の置換漏れを機械的に検出する）。

実行: `cd ghost/core && NODE_ENV=testing yarn mocha <ファイル> --reporter dot`。

## 6. 段階

1. **PR 1a: フッターとロゴ** — `siteUrl`・`siteDomain` を front に（スタッフ通知・ログイン確認・取り込み完了・API 不一致）。
   判断がいらない分を先に出す。テスト。
2. **PR 1b: スタッフ通知の `staffUrl`** — **決め 2026-12-07: front の `/settings`**（PR #175）。投げ銭もここ。
3. **PR 2: コメント通知** — `postUrl` を `/article/<id>/` に。`staffUrl`・`siteUrl`。テスト。
   （コメント通知は送っている（2026-12-07）。PR 2 は実装済み #169）
4. **PR 3: 管理画面へのリンクとニュースレター** — mentions・推薦・取り込みの `postsUrl`/`membersUrl`、ニュースレター。
   2 は決めた（front 方針。画面が無いものは未解決タスク）。4 は送っている（2026-12-07）ので、ニュースレターも実装済み（#174）。
5. **PR 4: 3 言語** — §4.7。スタッフ通知 → コメント通知 → ログイン確認・取り込み → API 不一致。
   URL の PR と独立して進められる（同じテンプレートを触るので、PR 1〜3 の後に rebase する）。

front 側の変更は**原則なし**（`/settings` に通知設定を足す場合だけ front の PR が要る）。

## 7. 影響と戻し

- 変わるのはメールのリンクだけ。DB・API・画面の動作は変わらない。
- env が未設定なら今までどおり Ghost の URL（`toFrontUrl` がそのまま返す）。設定を戻せば元に戻る。
- リンク先が front に無いもの（`/settings/staff/<slug>`・mentions・recommendations）は、**404 にしない**よう
  未決 1・2 は決めた（`staffUrl` は #175、管理画面のリンクは front 方針で、画面が無いものは未解決タスク）。

## 8. 未決（ユーザーに決めてもらう）

1. ~~`staffUrl`（メール設定の変更）の行き先~~ → **決め（2026-12-07）**: front の `/settings`（PR #175）
2. ~~管理画面へのリンク~~ → **決め（2026-12-07）**: **front にする**。ただし mentions・推薦・
   取り込みの投稿/会員の画面は front にまだ無いので、**未解決タスク**として
   [mail-open-tasks.md](mail-open-tasks.md) に置く（`staffUrl` は front の `/settings`。PR #175）
3. ~~コメント通知を本番で送っているか~~ → **決め（2026-12-07）**: 送っている（PR 2 実装済み #169）
4. ~~Ghost のニュースレターを送っているか~~ → **決め（2026-12-07）**: 送っている（リンクを front に #174）
5. ~~ニュースレターの記事リンク~~ → **決め（2026-12-07）**: front の `/article/<id>/`（#174）。
   記事の中の手書きリンク（Ghost の slug）は slug→id が要るので未対応
6. ~~スタッフ通知・コメント通知の言葉~~ → **決め（2026-12-07）**: **受信者ごとの言葉**（サイト 1 つではない。
   スタッフは `users.locale`、会員は `members.locale`。front がメニューの選択を保存する）。
   設計と段階は [mail-user-locale.md](mail-user-locale.md)
7. 3 言語の範囲: スタッフ通知・コメント通知・取り込み完了は**全文**（#170・#173）。
   マイルストーン本文・ニュースレター本文は英語のまま（未解決。mail-open-tasks.md）
