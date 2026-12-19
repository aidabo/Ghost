# Plan: projectメンバー共有チャット履歴のGhost APIと認可

- plan_id: `plan-project-shared-chat-history-ghost`
- requirement_id: `interview-47ff0692-4fce-46c9-8bbe-6ec8262182aa`
- status: `draft`
- review: `pending`

## 目的

本planの対象はGhost側のproject共有チャット履歴API・認可・migrationのみで、画面側はfront計画で扱う。project作業台で同一projectを開ける全メンバーが会話履歴を共有・継続できるよう、Ghostにproject-scoped chat API・model・migration・認可とテストを追加する。

## 完了条件

- project_id単位で会話一覧・読取・追加が分離され、同じprojectの許可された全memberが履歴を共有できる
- project member以外（staffを含む）はconversation/messagesにアクセスできず、別projectのconversation_idを指定した取得・更新は403/404で拒否される
- 既存のuser-scoped/group-scoped conversation、integration caller、admin権限の挙動を壊さず、group_idだけを持つ既存会話がproject一覧に混ざらず、migration/backfillは既存データを誤所属させない
- API/model/migrationのテストで同一project共有、project間分離、権限拒否、既存会話の互換を検証する
- Ghost main worktreeの未追跡/既存変更を保持し、作業は専用worktreeで行う
- 実装PRは作者以外のcross-reviewとテストを通過し、人がmergeする
