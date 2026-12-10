# メールの言葉を、受信者（スタッフ・会員）が選んだ言葉にする

2026-12-07。関連: [mail-front-links.md](mail-front-links.md)（§4.7 と未決 6）・[mail-i18n.md](mail-i18n.md)。

## 1. 目的

画面の言葉は**使う人ごと**（所在国・言葉）で、サイトの言葉 1 つではない。
サーバーが送るメール（スタッフ通知・コメント通知）も、**受信者が画面で使っている言葉**で届ける。

- 受信者の言葉（スタッフは `users.locale`、会員は `members.locale`）→ 無ければサイトの言葉（`settings.locale`）→ en。
- 招待・ログイン・6 桁のメールは、今のとおり**送る要求の `locale`**（相手がまだ居ない・本人の要求）。

決め（2026-12-07 ユーザー）: 「サイト一つではない。利用者の所在国や言葉による。staff（user）・member のアクセス時の言葉」。

## 2. 今の作り

### 2.1 front

- 画面の言葉は `localStorage['preferred-locale']`。`contexts/AppProvider.tsx` の `changeLocale` が保存し、
  `lib/client-locale.ts` の `getClientLocale` が読む（localStorage → URL の `?lang` → 道の先頭 → ホスト名 → ブラウザの言葉 → en）。
- 招待・スタッフの再設定/登録・会員のログインは、その `locale` を要求の body/query に載せている
  （`api/invites/route.ts`・`api/invites/group/route.ts`・`services/ghost/memberApi.ts` など）。

### 2.2 Ghost

- `mailT(locale)` の決まりは **locale → サイトの言葉 → en**（`services/lib/mail-i18n.js`）。
  招待は `services/invites/invite-mail-copy.js`、スタッフの再設定/登録は
  `services/auth/password-reset-code.js`・`invitation-code.js`（`mailLocale`）、会員のログインは
  `services/members/api.js`（`tFor`）。
- スタッフ通知（`services/staff/StaffServiceEmails.js`）とコメント通知
  （`services/comments/CommentsServiceEmails.js`・`social-comments/...`）は**サーバーの出来事から送る**ので
  `locale` が無い。今はサイトの言葉（スタッフ通知は PR 4 で実装済み。コメント通知はこれから）。

### 2.3 表

| 表 | 列 | 今 |
|---|---|---|
| `users` | `locale`（maxlength 6・nullable） | **ある**。本人の `users/me` だけ返す（2026-12-10） |
| `members` | `locale`（maxlength 6・nullable） | **ある**。本人の `GET /members/api/member` だけ返す（2026-12-10） |

## 3. 作るもの

### 3.1 Ghost の表と口

- `members.locale` を足す: `schema.js`（正）・`Members` の model（`permittedAttributes`）・migration・
  API の入力。**fresh な DB は schema.js から作る**ので、migration だけにしない（decision 34）。
  スキーマのハッシュ（integrity の試験）も直す。
- `users.locale` は既存。model の `permittedAttributes` と API の入力で**自分の分だけ**更新できるようにする。
- 公開の口（Content API・会員の公開の口）には `locale` を出さない。本人とスタッフの設定だけ。
- **読み戻し（2026-12-10）**: 別のブラウザ・端末でも前回の言葉で始められるよう、本人が自分の分を読む口だけ返す。
  - スタッフ: `GET /ghost/api/admin/users/me` の `users[0].locale`（`output/utils/clean.js` の `author` は、
    要求した本人と `id` が一致するときだけ残す。ほかの人・鍵・Content API では今までどおり消す）。
  - 会員: `GET /members/api/member` の `locale`（`services/members/utils.js` の `formattedMemberResponse`）。
  - 本人のセッションが要る口なので、公開の口には出ない。

### 3.2 front の保存

- 言葉を選んだとき（`changeLocale`）と、起動時に決まったとき（`getClientLocale`）に、自分の言葉をサーバーへ保存する。
- スタッフ: front の内部の口 `POST /ghost/api/admin/internal/me/locale`（新設）→ セッションの cookie で
  Ghost の users を更新。**自分の user だけ**（ほかのスタッフは変えない）。
- 会員: `PUT /members/api/member/` に `locale`。
- 保存に失敗しても画面は `localStorage` のまま続ける（メールの言葉が古いだけ。画面を止めない）。
- 要求のたびには送らない（起動時と変更時だけ）。

### 3.3 送るとき

| メール | 言葉 |
|---|---|
| スタッフ通知（無料/有料・解約・投げ銭・メンション・推薦・マイルストーン） | **受信スタッフの `users.locale`** |
| コメント通知（新規・返信・通報） | **受信者の locale**（記事の作者は `users.locale`、返信先は `members.locale`、通報は owner の `users.locale`） |
| 招待・マジックリンク・6 桁（スタッフの再設定/登録・会員のログイン） | 送る**要求の `locale`**（今のまま） |
| ログイン確認（2FA）・取り込み完了・API 不一致 | サイトの言葉（内部宛て。受信者の locale が決まらない/無い） |

- 決まりは `mailT(locale)` のまま: 受信者の locale → 無ければサイト → en。`ja-JP` などは先頭の 2 文字。

### 3.4 訳

- コメント通知・取り込み完了・API 不一致のキーと訳（PR 4 の残り）。マイルストーンの本文は未決 7 のまま。

## 4. 段階

1. **この企画**（docs）。
2. **Ghost: 表と口** — `members.locale`・`users.locale` の更新（migration・model・API・試験）。
3. **front: 保存** — スタッフ（内部の口）・会員（`/members/api/member/`）。画面の言葉が失敗で止まらないこと。
4. **Ghost: 送るとき** — スタッフ通知・コメント通知が受信者の locale を使う（試験: 受信者ごとに変わる）。
5. **Ghost: 残りの訳** — コメント通知・取り込み・API 不一致。

## 5. 試験

- 受信者の locale がある → その言葉。無い・不正な値 → サイトの言葉 → en。
- 受信者ごとに違う言葉でも、ほかの人のメールは変わらない。
- 保存に失敗しても、画面の言葉（localStorage）は変わらない。
- `locale` を公開の口に出さない。

## 6. 影響と戻し

- `locale` は nullable。未設定なら今までどおり（サイトの言葉）。戻しは code だけ（`users.locale` は既存の列）。
- メールの言葉が変わるだけで、リンク・文面・DB の他の列は変えない。

## 7. 決めること

1. 複数のブラウザで使う人は、**最後に選んだ言葉**（サーバーに保存した値）を正とする。
2. 保存は**起動時と変更時だけ**（要求のたびに送らない）。
3. 会員の `locale` は**公開の API に出さない**。
4. 受信者ごとにできないメール（2FA・取り込み・API 不一致・マイルストーン）はサイトの言葉のまま。

### 3.6 読み戻しの応答（例）

本人のセッションでだけ `locale` が載る。スタッフ（users API）は未選択でも `null` でキーを返す。
会員（members API）は未選択のときキー自体を出さない（今までの応答の形を変えないため）。

```
GET /ghost/api/admin/users/me            （スタッフのセッション）
{ "users": [ { "id": "…", "slug": "…", "name": "…", "locale": "zh", … } ] }
未選択なら "locale": null

GET /members/api/member                  （会員のセッション）
{ "uuid": "…", "email": "…", "name": "…", "locale": "zh", … }
未選択なら locale のキーは無い
```

- ほかの人の `GET /users/:id`、integration の鍵、Content API、投稿の `authors[]` には出ない。
- front はこの 2 つを起動時に読み、`localStorage` に選択が無いときだけ使う（front の decisions「画面の言葉は…」）。
