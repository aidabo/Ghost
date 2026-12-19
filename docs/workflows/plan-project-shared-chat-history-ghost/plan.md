# Plan: projectメンバー共有チャット履歴のGhost APIと認可

- plan_id: `plan-project-shared-chat-history-ghost`
- requirement_id: `interview-47ff0692-4fce-46c9-8bbe-6ec8262182aa`
- status: `draft`
- review: `pending`

## 概要図

### 1. 対象範囲（front plan との分担）

```mermaid
flowchart LR
  subgraph Front["aidabo/jibunsee-react（別plan: front）"]
    W["/social-ai/projects/[id] 作業台<br/>PC: 一覧・チャット・成果物 / 携帯: chat-first"]
  end
  subgraph Ghost["aidabo/Ghost（本plan）"]
    API["social-ai-chats API<br/>project_id scope"]
    AUTH["project membership 認可"]
    DB[("social_ai_conversations<br/>social_ai_messages")]
  end
  W --> API --> AUTH --> DB
```

### 2. 共有履歴の認可シーケンス

```mermaid
sequenceDiagram
  actor M as project member
  participant W as Project workbench
  participant API as Ghost chat API
  participant P as social_ai_projects / members
  participant DB as conversations / messages
  M->>W: projectを開く
  W->>API: 会話一覧取得 project_id
  API->>P: membership確認
  alt 許可されたmember
    API->>DB: project_idの会話を取得
    DB-->>API: 共有履歴
    API-->>W: 一覧・履歴
    M->>W: メッセージ送信
    W->>API: 追加 project_id
    API->>DB: 共有メッセージ保存
  else 非member（staff含む）/ 別project
    API-->>W: 403または404（実装計画で統一）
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
  PRJ["social_ai_projects"] --> MEM["social_ai_project_members"]
  PRJ --> PCONV
  MEM --> AUTH["認可判定<br/>owner / member / 非member / staff"]
  AUTH --> PCONV
  USR["users"] -.->|cascadeDeleteの影響は設計時に確認| PCONV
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

本planの対象はGhost側のproject共有チャット履歴API・認可・migrationのみで、画面側はfront計画で扱う。project作業台で同一projectを開ける全メンバーが会話履歴を共有・継続できるよう、Ghostにproject-scoped chat API・model・migration・認可とテストを追加する。

## 完了条件

- project_id単位で会話一覧・読取・追加が分離され、同じprojectの許可された全memberが履歴を共有できる
- project member以外（staffを含む）はconversation/messagesにアクセスできず、別projectのconversation_idを指定した取得・更新は403/404で拒否される
- 既存のuser-scoped/group-scoped conversation、integration caller、admin権限の挙動を壊さず、group_idだけを持つ既存会話がproject一覧に混ざらず、migration/backfillは既存データを誤所属させない
- API/model/migrationのテストで同一project共有、project間分離、権限拒否、既存会話の互換を検証する
- Ghost main worktreeの未追跡/既存変更を保持し、作業は専用worktreeで行う
- 実装PRは作者以外のcross-reviewとテストを通過し、人がmergeする
- 同じprojectの複数memberが同時にaddしても、両方のメッセージが欠落・重複なく保存され、サーバーが定めた安定順序で一覧できる
- client_message_id等の冪等キーで同じメッセージの二重保存を防ぎ、同一conversationの同時新規作成でも重複やエラーにならない扱いが定義されている
- 同時add・同一時刻add・二重送信・同一conversation同時作成をmigration/API/modelのテストで検証する
