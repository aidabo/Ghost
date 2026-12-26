// Shared helpers for the generic project container (P1, plan §0-1/§2-2).
// The project `status` is a user-controlled PUBLICATION state — enum:
// draft | published — set from the project detail page / edit dialog. It is
// NOT derived from the jobs (review M2: the old derived draft/active/completed
// scheme was removed; job transitions no longer touch project status).

const PROJECT_STATUS = {
    DRAFT: 'draft',
    PUBLISHED: 'published'
};

// Project の内部区分。通常の一覧・選択肢に出るのは standard だけ。
// family_workspace: 家族の既定 workspace（bootstrap が作る default_group_id 付きの project）。
// legacy_destination: 旧 simple screen が自動作成した destination project（非表示・アーカイブ対象）。
// system: 領収書・花代など、特定の機能だけが使う固定 project。
const PROJECT_KIND = {
    STANDARD: 'standard',
    FAMILY_WORKSPACE: 'family_workspace',
    LEGACY_DESTINATION: 'legacy_destination',
    SYSTEM: 'system'
};

const PROJECT_KIND_VALUES = Object.values(PROJECT_KIND);

module.exports = {
    PROJECT_STATUS,
    PROJECT_KIND,
    PROJECT_KIND_VALUES
};
