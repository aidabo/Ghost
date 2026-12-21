# Task plan

## スコープ図

```mermaid
flowchart LR
  T["project-shared-chat-history-ghost<br/>（本plan）"]
  F["front plan: project-workbench-frontend<br/>API merge後に実装"]
  C["既存 user/group chat API<br/>互換維持"]
  T -->|project-scoped API契約| F
  T -->|回帰させない| C
```

## project-shared-chat-history-ghost

- summary: projectメンバー共有チャット履歴のGhost APIと認可
- goal: 同一projectを開けるメンバーが、project内の会話履歴を共同で閲覧・継続できるproject-scoped chat contractを追加する。既存の個人/グループ会話と権限境界を維持する。同時利用ではappend-only・安定順序・冪等キー・同時新規作成の扱いを保証する。
- next_action: social_ai_conversations、social_ai_projects、既存の project 閲覧権限（assertRowAccess / assertProjectAccess）に合わせた認可、social-ai-chats APIを調査し、project_id scopeのmigration/API契約（append-only、安定順序、client_message_id等の冪等キー、同一conversation同時新規作成の扱い、users の cascadeDelete 2 箇所の見直し、既存データ互換）を設計・実装・検証する。既存Ghost checkoutの未追跡 ghost/core/content は変更しない。
- status: docs / idle / ready
