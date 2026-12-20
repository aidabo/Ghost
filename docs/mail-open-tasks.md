# メールのリンクの残り（未解決タスク）

2026-12-07。関連: [mail-front-links.md](mail-front-links.md)・[mail-user-locale.md](mail-user-locale.md)。

## 方針（2026-12-07 ユーザー）

Ghost の管理画面は**テナントの初期化だけ**（Ghost Admin API key・Content API key を取る）。
メールのリンクは、ほかは **front** にする。

## 済み

- `staffUrl`（メール設定）→ front の `/settings`（PR #175）
- 招待・パスワード再設定・会員のログイン・6 桁（要求の locale）
- スタッフ通知・コメント通知の本文とリンク（PR #169・#170・#173）
- 取り込み完了のメール本体・フッター（front の URL。PR #167）
- ニュースレターの記事・サイトのトップ（PR #174）

## 未解決

1. **mentions（Webmention）のメール** — `mention-report` の「View all mentions」と本文のリンクは
   Ghost の管理画面の mentions 一覧（`/ghost/#/mentions`）のまま。
   - 対象: `ghost/core/core/server/services/staff/email-templates/mention-report.hbs`・
     `ghost/core/core/server/services/mentions-email-report/service.js`
   - 作る: front の mentions の画面（一覧・状態・既読/対応）
   - 決める: 何を出すか（source site・excerpt・URL・期間・既読）
   - 完了の条件: メールのリンクが front の画面を指す・一覧が出る・要る人だけ見られる・試験
2. **recommendations のメール** — 承認・推薦し返しは Ghost の管理画面
   （`/ghost/#/settings/recommendations`）。対象は
   `ghost/core/core/server/services/staff/email-templates/recommendation-received.hbs`・
   `ghost/core/core/server/services/recommendations/RecommendationServiceWrapper.js`。
   front に推薦の画面を作るか、リンクを外すか。完了の条件は 1 と同じ（画面・権限・リンク・試験）。
3. **取り込み完了の「投稿を見る」「会員を見る」（CTA だけ）** — 本文・フッターは済み。
   `postsUrl`/`membersUrl` は Ghost の管理画面のまま。対象は
   `ghost/core/core/server/data/importer/email-template.js`・
   `ghost/core/core/server/services/members/importer/email-template.js`。
   front に投稿一覧・会員一覧の相当する画面がまだ無い。作るか、行き先を決める。
4. **API 不一致のメール** — 開発者（連携の作者）向け。英語のまま
   （`ghost/core/core/server/services/api-version-compatibility/templates/*.html`）。訳すかは別。
5. **マイルストーン本文・ニュースレター本文の訳** — 未決 7 の範囲。今は英語
   （`ghost/core/core/server/services/staff/milestone-email-config.js`・`ghost/email-service/lib/email-templates/`）。

## 決め方

1〜3 は front の画面が要る。画面の範囲（何を出すか・権限）を決めてから、front の企画 → 実装の順。
