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
| ログイン確認（2FA） | `services/auth/session/emails/signin.js`（`session-service.js` が `urlFor('home')` を渡す） | フッターの `siteUrl` | **Ghost** |
| 取り込み完了（投稿・会員） | `data/importer/import-manager.js`・`services/members/importer/MembersCSVImporter.js` | `siteUrl`・`postsUrl`/`membersUrl`（管理画面） | **Ghost** |
| API バージョン不一致 | `services/api-version-compatibility/templates/*.html` | フッターの `{{siteUrl}}`（ロゴは `frontLogoUrl`） | **Ghost** |
| ニュースレター | `services/mail/templates/newsletter.html` | `{{blog.url}}`・`{{blog.post[i].url}}` | **Ghost** |

描画の形はサービスごとに違う。どれも**`toFront` ヘルパは渡っていない**。

- スタッフ通知: `StaffServiceEmails.renderHTML`（Handlebars を compile）
- コメント通知・social-comments: `CommentsServiceEmails.renderEmailTemplate`（Handlebars を compile）
- ログイン確認・取り込み完了: JS の文字列テンプレート（`emails/signin.js`・各 importer）

`staffUrl` はコード側で `urlUtils.urlFor('admin', true)` から組み立てている。
`siteDomain`（フッターの表示名）も Ghost のホストのまま。

## 3. 直し先（案）

| リンク | 直し先 | 備考 |
|---|---|---|
| `siteUrl`（ロゴ・フッター・「This message was sent from」） | front のトップ（`toFrontUrl`） | 安全。全テンプレ共通 |
| `siteDomain`（フッターの表示名） | front のホストに揃える | リンク先と表示名を一致させる |
| `staffUrl`（「Manage your preferences」） | front の `/settings`（front に設定画面がある） | `/settings/staff/<slug>` は front に無い（未決 1） |
| `{{siteUrl}}ghost/#/mentions`・`ghost/#/settings/recommendations`・取り込みの `postsUrl`/`membersUrl` | front に対応する画面が無い | 未決 2。リンクを外す／Ghost のまま／front の管理画面ができるまで待つ |
| `postUrl`（コメント通知） | front の `/article/<post.id>/`（`#ghost-comments` はそのまま） | front の記事は Ghost の post id で引く（01-ghost-front の `apps/host/src/app/article/[articleId]/page.tsx`） |
| API バージョン不一致のフッター | front のトップ | 内部宛て。優先度低 |
| ニュースレターの記事 URL | 未決 4（Ghost のニュースレターを送っているか） | 送っていないなら対象外 |

`FRONT_END_URL=https://jichitai.example.com` のときの例:

```
スタッフ通知のロゴ・フッター:
  <a href="http://localhost:2368/">http://localhost:2368/</a>
  → <a href="https://jichitai.example.com/">https://jichitai.example.com/</a>

コメント通知の記事:
  <a href="http://localhost:2368/summer-festival/">夏祭り</a>
  → <a href="https://jichitai.example.com/article/<post.id>/">夏祭り</a>
```

## 4. 実装の形（案）

- **データを描画前に変換する**（スタッフ通知は `StaffServiceEmails.renderHTML`、コメント通知は
  `CommentsServiceEmails.renderEmailTemplate`、ログイン確認・取り込みは `emailTemplate` に渡す data を作るところで
  `toFrontUrl` を通す）。テンプレートの書き換えを最小にし、URL の判断を 1 か所に集める。
  - `siteUrl`: `toFrontUrl(this.urlUtils.getSiteUrl())`
  - `staffUrl`: `toFrontUrl(urlJoin(adminUrl, '#', '/settings/staff/<slug>'))` の結果を、front の `/settings` に
    置き換えるかは未決 1。少なくとも Ghost のホスト名は出さない
  - `postUrl`: `getFrontBaseUrl()` があれば `${front}/article/${post.id}/`。無ければ今までどおり
  - `{{siteUrl}}ghost/#/...` の文字列は、コード側で**完成した URL を作って** data に入れる
    （テンプレート内の連結をなくす。`toFrontUrl` は `/ghost` を落とすので、連結したままだと二重に壊れる）
- **ヘルパを足す案**（テンプレートに `{{toFront ...}}` を書く）もあるが、コメント通知とスタッフ通知は
  テンプレートが多く、連結（`{{siteUrl}}ghost/...`）があるため、データ変換の方が変更が小さい。
- `front-logo.js` に `getFrontBaseUrl()` はあるので、article URL を作る小さな関数
  （例 `frontArticleUrl(postId)`）を足して単体テストする。

## 5. テスト

- スタッフ通知: 描画した HTML に front のホストが入り、Ghost のホストが入らないこと。env 未設定なら今までどおり。
- コメント通知: `postUrl` が `${front}/article/<id>/` になり、`#ghost-comments` が残ること。
- ログイン確認・取り込み完了: フッターの `siteUrl` が front になること（`siteDomain` も揃うこと）。
- `front-logo.js`: `frontArticleUrl` の単体テスト（id が無い・base が無い・`/` の重複）。
- API バージョン不一致: フッターが front になること。
- 既存の `front-logo.test.js` の並び（`env -u FRONT_END_URL …`）を踏襲する。

## 6. 段階

1. **PR 1a: フッターとロゴ** — `siteUrl`・`siteDomain` を front に（スタッフ通知・ログイン確認・取り込み完了・API 不一致）。
   判断がいらない分を先に出す。テスト。
2. **PR 1b: スタッフ通知の `staffUrl`** — 未決 1 が決まってから。投げ銭もここ。
3. **PR 2: コメント通知** — `postUrl` を `/article/<id>/` に。`staffUrl`・`siteUrl`。テスト。
   （コメント通知を送っていないなら見送り: 未決 3）
4. **PR 3: 管理画面へのリンクとニュースレター** — mentions・推薦・取り込みの `postsUrl`/`membersUrl`、ニュースレター。
   未決 2・4 の結果次第。

front 側の変更は**原則なし**（`/settings` に通知設定を足す場合だけ front の PR が要る）。

## 7. 影響と戻し

- 変わるのはメールのリンクだけ。DB・API・画面の動作は変わらない。
- env が未設定なら今までどおり Ghost の URL（`toFrontUrl` がそのまま返す）。設定を戻せば元に戻る。
- リンク先が front に無いもの（`/settings/staff/<slug>`・mentions・recommendations）は、**404 にしない**よう
  未決 1・2 を先に決める。

## 8. 未決（ユーザーに決めてもらう）

1. `staffUrl`（メール設定の変更）の行き先: front の `/settings` にするか、Ghost の管理画面のままにするか
2. 管理画面へのリンク（メンション・推薦・取り込みの `postsUrl`/`membersUrl`）: front に対応する画面が無い。
   リンクを外すか、Ghost のままか、front に画面を作るか
3. コメント通知（`comments`・`social-comments`）を本番で送っているか（送っていなければ PR 2 は見送り）
4. Ghost のニュースレターを送っているか（送っていなければ PR 3 から外す）
5. ニュースレターの記事リンクを front の `/article/<id>/` にするか、Ghost の slug URL のままか
