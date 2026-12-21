# Plan: projectメンバー共有チャット履歴のGhost APIと認可

- plan_id: `plan-project-shared-chat-history-ghost`
- requirement_id: `interview-47ff0692-4fce-46c9-8bbe-6ec8262182aa`
- status: `approved`
- review: `approved`
- approval_basis: user accepted on 2026-12-21 after the cross-review round limit; docs PR [#210](https://github.com/aidabo/Ghost/pull/210) is merged

## 概要図

### 1. 対象範囲（front plan との分担）

```mermaid
flowchart LR
  subgraph Front["aidabo/jibunsee-react（別plan: front）"]
    W["/social-ai/projects/[id] 作業台<br/>PC: 一覧・チャット・成果物 / 携帯: chat-first"]
  end
  subgraph Ghost["aidabo/Ghost（本plan）"]
    API["social-ai-chats API<br/>project_id scope"]
    AUTH["project 閲覧権限の認可<br/>既存 assertRowAccess と同等"]
    DB[("social_ai_conversations<br/>social_ai_messages")]
  end
  W --> API --> AUTH --> DB
```

### 2. 共有履歴の認可シーケンス

```mermaid
sequenceDiagram
  actor M as projectを開ける人
  participant W as Project workbench
  participant API as Ghost chat API
  participant P as social_ai_projects / group / staff-scope
  participant DB as conversations / messages
  M->>W: projectを開く
  W->>API: 会話一覧取得 project_id
  API->>P: project閲覧権限の確認（既存 project API と同じ判定）
  alt projectを開ける人（既存の閲覧権限あり）
    API->>DB: project_idの会話を取得
    DB-->>API: 共有履歴
    API-->>W: 一覧・履歴
    M->>W: メッセージ送信
    W->>API: 追加 project_id
    API->>DB: 共有メッセージ保存
  else 権限なし / projectなし / 別projectのconversation
    API-->>W: 403（権限なし）/ 404（存在しない・別project）
  end
```

### 3. データとmigration

```mermaid
flowchart TD
  subgraph Existing["既存会話（互換維持）"]
    UCONV["user-scoped conversation"]
    GCONV["group-scoped conversation"]
  end
  subgraph New["project共有スコープ（追加）"]
    PCONV["project-scoped conversation<br/>project_idで分離"]
    PMSG["shared messages"]
    PCONV --> PMSG
  end
  PRJ["social_ai_projects"] --> PCONV
  PRJ -.->|members CRUD 専用・認可には使わない| MEM["social_ai_project_members<br/>(viewer / editor)"]
  PRJ --> AUTH["認可判定<br/>既存 project 閲覧権限と一致<br/>admin / group / owner / newsroom / integration"]
  AUTH --> PCONV
  USR["users"] -.->|conversations.user_id と messages.user_id の cascadeDelete を見直し、共有履歴は残す| PCONV
  USR -.-> PMSG
  GCONV -.->|group_idのみの既存会話はproject一覧に混ぜない| PCONV
  MG[("migration / backfill<br/>既存データを誤所属させない")] --> PCONV
```

### 4. 同時送信時の扱い

```mermaid
sequenceDiagram
  actor A as Member A
  actor B as Member B
  participant API as Ghost chat API
  participant DB as social_ai_messages（append-only）
  A->>API: add turn A（client_message_id）
  B->>API: add turn B（client_message_id）
  API->>DB: append turn A（server order）
  API->>DB: append turn B（server order）
  API-->>A: saved_message_ids
  API-->>B: saved_message_ids
  Note over A,B: 次回read/ポーリングで双方の履歴をIDで重複排除して表示
```


## 目的

本planの対象はGhost側のproject共有チャット履歴API・認可・migrationのみで、画面側はfront計画で扱う。project作業台で同一projectを開ける人（既存の project 閲覧権限を持つ人）が会話履歴を共有・継続できるよう、Ghostにproject-scoped chat API・model・migration・認可とテストを追加する。

## 認可と削除の決まり

### 誰が共有履歴を使えるか（既存の project 閲覧権限に合わせる）

「project を開ける人」= 既存の project API（`social-ai-projects.js` の `assertRowAccess` / `social-ai-project-links.js` の `assertProjectAccess`）で project を読める人とし、共有チャットの会話一覧・履歴の読取・メッセージ追加はこの判定に一致させる。

- integration caller（サーバー間）: 許可
- system admin（Owner / Administrator / Admin）: すべての project を許可
- Super Editor / newsroom 読者（staff-scope の `canReadRowAsNoGroupReader` / `canReadPublishedProject`）: newsroom（group_id なし / public group）の project を許可（既存の project 閲覧と同じ範囲）
- group-scoped project（group_id あり）: `SocialGroup.canAccessGroup(group, user, 'read')` が許可する人（有効な group メンバー等）
- user-scoped project（group_id なし）: `project.user_id` が本人のとき許可
- 上記に当たらない人（staff であってもその project を読めない人を含む）: 拒否

`social_ai_project_members` は既存の project 閲覧では参照されておらず、members の CRUD 専用（`role` は `viewer` / `editor` の 2 種類）。本planでは認可に使わず、role による読み書きの区別も設けない（project を開ける人は全員メッセージを追加できる。要件「プロジェクト作業台はプロジェクトを開ける人なら誰でも使える。複雑にしない」に合わせる）。将来 project の閲覧権限が変わった場合は、それに追従する。会話のタイトル変更・ピン・削除は、既存の user/group conversation と同じく作成者（`conversation.user_id`）・admin・integration に限る。

### ステータスコード（既存 API に合わせて統一）

- 存在しない project_id / conversation_id: 404（NotFound）
- project は存在するが閲覧権限がない（操作権限がない場合も含む）: 403（NoPermission）
- 別 project の conversation_id を指定した取得・追加・更新・削除: その project に属する conversation が無いものとして 404（他 project の会話の存在を漏らさない）

### ユーザー削除時の cascade

既存 schema には `social_ai_conversations.user_id`（`schema.js` の social_ai_conversations）と `social_ai_messages.user_id`（`schema.js` の social_ai_messages）の 2 つの `cascadeDelete` がある。

- 決定: project 共有の会話・メッセージは project に属する履歴として扱い、作成者・発言者のユーザー削除では消さない（conversation を消すと他のメンバーの履歴も消え、message を消すとその人の発言だけ抜けるため）。
- 実装方針: `social_ai_conversations.project_id` を追加（`social_ai_projects.id` 参照、project 削除時は cascadeDelete）。project 共有の会話・メッセージの作成者/発言者参照は、ユーザー削除時に NULL になる `setNullDelete`（nullable）にする（例: `social_ai_messages.user_id` の nullable 化と `setNullDelete`、共有会話の作成者は `created_by` 等の別参照）。既存の user-scoped / group-scoped 会話は従来どおりユーザー削除で消える挙動を保つ（非 project の会話は migration / 削除処理で従来と同じ結果になることをテストで固定する）。project を削除したときは、その project の conversation と message が cascade で消える。

## 完了条件

- project_id単位で会話一覧・読取・追加が分離され、project を開ける人（既存の project 閲覧権限を持つ人: group member / owner / system admin / newsroom の Super Editor 等、`assertRowAccess` と同等）が履歴を共有できる
- 既存の project 閲覧権限を持たない人（staff であっても権限がなければ含む）はconversation/messagesにアクセスできず、存在しない project・別 project の conversation_id を指定した取得・更新は 403（権限なし）/ 404（存在しない・別 project）で拒否される
- 認可は既存の project 閲覧権限（`assertRowAccess` / `assertProjectAccess`）と一致し、`social_ai_project_members` と role（`viewer` / `editor`）は認可に使わない。group member だが project_members にいない人、viewer、editor、system admin、Super Editor（newsroom）、integration、別 project の各ケースの許可・拒否をテストする
- project 共有履歴は作成者・発言者のユーザー削除で消えず（conversations.user_id / messages.user_id の 2 つの cascadeDelete を見直す）、project 削除時は消える。既存の user-scoped / group-scoped 会話は従来どおりユーザー削除で消える
- 既存のuser-scoped/group-scoped conversation、integration caller、admin権限の挙動を壊さず、group_idだけを持つ既存会話がproject一覧に混ざらず、migration/backfillは既存データを誤所属させない
- API/model/migrationのテストで同一project共有、project間分離、権限拒否、既存会話の互換を検証する
- Ghost main worktreeの未追跡/既存変更を保持し、作業は専用worktreeで行う
- 実装PRは作者以外のcross-reviewとテストを通過し、人がmergeする
- 同じprojectを開ける複数人が同時にaddしても、両方のメッセージが欠落・重複なく保存され、サーバーが定めた安定順序で一覧できる
- client_message_id等の冪等キーで同じメッセージの二重保存を防ぎ、同一conversationの同時新規作成でも重複やエラーにならない扱いが定義されている
- 同時add・同一時刻add・二重送信・同一conversation同時作成をmigration/API/modelのテストで検証する
