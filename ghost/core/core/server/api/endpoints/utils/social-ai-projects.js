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

// 固定のシステム project（領収書・花代）は、画面の一般利用者（Editor 等）が作ることもあるため、
// 呼び出し元が kind を指定しなくても既知の名前・説明の組だけで system と判定する。
// migration の backfill 条件と同じ組（変えるときは migration も見直す）。
const SYSTEM_PROJECT_SIGNATURES = [
    {name: '領収書', descriptionPrefix: '領収書の写真'},
    {name: '花代', descriptionPrefix: '花代（寄付）の封筒の写真'}
];

const inferSystemProjectKind = ({name, description, groupId} = {}) => {
    if (String(groupId || '').trim()) {
        return null;
    }
    const projectName = String(name || '').trim();
    const projectDescription = String(description || '').trim();
    const matched = SYSTEM_PROJECT_SIGNATURES.some((signature) => {
        return projectName === signature.name && projectDescription.startsWith(signature.descriptionPrefix);
    });
    return matched ? PROJECT_KIND.SYSTEM : null;
};

module.exports = {
    PROJECT_STATUS,
    PROJECT_KIND,
    PROJECT_KIND_VALUES,
    inferSystemProjectKind
};
