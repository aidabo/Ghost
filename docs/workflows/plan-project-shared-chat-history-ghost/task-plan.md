# Task plan

## project-shared-chat-history-ghost

- summary: projectメンバー共有チャット履歴のGhost APIと認可
- goal: 同一projectを開けるメンバーが、project内の会話履歴を共同で閲覧・継続できるproject-scoped chat contractを追加する。既存の個人/グループ会話と権限境界を維持する。
- next_action: social_ai_conversations、social_ai_projects、project membership認可、social-ai-chats APIを調査し、project_id scopeのmigration/API契約と後方互換性を設計・実装・検証する。既存Ghost checkoutの未追跡 ghost/core/content は変更しない。
- status: docs / idle / ready
