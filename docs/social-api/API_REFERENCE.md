# Ghost Social API Reference

Use this file as the main reference for custom social APIs.

Source of truth for admin routes:

- `ghost/core/core/server/web/api/endpoints/admin/custom-routes.js`

## Core files

- endpoints registry:
  - `ghost/core/core/server/api/endpoints/index.js`
- admin routes:
  - `ghost/core/core/server/web/api/endpoints/admin/custom-routes.js`
- schema:
  - `ghost/core/core/server/data/schema/schema.js`

## Shared Ghost rules

### Response shape

- `browse`
  - resource list
  - `meta.pagination` when needed
- `read`
  - same resource shape as one item from `browse`
- avoid custom nested wrappers

### Request shape

- add/edit body should use root-key arrays
- examples:
  - `socialgroups`
  - `socialbookmarks`
  - `socialaimediajobs`

### Route params and body

- `options.id`
  - path parameter for `/:id`
- `data.<docName>[0]`
  - body payload for add/edit
- query string
  - use `frame.options.*`

### Permissions

- prefer `permissions: true` for controller actions
- add role/object permissions through migration files
- keep user/group ownership and access checks in the endpoint flow when needed

## Main custom social API areas

## Admin route catalog

All routes below are based on `custom-routes.js`.

### Bookmarks

- base:
  - `/ghost/api/admin/social/bookmarks`
- endpoint export:
  - `api.socialBookmarks`
- permission object:
  - `socialbookmark`
- routes:
  - `GET /social/bookmarks`
  - `GET /social/bookmarks/:id`
  - `POST /social/bookmarks`
  - `DELETE /social/bookmarks/:id`
- root key:
  - `socialbookmarks`

### Forwards

- base:
  - `/ghost/api/admin/social/forwards`
- endpoint export:
  - `api.socialForwards`
- permission object:
  - `socialforward`
- routes:
  - `GET /social/forwards`
  - `GET /social/forwards/:id`
  - `POST /social/forwards`
  - `DELETE /social/forwards/:id`
- root key:
  - `socialforwards`

### Follows

- base:
  - `/ghost/api/admin/social/follows`
- endpoint export:
  - `api.socialFollows`
- permission object:
  - `socialfollow`
- routes:
  - `GET /social/follows`
  - `GET /social/follows/:id`
  - `POST /social/follows`
  - `DELETE /social/follows/:id`
- root key:
  - `socialfollows`

### Favors

- base:
  - `/ghost/api/admin/social/favors`
- endpoint export:
  - `api.socialFavors`
- permission object:
  - `socialfavor`
- routes:
  - `GET /social/favors`
  - `GET /social/favors/:id`
  - `POST /social/favors`
  - `DELETE /social/favors/:id`
- root key:
  - `socialfavors`

### Groups

- base:
  - `/ghost/api/admin/social/groups`
- endpoint export:
  - `api.socialGroups`
- permission object:
  - `socialgroup`
- routes:
  - `GET /social/groups`
  - `GET /social/groups/:id`
  - `GET /social/groups_count`
  - `POST /social/groups`
  - `PUT /social/groups/:id`
  - `DELETE /social/groups/:id`
- root key:
  - `socialgroups`

### Members

- base:
  - `/ghost/api/admin/social/members`
- endpoint export:
  - `api.socialGroupMembers`
- permission object:
  - `socialgroupmember`
- who may write: `POST`・`PUT`・`DELETE` are for the group's Social Group Owner / Admin, the group's creator and site Administrators only
  (`canManageGroupMembers`). `POST` checks the `group_id` in the body (the group must exist and be active); `PUT`・`DELETE` check the
  **stored row's** group, never a `group_id` in the body. A request without a signed-in user is refused (custom API keys with
  `socialgroupmember` permissions get 403; the front adds members with the browser's Ghost session).
  `PUT` cannot change `group_id` or `user_id` (remove and add instead).
- routes:
  - `GET /social/members`
  - `GET /social/members/:id`
  - `POST /social/members`
  - `PUT /social/members/:id`
  - `DELETE /social/members/:id`
- root key:
  - `socialgroupmembers`

### Comments

- base:
  - `/ghost/api/admin/social/comments`
- endpoint exports:
  - `api.socialComments`
  - `api.socialCommentReplies`
  - `api.socialCommentReports`
- permission objects:
  - `socialpostcomment`
  - `socialpostcommentlike`
  - `socialpostcommentreport`
- routes:
  - `GET /social/comments/post/:post_id`
  - `GET /social/comments/:id/replies`
  - `POST /social/comments/post`
  - `GET /social/comments/:id`
  - `PUT /social/comments/:id`
  - `POST /social/comments/:id/like`
  - `POST /social/comments/:id/unlike`
  - `POST /social/comments/:id/report`
  - `GET /social/comments/counts/:ids`
  - `GET /social/comments/status/:post_id`
  - `PUT /social/comments/:id/status`
  - `GET /social/comments/:id/new-replies`

### Components / page builder

- base:
  - `/ghost/api/admin/social/components`
- endpoint export:
  - `api.socialComponents`
- permission object:
  - `socialcomponent`
- routes:
  - `GET /social/components`
  - `GET /social/components/:id`
  - `POST /social/components`
  - `PUT /social/components/:id`
  - `DELETE /social/components/:id`
- root key:
  - `socialcomponents`

### Post components

- base:
  - `/ghost/api/admin/social/postcomponents`
- endpoint export:
  - `api.socialPostComponents`
- permission object:
  - `socialpostcomponent`
- routes:
  - `GET /social/postcomponents`
  - `GET /social/postcomponents/:id`
  - `POST /social/postcomponents`
  - `PUT /social/postcomponents/:id`
  - `DELETE /social/postcomponents/:id`
- root key:
  - `socialpostcomponents`

### User logs

- base:
  - `/ghost/api/admin/social/userlogs`
- endpoint export:
  - `api.socialUserLogs`
- permission object:
  - `socialuserlog`
- routes:
  - `GET /social/userlogs`
  - `GET /social/userlogs/:id`
  - `POST /social/userlogs`
  - `PUT /social/userlogs/:id`
  - `DELETE /social/userlogs/:id`
- root key:
  - `socialuserlogs`

### Gallery

- base:
  - `/ghost/api/admin/social/gallery`
- endpoint export:
  - `api.socialGallery`
- 行（`social_media_assets` の 1 件）を変えられる人（実装と同じ）:
  | 操作 | 変えられる人 |
  | --- | --- |
  | 上書き（finalize で同じ key を登録し直す） | その行を上げた本人の再送だけ（同じ範囲・同じ本人・同じグループ）。ほかは 409 |
  | 名前・削除 | 上げた本人、行を作った chart job の持ち主（管理者は不可） |
  | タグ（`PUT /social/gallery/tag`・sync-tags） | 上げた本人・Post の作者・chart job の持ち主・グループに書けるメンバー・管理者（main のまま変えない） |
- routes:
  - `GET /social/gallery/user`
  - `GET /social/gallery/group`
  - `GET /social/gallery/group/:id`
  - `GET /social/gallery/project`（`project_id`）
    - 行に chart の人物を付ける（思い出アルバムの名札。プロジェクトの一覧だけ。公開グループは未ログインでも読めるので、グループの一覧には付けない）:
      - `person_name`: chart の job と画像を結ぶ表（`social_ai_chart_job_media`）の output の行の `person_name`
      - `person_note`: 同じ行の `caption`（chart-worker が chart の CSV の肩書・メモを入れる）
      - どの行か: 1. 画像の行の今の `chart_job_id`（H1 で最後に公開したジョブ）の行、2. 無ければ新しい順（`created_at`、同じなら `id` の大きい方）。人物の無い行は両方 null
      - ジョブを消すと結ぶ行も消えるので null になる（仕様）。アルバムは開いた・保存したときに名前を content に写すので、保存済みのアルバムの名札は残る
      - 返すのは名前と説明だけで、ジョブ（payload・id）は返さない
      - 思い出アルバムの PDF のジョブの content（`POST /social/ai/album/jobs/content`）の `gallery` の行にも同じ決まりで `person_name`・`person_note` を付ける（前に保存したアルバムの content に名前が無くても、PDF に名札を出す。人物の無い画像には欄を付けない）
  - `POST /social/gallery/presign`
  - `POST /social/gallery/finalize`
    - body で送る `project_id` は、ある project で呼んだ人が読めるものだけ（無ければ 422、読めなければ 403）。`target: "project"` の project は presign と同じく確かめる。
    - `chart_job_id`・`news_job_id` を付けられるのは、行の project の今あるジョブで、呼んだ人がその project を読めるものだけ（project の無いジョブは持ち主か管理者）。違えば 422 か 403。
      `project_id` を省いたとき（`target: "chart_jobs"`・`"news_jobs"` など）は、ジョブの project を行の `project_id` にする（S3 の置き場所はそのまま）。integration（worker）の finalize はどちらも確かめない。
    - 例: `{"target":"chart_jobs","job_id":"<jobId>","chart_job_id":"<jobId>","storage_key":"…/gallery/chart_jobs/<jobId>/a.png","storage_url":"…"}` → 行の `project_id` はそのジョブの project になり、その project の一覧（`GET /social/gallery/project`）に出る（finalize の応答には `project_id` は入らない）。
    - すでに同じ key の行があるとき、上書きするのはその行を上げた本人の再送（同じ範囲・同じ本人・同じグループ）だけ。ほかのメンバーが上げたファイルを finalize し直すと 409（行の持ち主・名前はそのまま）。
    - `target: "chart_jobs"`・`"news_jobs"` の `job_id` はそのジョブの id として扱い、行の `chart_job_id`・`news_job_id` に入れる（行の `job_id` 欄＝メディアジョブには入れない。確かめは上と同じ）。`job_id` と `chart_job_id`・`news_job_id` が食い違えば 422。
    - `target: "news_jobs"` に上げられるのは、そのジョブの持ち主かサイトの管理者だけ（presign も finalize も）。ジョブの project を読めるだけの人は 403。持ち主でない project の読者は `target: "project"`（プロジェクトのツリー）へ上げる。無いジョブは presign は通り、finalize で 422。
    - `target: "chart_jobs"` は今までどおり、ジョブの project を読める人（グループのメンバーを含む。#92 のグループでの共同作業）が上げられる。
  - `POST /social/gallery/sync-tags` — Post の主タグをその Post に出ているファイルの行に付ける。body `{post_id, mode: "primary", urls?}`。
    - ログインした人だけ（Admin API の鍵＝integration だけの呼び出しは 403）。Post を直せる人だけ: グループの Post はそのグループに書ける人、それ以外は Ghost の Post の編集の権限。
    - 使う URL は Post の中（`feature_image`・html・lexical）のものだけ。body の `urls` はそれを絞るだけで、storage key で比べる（html の `&amp;`・percent-encode の違いは同じとみなす）。すでにある行は percent-encode した綴りと戻した綴りの両方で探し、2 つ目の行は作らない。Post に無い URL・メディアストアの URL として読めない URL（media の外のリンクなど）は使わず、その数を `dropped_url_count` で返す。
    - すでにある行は、書ける行（上げた本人・Post の作者＝`created_by` と `authors`・chart job の持ち主・グループに書けるメンバー・管理者）だけタグを変える。ほかの人の行はそのままで `skipped_count` に数える。
    - 行の無い URL は、key が Post の作者（共同の作者も含む全員）の個人の置き場所（`gallery/users/<作者>/…`）か Post のグループの置き場所（`gallery/groups/<グループ>/…`）の中にあるときだけ作る（個人の置き場所ならその作者の個人の行、グループの置き場所ならグループの行。別名が読めない置き場所は許さない。`inserted_count`。範囲の確かめは finalize と同じ）。外の key は行を作らず `out_of_area_count` に数える。
    - 応答: `{post_id, synced_count, updated_count, inserted_count, skipped_count, dropped_url_count, out_of_area_count, category, category_slug, mode}`
  - `PUT /social/gallery/tag` — 1 つの行のタグを変える。body `{storage_key, tag_slug}`。
    - ログインした人だけ（鍵だけは 403）。変えられるのは、上げた本人・chart job の持ち主・グループに書けるメンバー・管理者の行だけ（Post を見ないので、Post の作者であることは理由にならない）。ほかの人の行は 403。
  - `POST /social/gallery/copy-to-project` — body `{id, project_id}`。自分のギャラリーのファイルを project に写す。
  - `POST /social/gallery/copy-to-job` — body `{id, job_id}`。自分のファイルを chart job に写す（project はジョブの行のものを使い、その project も確かめる）。
    - 2 つとも、ログインした人だけ（鍵だけは 403）。写せるのは自分のファイル（行の `user_id` が自分）だけ。
    - 写し先は自分の project・job か、書けるグループ（`canAccessGroup` の `write`: 有効なグループの有効なメンバー、またはアーカイブされていないグループの管理者）の project・job だけ。読めるだけのメンバー・入っていないグループ・無くなったグループは 403。
  - `PUT /social/gallery/assets/:id/name` — 表示の名前（別名）を付ける。body `{display_name}`（200 文字まで、空なら消す）。
    変えるのは `social_media_assets.display_name` だけ（S3・`storage_key`・`original_filename` はそのまま）。
    変えられるのは削除（`DELETE /social/gallery/assets/:id`）と同じ人: 上げた本人、または行を作った chart job の持ち主。
    - body に `display_name` のキーが無いと 422（黙って消さない）。`""` か `null` で消す。
    - 成功: `{"socialgallery":[{"id":"…","display_name":"母の話","original_filename":"voice-2026-11-17.webm","name":"母の話"}]}`
      （消したときの `name` は元のファイル名、無ければ key の最後）
    - ほかの人は 403、無い id は 404、201 文字以上は 422
- 一覧の項目（`listByAssetTable` を通るもの: user / group / chartjobs / newsjobs / project など）:
  - `name` = `display_name` → `original_filename` → key の最後、の順
  - `display_name`・`original_filename`（元のファイル名）・`can_rename`（今の人が名前を変えられるか）も返す
- chart job の worker の `POST /social/ai/chart/jobs/:id/link-assets`（integration だけ）:
  - 新しい成果物はジョブの持ち主・project・`chart_job_id` の行として作る。すでにある行（同じ `storage_key`）を使い直す（`chart_job_id` を付け替える・名前と URL を変える）のは、ジョブの持ち主がその行を直接消せるとき（上げた本人・行を作った chart job の持ち主）か、ジョブの持ち主が管理者のときだけ。持ち主の無いジョブは持ち主の無い行だけ。
  - 使い直すのは chart 用の行（`owner_scope` が `chart_jobs`）と直接アップロードの行（`user`・`group`）だけ。ほかのジョブの行（`news_job_id`・`video_job_id`・`dzi_job_id`・`content_bundle_job_id` が付いている行、`news_jobs` など別の `owner_scope`）は持ち主や管理者でも使い直さない。
  - ほかの人の行はそのままで、このジョブにも結びつけない（応答の `skipped_count`）。`removed_keys` で消すのも同じ規則の行だけ。
  - 応答: `media_ids`（結びつけた行の id）・`count`（その数）・`skipped_count`（使い直せずに飛ばした成果物の数）・`removed_count`（`removed_keys` で実際に消した行の数）・`removed_skipped_count`（`removed_keys` にあったが消さなかった行の数）。
  - skip された成果物には行ができないので、worker はジョブ固有のファイル名（key）にする。
- news job の worker の `POST /social/ai/news/jobs/:id/link-assets`（integration だけ）:
  - 新しい成果物はジョブの持ち主・project・`news_job_id` の行として作る。使い直すのは news の行（`owner_scope` が `news_jobs` で、ほかのジョブの `*_job_id` が無い行）だけ。news はほかの置き場所の行（直接アップロードの `user`・`group`、chart の行）を使い直さない。
  - 同じ project の worker の成果物（key が `gallery/projects/<このジョブの project>/artifacts/` の下で、行か行の news job が同じ project）は、前のジョブを誰が流したかに関係なく使い直す（ニュースルームの project は何人かで使い、記事ごとに同じ名前で出し直すため）。ただし link-assets を呼んでいる今のジョブの持ち主が、下の `add` と同じ判定でその project を使えるときだけ（その後に project が非公開に戻った・グループを抜けた・役割が下がったときは使わない）。持ち主の無いジョブは、持ち主もグループも無い project だけ。
  - それ以外の行を使い直すのは、ジョブの持ち主が上げた行・持ち主の news job が作った行・管理者のジョブだけ。持ち主の無いジョブは持ち主の無い行だけ。ほかは結ばず `skipped_count`。`removed_keys` で消すのも同じ規則の行だけ（放送に選ばれた行は消さず 422）。
  - junction の `post_id` に入れるのは、このジョブの記事（`items[].post_id`、lipsync は `payload.avatar_lipsync.post_id`、ほかに `payload.post_id`）の、今ある Post だけ。Post の編集権限は見ない（ニュースルームのジョブは他人の公開記事も読み上げるため）。ほかの `post_id` は入れず（成果物は結ぶ）、`post_skipped_count` に数える。
  - 応答: `media_ids`・`count`・`skipped_count`・`post_skipped_count`・`removed_count`（実際に消した数）・`removed_skipped_count`。
- news job を作る `POST /social/ai/news/jobs/`（共有ニュースルームの決まり）:
  - `project_id` を付けられるのは、作る人の project の一覧（`GET /social/ai/projects/`、group_id を付けた一覧も含む）に出る project だけ。自分の project・read で入っているグループの project・公開済み（`published`）でグループ無しか public グループの project（共有ニュースルーム）。Super Editor はニュースルームの project（下書きも）、サイトの管理者はすべて。ほかは 403、無い project は 404。
  - ただし `GET /social/ai/projects/` の既定一覧は `kind='standard'` だけを返す（Owner / Administrator / integration も同じ。内部区分は `kind=all` またはカンマ区切りの `kind` 指定で読む）。このニュース job の利用可否は一覧の表示ではなく `getProjectVisibility`（read 権限）で判定するため、内部 kind の project も権限があれば指定できる。
  - `POST /social/ai/projects/` は通常 `standard` の project を作る。内部 kind を明示指定できるのは integration とシステム管理者（Owner / Administrator / Admin）だけ（それ以外は 403）。`kind` 未指定でも、領収書・花代の既知の名前・説明の組は `system` と判定される。
  - 一覧に出る理由が「公開済みの共有ニュースルーム」だけのとき（自分のでもグループで read でもない）は、Editor 以上（Editor・Super Editor・Administrator・Owner）だけ。Contributor・Author は 403。
  - 連携キー（worker・host）は確かめない。判定は `staffScope.getProjectVisibility`（理由 `admin`／`own`／`group`／`published`／null）と `isEditorOrAbove`。
- content-bundle の `POST /social/ai/content-bundle/jobs/:id/link-assets`:
  - ログイン（ブラウザ・Staff Access Token）は呼んだ人がジョブの持ち主のときだけ。integration（worker）の呼び出しも同じ確かめを**ジョブの持ち主**で行う（行・project・グループ・Post の編集権限）。持ち主の無いジョブは、持ち主の無い行と、持ち主もグループも無い project だけ。違えば 403、書き込みの前に確かめる。

### AI chats

- base:
  - `/ghost/api/admin/social/ai/chats`
- endpoint export:
  - `api.socialAiChats`
- permission object:
  - `socialaichat`
- routes:
  - `GET /social/ai/chats`
  - `GET /social/ai/chats/:id`
  - `POST /social/ai/chats`
  - `PUT /social/ai/chats/:id`
  - `DELETE /social/ai/chats/:id`
- root key:
  - `socialaichats`
- project sharing:
  - pass `project_id` to browse/read, or in a POST row, to use the project's shared history; a conversation id from another project returns 404.
  - project readers may append turns. Project visibility follows the existing project read rules; `social_ai_project_members` roles do not grant access.
  - send a stable `client_message_id` for each logical turn. Repeating it in the same conversation returns the existing saved message id and does not add another turn or usage row.
  - turn order is the server-assigned per-conversation `sequence`; concurrent turns are both retained.
  - changing title/pin/mark or deleting a project conversation requires its creator, a system admin, or an integration. Every integration add call must provide `user_id`, even when it does not include usage values.

### AI devices

- base:
  - `/ghost/api/admin/social/ai/devices`
- endpoint export:
  - `api.socialAiDevices`
- permission object:
  - `socialaidevice`
- routes:
  - `GET /social/ai/devices`
  - `POST /social/ai/devices`
  - `PUT /social/ai/devices/:id`
  - `DELETE /social/ai/devices/:id`

### AI SMS logs

- base:
  - `/ghost/api/admin/social/ai/sms-logs`
- endpoint export:
  - `api.socialAiSmsLogs`
- permission object:
  - `socialaismslog`
- routes:
  - `GET /social/ai/sms-logs`
  - `POST /social/ai/sms-logs`

### AI usages

- base:
  - `/ghost/api/admin/social/ai/usages`
- endpoint export:
  - `api.socialAiUsages`
- routes:
  - `GET /social/ai/usages`
  - `GET /social/ai/usages/:id`
- root key:
  - `socialaiusages`

### AI reminders

- base:
  - `/ghost/api/admin/social/ai/reminders`
- endpoint export:
  - `api.socialAiReminders`
- routes:
  - `GET /social/ai/reminders`
  - `GET /social/ai/reminders/:id`
  - `POST /social/ai/reminders`
  - `PUT /social/ai/reminders/:id`
- root key:
  - `socialaireminders`

### AI reminder events

- base:
  - `/ghost/api/admin/social/ai/reminder-events`
- endpoint export:
  - `api.socialAiReminderEvents`
- routes:
  - `GET /social/ai/reminder-events`
  - `POST /social/ai/reminder-events`
- root key:
  - `socialaireminderevents`

### AI reminder dispatch

- base:
  - `/ghost/api/admin/social/ai/reminders/dispatch`
- endpoint export:
  - `api.socialAiReminderDispatch`
- routes:
  - `GET /social/ai/reminders/dispatch`

### AI user phones

- base:
  - `/ghost/api/admin/social/ai/user-phones`
- endpoint export:
  - `api.socialAiUserPhones`
- permission object:
  - `socialaiuserphone`
- routes:
  - `GET /social/ai/user-phones`
  - `POST /social/ai/user-phones`
  - `PUT /social/ai/user-phones`

### AI agent settings

- base:
  - `/ghost/api/admin/social/ai/agent-settings`
- endpoint export:
  - `api.socialAiAgentSettings`
- permission object:
  - `socialaiagentsetting`
- routes:
  - `GET /social/ai/agent-settings`
  - `GET /social/ai/agent-settings/:id`
  - `POST /social/ai/agent-settings`
  - `PUT /social/ai/agent-settings/:id`
- root key:
  - `socialaiagentsettings`

### AI media jobs

- base:
  - `/ghost/api/admin/social/ai/media/jobs`
- endpoint export:
  - `api.socialAiMediaJobs`
- permission object:
  - `socialaimediajob`
- routes:
  - `GET /social/ai/media/jobs`
  - `GET /social/ai/media/jobs/:id`
  - `POST /social/ai/media/jobs`
  - `PUT /social/ai/media/jobs/:id`
  - `POST /social/ai/media/jobs/:id/cancel`
  - `POST /social/ai/media/jobs/:id/retry`
  - `POST /social/ai/media/jobs/claim`
  - `POST /social/ai/media/jobs/:id/progress`
  - `POST /social/ai/media/jobs/:id/complete`
  - `POST /social/ai/media/jobs/:id/fail`
- root key:
  - `socialaimediajobs`

### AI chart jobs（ギャラリーの行とのつながり）

- 図のジョブを作る（`POST /social/ai/chart/jobs`）と、`source_path`・`preview_url` と URL が同じギャラリーの行に `chart_job_id` を書く。
  - 書くのは、ジョブの持ち主がじかに消せる行（上げた本人・その行を作った図のジョブの持ち主＝`DELETE` のギャラリーと同じ）と管理者だけ。グループに書けるだけのメンバーは、他人の行をつなげない。
  - 持ち主の無い鍵（integration）だけのジョブは、持ち主の無い行だけ。ほかの人の行はそのまま（応答は変わらない）。
- ジョブを消す（`DELETE /social/ai/chart/jobs/:id`）とき:
  - `preview_url` のファイルは、ジョブの持ち主が上げた行（持ち主の無いジョブは持ち主の無い行）があるときだけ消す（deepzoom と同じ）。
  - `chart_job_id` でつながった行は、持ち主の行と持ち主の無い行（worker が作った行）だけ消す。ほかの人の行はつながりを外すだけ。

### Groups

- endpoint:
  - `ghost/core/core/server/api/endpoints/social-groups.js`
- model:
  - `ghost/core/core/server/models/social-groups.js`

### Components / page builder

- admin endpoint:
  - `ghost/core/core/server/api/endpoints/social-components.js`
- public endpoint:
  - `ghost/core/core/server/api/endpoints/social-components-public.js`
- model:
  - `ghost/core/core/server/models/social-components.js`

### Gallery

- endpoint:
  - `ghost/core/core/server/api/endpoints/social-gallery.js`
- asset utility:
  - `ghost/core/core/server/api/endpoints/utils/social-media-assets.js`

### Bookmarks

- endpoint:
  - `ghost/core/core/server/api/endpoints/social-bookmarks.js`
- model:
  - `ghost/core/core/server/models/social-bookmarks.js`

### Follows

- endpoint:
  - `ghost/core/core/server/api/endpoints/social-follows.js`

### Forwards

- endpoint:
  - `ghost/core/core/server/api/endpoints/social-forwards.js`

### Favors

- endpoint:
  - `ghost/core/core/server/api/endpoints/social-favors.js`

### Members

- endpoint:
  - `ghost/core/core/server/api/endpoints/social-group-members.js`

### Comments

- endpoints:
  - `ghost/core/core/server/api/endpoints/social-comments.js`
  - `ghost/core/core/server/api/endpoints/social-comment-reports.js`
  - `ghost/core/core/server/api/endpoints/social-comment-replies.js`

### AI chats

- endpoint:
  - `ghost/core/core/server/api/endpoints/social-ai-chats.js`

### AI devices

- endpoint:
  - `ghost/core/core/server/api/endpoints/social-ai-devices.js`

### AI SMS logs

- endpoint:
  - `ghost/core/core/server/api/endpoints/social-ai-sms-logs.js`

### AI usages

- endpoint:
  - `ghost/core/core/server/api/endpoints/social-ai-usages.js`

### AI reminders

- endpoints:
  - `ghost/core/core/server/api/endpoints/social-ai-reminders.js`
  - `ghost/core/core/server/api/endpoints/social-ai-reminder-events.js`
  - `ghost/core/core/server/api/endpoints/social-ai-reminder-dispatch.js`
  - `ghost/core/core/server/api/endpoints/social-ai-user-phones.js`
  - `ghost/core/core/server/api/endpoints/social-ai-agent-settings.js`
- models:
  - `ghost/core/core/server/models/social-ai-reminders.js`
  - `ghost/core/core/server/models/social-ai-reminder-events.js`

### AI media jobs

- endpoint:
  - `ghost/core/core/server/api/endpoints/social-ai-media-jobs.js`
- model:
  - `ghost/core/core/server/models/social-ai-media-jobs.js`
- migration family:
  - `ghost/core/core/server/data/migrations/versions/5.116/`

## Tags: event scope (`tags.group_id`)

- `tags.group_id` = who can see an event (the tag): a `social_groups.id`, or `null` = public. Plan: jibunsee-react `docs/planning/event-group-plan.md` (G1・G10).
- Set it on `POST`/`PUT /ghost/api/admin/tags/` (Admin API). An empty string is stored as `null`.
- Refused with `ValidationError` (`property: group_id`): a group that does not exist; changing it once a post (`posts_tags`), a page (`social_components.tag`) or an album (`social_photo_albums.event_tag_id`) uses the tag. Other fields can still be edited.
- Refused with `NoPermissionError`: setting a group, or moving a tag away from a group, without `SocialGroup.canAccessGroup(..., 'write')` on that group (internal calls pass). A request without a signed-in user is refused.
- Returned only to a signed-in staff user, internal calls and the Admin API key. `Tag.toJSON` drops it for the Content API key, public routes and calls without a context — also when a tag comes as a relation (`social_components.tag`, estate `tags`).
- `GET /ghost/api/content/tags/` refuses a `filter` that mentions `group_id` (400).
- The Content API tag endpoints (`TagPublic`: browse, read by slug/id, count) never return or count a tag with a `group_id` (read → 404). Admin API reads are unchanged.
- A tag can only belong to a group whose type is not `public` (`ValidationError`, `property: group_id`): posts of a public group are public (`public_post`), so the event name would be public through `posts?include=tags`.
- The other way round, a group that has event tags cannot be changed to `type: public` (`ValidationError`, `property: type`, "This group has event tags. A group with event tags cannot be public."). Renaming it or other edits are fine.
- `GET /ghost/api/content/tags/all/count/?filter=slug:news` counts with the filter, the same way as the list, and never counts a group tag. (Before, a `filter` on this endpoint was a SQL error.)
- Tags that come as a relation (`posts.tags`, `social_components.tag`) are not filtered by `TagPublic`; they are safe because a group event tag can only be on posts and pages of its own (non-public) group, which public endpoints do not return. Data saved before this rule (imports, migrations) is not re-checked.
- A group event tag can only be on posts and pages of that group (G15): saving a post or a page (`social_components.tag`) with a tag whose `group_id` differs from the post's / page's `group_id` (public included) is refused with `ValidationError` (`property: tags`). Moving a post to another group (or to public) while it has such a tag is refused too. Imports and migrations skip the check. Bulk `addTag` (`PUT /ghost/api/admin/posts/bulk/`, also pages) checks every target post the same way before it inserts any row. If one target post is public or of another group, nothing is inserted and the response is `422` `ValidationError` with `property: "tags"` and the message "The event tag {slug} belongs to a group. Only posts and pages of that group can use it." Albums: see the event album rules (PR 6 of the plan).
- Deleting a group moves its event tags to the Trash group, like its posts (never to `null`, which would make the event public).
- Example (browser session, as a member of the group):

  ```http
  POST /ghost/api/admin/tags/
  {"tags": [{"name": "#クルーズの旅 2027", "slug": "event-cruise-2027", "group_id": "<social_groups.id>"}]}
  ```

  Make it public again while nothing uses it: `PUT /ghost/api/admin/tags/<id>/` with `{"tags": [{"group_id": null}]}`.

## Recommended reading order



1. [README.md](./README.md)
2. [API_REFERENCE.md](./API_REFERENCE.md)
3. [summary-2026-02-18.md](./summary-2026-02-18.md)
4. [CUSTOM.md](./CUSTOM.md)
5. [LEGACY_NOTES.md](./LEGACY_NOTES.md)

## Notes

- For permission object names, use the matching permission migration as the source of truth.
- If a permission object is not listed above, treat it as not yet confirmed from migration files.
- Keep this file aligned with:
  - `custom-routes.js`
  - `api/endpoints/index.js`
