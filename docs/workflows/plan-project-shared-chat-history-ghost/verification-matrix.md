# Verification matrix

| ID | Acceptance criterion | Test ID | Fixture | Expected result | Evidence path | Owner | Release gate |
|---|---|---|---|---|---|---|---|
| AC-01 | project_id単位で会話一覧・読取・追加が分離され、project を開ける人（既存の project 閲覧権限を持つ人: group member / owner / system admin / newsroom の Super Editor 等、`assertRowAccess` と同等）が履歴を共有できる | TBD | TBD | TBD | TBD | TBD | TBD |
| AC-02 | 既存の project 閲覧権限を持たない人（staff であっても権限がなければ含む）はconversation/messagesにアクセスできず、存在しない project・別 project の conversation_id を指定した取得・更新は 403（権限なし）/ 404（存在しない・別 project）で拒否される | TBD | TBD | TBD | TBD | TBD | TBD |
| AC-03 | 既存のuser-scoped/group-scoped conversation、integration caller、admin権限の挙動を壊さず、group_idだけを持つ既存会話がproject一覧に混ざらず、migration/backfillは既存データを誤所属させない | TBD | TBD | TBD | TBD | TBD | TBD |
| AC-04 | API/model/migrationのテストで同一project共有、project間分離、権限拒否、既存会話の互換を検証する | TBD | TBD | TBD | TBD | TBD | TBD |
| AC-05 | Ghost main worktreeの未追跡/既存変更を保持し、作業は専用worktreeで行う | TBD | TBD | TBD | TBD | TBD | TBD |
| AC-06 | 実装PRは作者以外のcross-reviewとテストを通過し、人がmergeする | TBD | TBD | TBD | TBD | TBD | TBD |
| AC-07 | 同じprojectを開ける複数人が同時にaddしても、両方のメッセージが欠落・重複なく保存され、サーバーが定めた安定順序で一覧できる | TBD | TBD | TBD | TBD | TBD | TBD |
| AC-08 | client_message_id等の冪等キーで同じメッセージの二重保存を防ぎ、同一conversationの同時新規作成でも重複やエラーにならない扱いが定義されている | TBD | TBD | TBD | TBD | TBD | TBD |
| AC-09 | 同時add・同一時刻add・二重送信・同一conversation同時作成をmigration/API/modelのテストで検証する | TBD | TBD | TBD | TBD | TBD | TBD |
| AC-10 | 認可は既存の project 閲覧権限（`assertRowAccess` / `assertProjectAccess`）と一致し、`social_ai_project_members` と role（`viewer` / `editor`）は認可に使わない。group member だが project_members にいない人、viewer、editor、system admin、Super Editor（newsroom）、integration、別 project の各ケースの許可・拒否をテストする | TBD | TBD | TBD | TBD | TBD | TBD |
| AC-11 | project 共有履歴は作成者・発言者のユーザー削除で消えず（conversations.user_id / messages.user_id の 2 つの cascadeDelete を見直す）、project 削除時は消える。既存の user-scoped / group-scoped 会話は従来どおりユーザー削除で消える | TBD | TBD | TBD | TBD | TBD | TBD |
