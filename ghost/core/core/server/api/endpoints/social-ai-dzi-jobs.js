// @ts-ignore
const crypto = require('crypto');
const tpl = require('@tryghost/tpl');
const errors = require('@tryghost/errors');
const logging = require('@tryghost/logging');
const models = require('../../models');
const staffScope = require('./utils/staff-scope');
const storage = require('../../adapters/storage');
const albumZoom = require('./utils/album-zoom');

const ALLOWED_INCLUDES = ['user', 'group'];

const messages = {
    userRequired: 'No login user authentication.',
    notFound: 'DZI job not found.',
    noPermission: 'You are not allowed to access this DZI job.',
    groupNotFound: 'Group not found.',
    invalidJobId: '`id` is required.',
    invalidTransition: 'The requested job transition is not allowed.',
    heldByOther: 'This DZI job is not held by this worker.',
    workerOnly: 'Only the deepzoom worker may claim or update DZI jobs.',
    albumSourceNotAllowed: 'album-pdf: sources are made by the album PDF job only.',
    albumJobBeingRemoved: 'This album zoom job is being removed.'
};

// 思い出アルバムの PDF から自動で作った DZI（album_id のある行。front docs/planning/memory-album-plan.md §13・PR 8）は、
// 人の手で作れない・見えない・触れない。integration の鍵（deepzoom worker・host）だけが扱う。
// - add: album_id を受けない・album-pdf: の source_path を断る（作るのは album ジョブの complete だけ。utils/album-zoom.js）
// - browse には出さない。read・取り消し・消す・公開・プロジェクトへのつなぎは、人には 404
// - claim は本文に album: true を付けた integration の worker にだけ渡す（古い worker は album-pdf: を読めない）。
//   removing（タイルを消す）の行も同じ worker に渡す。worker はタイルを消してから DELETE で行を消す
// - progress・complete・fail は下の worker の約束（ふつうの DZI も同じ）。removing の行は 409
// - DELETE は removing の行を claim した worker（本文の worker_id・claim_token。古い worker の ?worker_id=&claim_token= も受ける）だけ
const isAlbumRow = row => Boolean(row && (typeof row.get === 'function' ? row.get('album_id') : row.album_id));
const assertAlbumRowAccess = (frame, row) => {
    if (isAlbumRow(row) && !getCurrentIntegrationId(frame)) {
        throw new errors.NotFoundError({message: tpl(messages.notFound)});
    }
};
// DZI の worker の約束: claim・progress・complete・fail は integration（deepzoom worker）だけ。人のセッションは 403。
// DZI の worker の約束（progress・complete・fail と、アルバムの DZI の DELETE。ふつうの DZI もアルバムの DZI も同じ）:
// 通るのは integration の鍵で、claim した worker（worker id が行の claim_worker_id と同じ・claim の応答だけで渡した鍵 claim_token が同じ）で、
// lease（claim_expires_at）がまだ切れていないときだけ。worker id は推測できるので、鍵が本当の確かめ。行を読んだときに確かめ、UPDATE・DELETE の where にも同じ条件を入れる
// （その間に lease が切れて別の worker が取り直しても、古い worker は書けない）。合わなければ 409。
// progress は lease を延ばす（長い冊子でも途中で切れない）。状態は running のまま・持ち主も本文では変えない。
// ジョブ id を知る別の integration・人が、偽の pages で完了にできないように（Ghost #193 はアルバムの DZI だけだった）。
// 配る順: deepzoom worker（front #1288 以降。どのジョブにも worker_id と claim_token を送る）を先に、Ghost を後に。
const leaseSeconds = (payload) => {
    const seconds = Number(payload.claim_ttl_seconds) || 300;
    return Math.min(3600, Math.max(60, seconds));
};
const sqlTimeOf = date => date.toISOString().slice(0, 19).replace('T', ' ');
const timeMs = (value) => {
    if (!value) {
        return NaN;
    }
    return value instanceof Date ? value.getTime() : Date.parse(`${String(value).replace(' ', 'T')}Z`);
};
const leaseLive = (row, nowDate = new Date()) => timeMs(row.claim_expires_at) > nowDate.getTime();
const holderWhere = (workerId, token, nowSql) => function () {
    this.where('claim_worker_id', workerId).andWhere('claim_token', token).andWhere('claim_expires_at', '>', nowSql);
};
const holds = (row, workerId, token) => Boolean(workerId && token && row.claim_worker_id === workerId
    && typeof row.claim_token === 'string' && row.claim_token.length > 0 && row.claim_token === token && leaseLive(row));

/**
 * progress・complete・fail の前の確かめ（上の約束）。
 * 返すのは、どの DZI の UPDATE にも足す where の関数（status=running と、claim した worker・鍵・切れていない lease の条件）。
 */
const assertWorkerCanUpdate = (frame, row, payload = {}) => {
    assertAlbumRowAccess(frame, row);
    if (!getCurrentIntegrationId(frame)) {
        throw new errors.NoPermissionError({message: tpl(messages.workerOnly)});
    }
    if (row.status === albumZoom.REMOVING) {
        throw new errors.ConflictError({message: tpl(messages.albumJobBeingRemoved)});
    }
    const workerId = String(payload.worker_id || payload.claim_worker_id || '').trim();
    const token = String(payload.claim_token || '');
    if (row.status !== 'running' || !holds(row, workerId, token)) {
        throw new errors.ConflictError({message: tpl(messages.heldByOther)});
    }
    const now = sqlTimeOf(new Date());
    const where = function () {
        this.where('status', 'running').andWhere(holderWhere(workerId, token, now));
    };
    where.workerId = workerId;
    where.token = token;
    return where;
};
// 0 行（MySQL は値の変わらない行を数えないことがある）なら読み直し、まだ持っていれば通す
const assertUpdated = async (knex, row, changed, held) => {
    if (changed) {
        return;
    }
    const now = await knex(TABLE).where({id: row.id}).first();
    if (!now || now.status !== 'running' || !holds(now, held.workerId, held.token)) {
        throw new errors.ConflictError({message: tpl(messages.heldByOther)});
    }
};

// @ts-ignore
const getPayload = (frame) => frame.data?.socialaidzijobs?.[0] || {};
// @ts-ignore
const getActionPayload = (frame) => {
    const payload = getPayload(frame);
    return Object.keys(payload).length > 0 ? payload : (frame.data || {});
};

// @ts-ignore
const getCurrentUserId = frame => frame.options?.context?.user || null;
// @ts-ignore
const {getIntegrationId: getCurrentIntegrationId} = require('./utils/integration-context');
// @ts-ignore
const getRequestedUserId = (frame) => {
    const payload = getPayload(frame);
    return frame.options?.user_id || payload.user_id || frame.data?.user_id || null;
};
// @ts-ignore
const SocialAiDziJobModel = models.SocialAiDziJob;
// @ts-ignore
const TABLE = SocialAiDziJobModel?.prototype?.tableName || 'social_ai_dzi_jobs';

const nowMySql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

// @ts-ignore
const getJobId = (frame) => frame.options?.id || frame.data?.id || null;

// @ts-ignore
const serializeRow = (row) => ({
    id: row.id,
    job_id: row.id,
    user_id: row.user_id,
    group_id: row.group_id,
    status: row.status,
    progress: row.progress,
    source_path: row.source_path,
    source_name: row.source_name,
    publication_name: row.publication_name,
    edition: row.edition,
    medium_id: row.medium_id || null,
    face_id: row.face_id || null,
    published_at: row.published_at || null,
    pages: row.pages ? JSON.parse(row.pages) : [],
    preview_url: row.preview_url || null,
    is_public: Boolean(row.is_public),
    error: row.error || null,
    // アルバムの DZI は worker id を出さない（鍵 claim_token はどの行も出さない。claim の応答だけ）
    claim_worker_id: row.album_id ? null : (row.claim_worker_id || null),
    claim_expires_at: row.claim_expires_at || null,
    album_id: row.album_id || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    started_at: row.started_at || null,
    completed_at: row.completed_at || null
});

// @ts-ignore
const resolveTargetUserId = async (frame) => {
    const currentUserId = getCurrentUserId(frame);
    const currentIntegrationId = getCurrentIntegrationId(frame);
    const requestedUserId = getRequestedUserId(frame);

    if (!currentUserId && !currentIntegrationId) {
        throw new errors.NoPermissionError({
            message: tpl(messages.userRequired)
        });
    }

    if (currentIntegrationId) {
        return requestedUserId || null;
    }

    if (!requestedUserId || requestedUserId === currentUserId) {
        return currentUserId;
    }

    // Acting as another user is system admin only (Super Editor must not
    // borrow another user's group membership).
    const scope = await staffScope.getStaffScope(currentUserId);
    if (scope.isSystemAdmin) {
        return requestedUserId;
    }

    throw new errors.NoPermissionError({
        message: tpl(messages.noPermission)
    });
};

// @ts-ignore
const assertGroupAccess = async ({ frame, groupId, targetUserId, permission }) => {
    if (!groupId) {
        return;
    }

    const currentUserId = getCurrentUserId(frame);
    const scope = await staffScope.getStaffScope(currentUserId);
    // Super Editor: a public group needs no membership (read or write).
    if (scope.isSystemAdmin || staffScope.isNewsroomGroup(scope, groupId)) {
        return;
    }

    // @ts-ignore
    const group = await models.SocialGroup.findOne({ id: groupId });
    if (!group) {
        throw new errors.NotFoundError({
            message: tpl(messages.groupNotFound)
        });
    }

    // @ts-ignore
    const allowed = await models.SocialGroup.canAccessGroup(group, targetUserId, permission);
    if (!allowed) {
        throw new errors.NoPermissionError({
            message: tpl(messages.noPermission)
        });
    }
};

// @ts-ignore
const assertCanReadRow = async ({ frame, row }) => {
    assertAlbumRowAccess(frame, row);
    const currentUserId = getCurrentUserId(frame);
    const integrationId = getCurrentIntegrationId(frame);
    const scope = await staffScope.getStaffScope(currentUserId);

    if (integrationId || scope.isSystemAdmin || await canManageDziJobAsNewsroomEditor(scope, row)) {
        return;
    }

    const targetUserId = await resolveTargetUserId(frame);
    await assertGroupAccess({
        frame,
        groupId: row.group_id,
        targetUserId: targetUserId || currentUserId,
        permission: 'read'
    });

    if (row.user_id !== targetUserId && row.group_id === null) {
        throw new errors.NoPermissionError({
            message: tpl(messages.noPermission)
        });
    }
};

// Mutations (cancel / destroy / publish / unpublish / link/unlink project) are
// restricted to system admin, the job author (user_id), or a group owner/admin
// of the job's group — NOT every group member. Integration/host (worker) context
// bypasses. Single source of truth: SocialGroupMember.canEditGroupContent.
// Previously these used assertCanReadRow, so any group member could delete or
// publish a job they did not own.
const assertCanWriteRow = async ({ frame, row }) => {
    assertAlbumRowAccess(frame, row);
    const currentUserId = getCurrentUserId(frame);
    const integrationId = getCurrentIntegrationId(frame);
    if (integrationId) {
        return;
    }
    // Super Editor may mutate newsroom jobs (no group or a public group, no
    // non-newsroom project); others go through the author / system admin rule.
    const scope = await staffScope.getStaffScope(currentUserId);
    if (await canManageDziJobAsNewsroomEditor(scope, row)) {
        return;
    }
    const targetUserId = await resolveTargetUserId(frame);
    // @ts-ignore
    const allowed = await models.SocialGroupMember.canEditGroupContent({
        groupId: row.group_id,
        authorId: row.user_id,
        userId: targetUserId || currentUserId
    });
    if (!allowed) {
        throw new errors.NoPermissionError({
            message: tpl(messages.noPermission)
        });
    }
};

// DZI jobs have no project_id; they belong to projects through
// social_ai_dzi_job_projects. A Super Editor manages a DZI job (read and every
// user-facing write) when its own group is newsroom and none of its linked
// projects is in a non-public group.
const nonNewsroomLinkedJobs = (knex, scope) => {
    const query = knex('social_ai_dzi_job_projects as djp')
        .join('social_ai_projects as p', 'p.id', 'djp.project_id')
        .whereNotNull('p.group_id');
    if (scope.publicGroupIds?.length) {
        query.whereNotIn('p.group_id', scope.publicGroupIds);
    }
    return query;
};

const canManageDziJobAsNewsroomEditor = async (scope, job) => {
    if (!staffScope.canReadRowAsNoGroupReader(scope, job)) {
        return false;
    }
    const jobId = typeof job.get === 'function' ? job.get('id') : job.id;
    return !(await nonNewsroomLinkedJobs(models.Base.knex, scope).where('djp.dzi_job_id', jobId).first('djp.id'));
};

// Project side of a job <-> project link. Read: integration, system admin,
// Super Editor on a newsroom project, the owner, or a member of its group.
// Write: integration, else the project write rule (author / system admin via
// canEditGroupContent) — same as social-ai-projects edit.
const canReadProject = async (frame, project, scope) => {
    const currentUserId = getCurrentUserId(frame);
    if (getCurrentIntegrationId(frame) || staffScope.bypassesRowCheck(scope, project)) {
        return true;
    }
    if (!currentUserId) {
        return false;
    }
    if (project.group_id) {
        // @ts-ignore
        const group = await models.SocialGroup.findOne({id: project.group_id});
        // @ts-ignore
        return Boolean(group && await models.SocialGroup.canAccessGroup(group, currentUserId, 'read'));
    }
    return String(project.user_id || '') === String(currentUserId);
};

const assertCanWriteProject = async (frame, project) => {
    if (getCurrentIntegrationId(frame)) {
        return;
    }
    // System admin (legacy 'Admin' included, which canEditGroupContent does
    // not know); Super Editor manages newsroom projects of any owner.
    const scope = await staffScope.getStaffScope(getCurrentUserId(frame));
    if (scope.isSystemAdmin || staffScope.canManageAsNewsroomEditor(scope, project)) {
        return;
    }
    // @ts-ignore
    const allowed = await models.SocialGroupMember.canEditGroupContent({
        groupId: project.group_id,
        authorId: project.user_id,
        userId: getCurrentUserId(frame)
    });
    if (!allowed) {
        throw new errors.NoPermissionError({message: tpl(messages.noPermission)});
    }
};

// Linked projects of a job, limited to the ones the caller may read (a job can
// be linked to projects in groups the caller is not a member of).
const listReadableLinkedProjects = async (frame, knex, jobId) => {
    const scope = await staffScope.getStaffScope(getCurrentUserId(frame));
    const rows = await knex('social_ai_dzi_job_projects as djp')
        .join('social_ai_projects as p', 'p.id', 'djp.project_id')
        .where('djp.dzi_job_id', jobId)
        .select('djp.project_id as id', 'p.name as name', 'djp.created_at as linked_at', 'p.user_id as user_id', 'p.group_id as group_id')
        .orderBy('djp.created_at', 'asc');
    const data = [];
    for (const row of rows) {
        if (await canReadProject(frame, row, scope)) {
            data.push({id: row.id, name: row.name, linked_at: row.linked_at});
        }
    }
    return {data, meta: {}};
};

// @ts-ignore
const loadModelOrThrow = async (id) => {
    if (!id) {
        throw new errors.ValidationError({
            message: tpl(messages.invalidJobId)
        });
    }

    // @ts-ignore
    const model = await SocialAiDziJobModel.findOne({ id });
    if (!model) {
        throw new errors.NotFoundError({
            message: tpl(messages.notFound)
        });
    }

    return model;
};

// @ts-ignore
const loadRowOrThrow = async (knex, id) => {
    if (!id) {
        throw new errors.ValidationError({
            message: tpl(messages.invalidJobId)
        });
    }

    const row = await knex(TABLE).where({ id }).first();
    if (!row) {
        throw new errors.NotFoundError({
            message: tpl(messages.notFound)
        });
    }

    return row;
};

// Stamp computed `can_edit` on each returned job so the frontend shows/hides
// mutation controls (backend single source of truth). Mirrors the write gate.
const attachCanEdit = async (entryOrCollection, userId, scope) => {
    let list = [];
    const src = (entryOrCollection && entryOrCollection.data !== undefined) ? entryOrCollection.data : entryOrCollection;
    if (Array.isArray(src)) {
        list = src;
    } else if (src && Array.isArray(src.models)) {
        list = src.models;
    } else if (src && typeof src.get === 'function') {
        list = [src];
    }
    for (const m of list) {
        if (!m || typeof m.get !== 'function') {
            continue;
        }
        const canEdit = scope.isSystemAdmin || await canManageDziJobAsNewsroomEditor(scope, m) || await models.SocialGroupMember.canEditGroupContent({
            groupId: m.get('group_id'),
            authorId: m.get('user_id'),
            userId
        });
        m.set('can_edit', canEdit);
    }
    return entryOrCollection;
};

/** @type {import('@tryghost/api-framework').Controller} */
const controller = {
    docName: 'socialaidzijobs',

    browse: {
        headers: {
            cacheInvalidate: false
        },
        options: [
            'group_id',
            'user_id',
            'status',
            'include',
            'filter',
            'fields',
            'collection',
            'formats',
            'limit',
            'order',
            'page',
            'debug'
        ],
        validation: {
            options: {
                include: ALLOWED_INCLUDES
            }
        },
        permissions: false,
        async query(frame) {
            const currentUserId = getCurrentUserId(frame);
            const targetUserId = await resolveTargetUserId(frame);
            // @ts-ignore
            const groupId = frame.options?.group_id || null;
            await assertGroupAccess({
                frame,
                groupId,
                targetUserId,
                permission: 'read'
            });

            // Scope non-admins to their own jobs; system admin sees all.
            const scope = await staffScope.getStaffScope(currentUserId);
            if (scope.isNoGroupReader) {
                // Super Editor: the requested (member or public) group, else
                // every newsroom job + its own. Composed into the NQL filter, which
                // findPage applies (the bare user_id/group_id options are not
                // permitted findPage options and never reach the query).
                const excludeIds = (await nonNewsroomLinkedJobs(models.Base.knex, scope).distinct('djp.dzi_job_id as id'))
                    .map(row => String(row.id));
                const clause = groupId
                    ? `group_id:${staffScope.nqlId(groupId, 'group_id')}`
                    : staffScope.newsroomOrOwnFilter(scope, currentUserId, 'user_id', {excludeIds});
                // @ts-ignore
                frame.options.filter = staffScope.andFilter(frame.options.filter, clause);
                if (groupId && excludeIds.length) {
                    // @ts-ignore
                    frame.options.filter = staffScope.andFilter(frame.options.filter, `id:-[${excludeIds.join(',')}]`);
                }
            } else if (!scope.isSystemAdmin && targetUserId) {
                // The checked group must reach the query (the bare group_id
                // option never does). Without group_id the listing is left as
                // it is today: the user_id option below is not applied by
                // findPage either (pre-existing, see report).
                if (groupId && !getCurrentIntegrationId(frame)) {
                    // @ts-ignore
                    frame.options.filter = staffScope.andFilter(frame.options.filter, `group_id:${staffScope.nqlId(groupId, 'group_id')}`);
                }
                // @ts-ignore
                frame.options.user_id = targetUserId;
            }

            // アルバムの DZI は一覧に出さない（だれの /jobs/deepzoom にも・Super Editor の newsroom にも）
            // @ts-ignore
            frame.options.filter = staffScope.andFilter(frame.options.filter, 'album_id:null');

            // @ts-ignore
            const result = await models.SocialAiDziJob.findPage({ ...frame.options, withRelated: ALLOWED_INCLUDES });
            await attachCanEdit(result, targetUserId || currentUserId, scope);
            return result;
        }
    },

    read: {
        headers: {
            cacheInvalidate: false
        },
        options: ['id'],
        validation: {
            options: {
                include: ALLOWED_INCLUDES
            }
        },
        permissions: false,
        async query(frame) {
            const targetUserId = await resolveTargetUserId(frame);
            // @ts-ignore
            const groupId = frame.options?.group_id || null;
            await assertGroupAccess({
                frame,
                groupId,
                targetUserId,
                permission: 'read'
            });
            // @ts-ignore
            const model = await loadModelOrThrow(frame.options.id);
            assertAlbumRowAccess(frame, model);
            // 鍵は claim の応答だけ。アルバムの DZI は worker id も出さない（モデルの toJSON と同じ。保存はしない）
            model.unset('claim_token');
            if (isAlbumRow(model)) {
                model.set('claim_worker_id', null);
            }
            return model;
        }
    },

    // @ts-ignore
    add: {
        statusCode: 201,
        headers: { cacheInvalidate: false },
        options: ['include', 'transacting'],
        data: [
            'id',
            'user_id',
            'group_id',
            'source_path',
            'source_name',
            'publication_name',
            'edition',
            'medium_id',
            'face_id',
            'published_at',
            'preview_url'
        ],
        permissions: false,
        async query(frame) {
            const payloadInput = getPayload(frame);
            const currentUserId = getCurrentUserId(frame);
            const integrationId = getCurrentIntegrationId(frame);
            const targetUserId = await resolveTargetUserId(frame);
            const groupId = String(frame.options?.group_id || payloadInput.group_id || '').trim() || null;
            // アルバムの PDF（公開しない bucket）を読む source は、album ジョブの complete だけが作る
            if (albumZoom.isAlbumSourcePath(payloadInput.source_path)) {
                throw new errors.ValidationError({message: tpl(messages.albumSourceNotAllowed)});
            }

            if (groupId) {
                await assertGroupAccess({
                    frame,
                    groupId,
                    targetUserId: targetUserId || currentUserId,
                    permission: 'write'
                });
            }

            if (!currentUserId && !integrationId) {
                throw new errors.NoPermissionError({
                    message: tpl(messages.userRequired)
                });
            }

            // Optional desk links + paper day. The UI sends '' when a field is
            // cleared — store NULL. Validate the date so a typo cannot reach
            // the dateTime column as an unparseable string.
            const mediumId = String(payloadInput.medium_id || '').trim() || null;
            const faceId = String(payloadInput.face_id || '').trim() || null;
            const publishedAtRaw = String(payloadInput.published_at || '').trim();
            let publishedAt = null;
            if (publishedAtRaw) {
                const parsed = new Date(publishedAtRaw);
                if (Number.isNaN(parsed.getTime())) {
                    throw new errors.ValidationError({message: 'published_at must be a valid date.'});
                }
                publishedAt = parsed.toISOString().slice(0, 19).replace('T', ' ');
            }

            // @ts-ignore
            const added = await models.SocialAiDziJob.add({
                ...payloadInput,
                // Publication is an explicit post-completion action. The
                // database column is NOT NULL, so never pass NULL on create.
                is_public: payloadInput.is_public ?? false,
                album_id: null,
                user_id: targetUserId || currentUserId,
                group_id: groupId,
                medium_id: mediumId,
                face_id: faceId,
                published_at: publishedAt
            }, frame.options);

            // Link this job's source-PDF and preview assets by stamping dzi_job_id
            // on them. This is done here (server-side, at job creation) — NOT via a
            // FK or the upload's finalize — because both assets are created BEFORE
            // the job row exists, and the preview (uploaded via images/upload) never
            // carries a job id at all. Match by storage_url, which is byte-identical
            // to source_path (the PDF) and preview_url (the preview). Best-effort:
            // a link failure must never fail job creation.
            try {
                const jobId = added?.id || payloadInput.id;
                const assetUrls = [payloadInput.source_path, payloadInput.preview_url]
                    .map(u => String(u || '').trim())
                    .filter(u => /^https?:\/\//i.test(u));
                // Only the job owner's own uploads are stamped: a known URL
                // must never pull someone else's asset into this job (destroy
                // would then delete it). Null-safe: an owner-less
                // (integration) job stamps owner-less assets, as before.
                const ownerId = targetUserId || currentUserId || null;
                if (jobId && assetUrls.length) {
                    await models.Base.knex('social_media_assets')
                        .whereIn('storage_url', assetUrls)
                        .where('user_id', ownerId)
                        .update({dzi_job_id: jobId});
                }
            } catch (err) {
                logging.warn(`[social-ai-dzi-jobs] asset link failed for job ${added?.id}: ${err?.message || err}`);
            }

            return added;
        }
    },

    // @ts-ignore
    cancel: {
        options: ['id'],
        permissions: false,
        async query(frame) {
            const knex = models.Base.knex;
            const currentUserId = getCurrentUserId(frame);
            // Load the RAW row (like progress/complete/fail), not the model's
            // toJSON — the model serialization strips `updated_by`, so the
            // fallback below would collapse to null and violate the NOT NULL
            // column for jobs whose user_id is also null.
            const row = await loadRowOrThrow(knex, getJobId(frame));
            await assertCanWriteRow({ frame, row });

            if (!['queued', 'running'].includes(row.status)) {
                throw new errors.ValidationError({
                    message: tpl(messages.invalidTransition)
                });
            }

            const now = nowMySql();
            await knex(TABLE)
                .where({ id: row.id })
                .update({
                    status: 'canceled',
                    updated_at: now,
                    // Mirror the claim/progress/complete handlers' fallback chain
                    // so an integration-context cancel (currentUserId null) still
                    // writes a non-null updated_by — the column is NOT NULL, and
                    // `currentUserId || row.user_id` alone throws when both are null.
                    updated_by: currentUserId || row.updated_by || row.user_id
                });

            return {
                ...serializeRow({
                    ...row,
                    status: 'canceled'
                })
            };
        }
    },

    // @ts-ignore
    destroy: {
        // 鍵は本文で受ける（URL はログに残りやすい）。#1288 の worker は query で送るので、query も受ける
        options: ['id', 'worker_id', 'claim_token'],
        permissions: false,
        async query(frame) {
            const knex = models.Base.knex;
            const row = await loadRowOrThrow(knex, getJobId(frame));
            await assertCanWriteRow({ frame, row });
            if (isAlbumRow(row)) {
                // アルバムの DZI（integration だけ。タイルは deepzoom worker が先に消した）。
                // 消せるのは removing の行を claim した worker だけ（本文の worker_id・claim_token、無ければ query）。
                // ギャラリーの行・ファイルは持たないので、行だけを消す
                const body = getActionPayload(frame);
                const workerId = String(body.worker_id || frame.options?.worker_id || '').trim();
                const token = String(body.claim_token || frame.options?.claim_token || '');
                const removed = row.status === albumZoom.REMOVING && holds(row, workerId, token)
                    ? await knex(TABLE).where({id: row.id, status: albumZoom.REMOVING}).andWhere(holderWhere(workerId, token, nowMySql())).del()
                    : 0;
                if (!removed) {
                    throw new errors.ConflictError({message: tpl(messages.heldByOther)});
                }
                return {...serializeRow({...row, status: 'deleted'})};
            }
            // A newsroom-rule Super Editor must not cascade into assets
            // outside the newsroom.
            const scope = await staffScope.getStaffScope(getCurrentUserId(frame));
            if (staffScope.actsAsNewsroomEditor(scope, row.user_id, getCurrentUserId(frame), getCurrentIntegrationId(frame))) {
                await staffScope.assertAssetsAreNewsroom(knex, scope, qb => qb.where('sma.dzi_job_id', row.id));
            }

            // Best-effort S3 cleanup of the gallery-bucket objects for this job.
            // The DZI TILES live in a different bucket and are removed by the host
            // DELETE route. S3 cleanup must not block the DB delete, so it is wrapped
            // and only logged on failure. Two objects to remove:
            //   (a) the source PDF (+ siblings) under gallery/deepzoom/{jobId}/
            //   (b) the page-1 preview image, which images/upload stored OUTSIDE the
            //       job folder (e.g. 2026/07/deepzoom-preview-N.jpg) — so it is found
            //       via the job's preview_url, not the folder listing.
            try {
                const mediaStore = storage.getStorage('media');
                const deleteKey = async (key) => {
                    const clean = String(key || '').replace(/^\/+/, '').trim();
                    if (!clean) {
                        return;
                    }
                    const parts = clean.split('/');
                    const name = parts.pop();
                    const dir = parts.join('/');
                    await mediaStore.delete(name, dir);
                };
                if (mediaStore && typeof mediaStore.delete === 'function') {
                    // (a) source PDF folder
                    if (typeof mediaStore.list === 'function') {
                        const root = mediaStore.pathPrefix || mediaStore.storagePath || '';
                        const prefix = [root, 'gallery', 'deepzoom', row.id]
                            .filter(Boolean)
                            .join('/')
                            .replace(/\/+/g, '/');
                        let cursor = null;
                        do {
                            const listed = await mediaStore.list({prefix, limit: 1000, continuationToken: cursor});
                            const items = Array.isArray(listed?.items) ? listed.items : [];
                            for (const item of items) {
                                await deleteKey(item.key || item.path);
                            }
                            cursor = listed?.nextCursor || null;
                        } while (cursor);
                    }
                    // (b) preview image (outside the job folder) — only when the
                    // job owner uploaded it: preview_url is caller-supplied and
                    // may name someone else's file.
                    if (row.preview_url && typeof mediaStore.urlToPath === 'function') {
                        const ownPreview = await knex('social_media_assets')
                            .where({storage_url: row.preview_url, user_id: row.user_id})
                            .first('id');
                        if (ownPreview) {
                            await deleteKey(mediaStore.urlToPath(row.preview_url));
                        }
                    }
                }
            } catch (err) {
                logging.warn(`[social-ai-dzi-jobs] gallery S3 cleanup failed for job ${row.id}: ${err?.message || err}`);
            }

            // Remove this job's asset row(s). dzi_job_id is a plain link (no ON DELETE
            // CASCADE — see the drop-fk migration), so delete explicitly. Match the
            // dzi_job_id link (both PDF + preview, stamped at job creation) AND, as a
            // fallback for rows created before that linking existed, the source PDF by
            // its storage_key path and the preview by its storage_url.
            // Rows matched by link or preview URL are deleted only when the job
            // owner uploaded them (null-safe: an owner-less integration job
            // cleans owner-less rows); rows under the job's own folder always.
            try {
                const q = knex('social_media_assets')
                    .whereRaw('storage_key LIKE ?', [`%gallery/deepzoom/${row.id}/%`])
                    .orWhere(function () {
                        this.where('user_id', row.user_id).where(function () {
                            this.where('dzi_job_id', row.id);
                            if (row.preview_url) {
                                this.orWhere('storage_url', row.preview_url);
                            }
                        });
                    });
                await q.del();
            } catch (err) {
                logging.warn(`[social-ai-dzi-jobs] asset row cleanup failed for job ${row.id}: ${err?.message || err}`);
            }

            await knex(TABLE).where({id: row.id}).del();

            return {
                ...serializeRow({
                    ...row,
                    status: 'deleted'
                })
            };
        }
    },

    // @ts-ignore
    claim: {
        permissions: false,
        async query(frame) {
            // claim は integration（deepzoom worker）だけ。進める・終える（progress・complete・fail）が integration だけなので、
            // 人のセッションが取ると running のまま lease が切れるまで止まる
            if (!getCurrentIntegrationId(frame)) {
                throw new errors.NoPermissionError({message: tpl(messages.workerOnly)});
            }
            const knex = models.Base.knex;
            const payloadInput = getActionPayload(frame);
            // @ts-ignore
            const workerId = payloadInput.worker_id || frame.options?.worker_id || 'runner';
            const claimTtlSeconds = Number(payloadInput.claim_ttl_seconds || 300);
            // アルバムの DZI（と removing）は、album: true と言った integration の worker にだけ渡す
            const albumWorker = [true, 'true', 1, '1'].includes(payloadInput.album);
            const nowDate = new Date();
            const expiresAt = new Date(nowDate.getTime() + claimTtlSeconds * 1000);
            const now = nowMySql();
            const claimExpiresAt = expiresAt.toISOString().slice(0, 19).replace('T', ' ');
            const claimToken = crypto.randomUUID();

            const leaseFree = function () {
                this.whereNull('claim_expires_at').orWhere('claim_expires_at', '<', now);
            };
            const query = knex(TABLE)
                .where(function () {
                    this.where('status', 'queued').orWhere(function () {
                        this.where('status', 'running').andWhere('claim_expires_at', '<', now);
                    });
                    if (albumWorker) {
                        this.orWhere('status', albumZoom.REMOVING);
                    }
                })
                .andWhere(leaseFree);
            if (!albumWorker) {
                query.whereNull('album_id');
            }
            const row = await query.orderBy('updated_at', 'asc').first();

            if (!row) {
                return [];
            }

            // removing の行は状態を変えない（worker がタイルを消してから行を消す。消せなければ lease が切れて取り直す）
            const removing = row.status === albumZoom.REMOVING;
            const changed = await knex(TABLE)
                .where({ id: row.id, status: row.status })
                .andWhere(leaseFree)
                .update({
                    status: removing ? albumZoom.REMOVING : 'running',
                    claim_worker_id: workerId,
                    claim_token: claimToken,
                    claim_expires_at: claimExpiresAt,
                    started_at: removing ? row.started_at : (row.started_at || now),
                    updated_at: now,
                    updated_by: row.updated_by || row.user_id
                });
            if (!changed) {
                // 同じ時に別の worker が取った
                return [];
            }

            const claimed = await loadRowOrThrow(knex, row.id);
            // 鍵はこの応答だけで渡す（progress・complete・fail・DELETE で送り返す）
            return {...serializeRow(claimed), claim_token: claimToken};
        }
    },

    // @ts-ignore
    progress: {
        options: ['id'],
        permissions: false,
        async query(frame) {
            const knex = models.Base.knex;
            const payloadInput = getActionPayload(frame);
            // @ts-ignore
            const row = await loadRowOrThrow(knex, getJobId(frame));
            const held = assertWorkerCanUpdate(frame, row, payloadInput);
            const now = nowMySql();
            const changed = await knex(TABLE)
                .where({ id: row.id }).andWhere(held)
                .update({
                    progress: Number(payloadInput.progress ?? row.progress),
                    // running のまま（removing・completed などに変えさせない。終えるのは complete・fail）
                    status: 'running',
                    error: payloadInput.error ?? row.error,
                    preview_url: payloadInput.preview_url ?? row.preview_url,
                    // Deep Zoom reports completed pages incrementally so the UI can
                    // show "X of Y pages" during processing. Only persist when the
                    // worker sends them (additive; older callers are unaffected).
                    pages: payloadInput.pages
                        ? JSON.stringify(payloadInput.pages)
                        : row.pages,
                    // claim した worker のまま（本文で持ち主を変えさせない）
                    claim_worker_id: row.claim_worker_id,
                    // Ghost が lease を延ばす（worker の時計に頼らない）
                    claim_expires_at: sqlTimeOf(new Date(Date.now() + leaseSeconds(payloadInput) * 1000)),
                    updated_at: now,
                    updated_by: row.updated_by || row.user_id
                });
            await assertUpdated(knex, row, changed, held);

            const next = await loadRowOrThrow(knex, row.id);
            return serializeRow(next);
        }
    },

    // @ts-ignore
    complete: {
        options: ['id'],
        permissions: false,
        async query(frame) {
            const knex = models.Base.knex;
            const payloadInput = getActionPayload(frame);
            // @ts-ignore
            const row = await loadRowOrThrow(knex, getJobId(frame));
            const held = assertWorkerCanUpdate(frame, row, payloadInput);
            const now = nowMySql();
            const changed = await knex(TABLE)
                .where({ id: row.id }).andWhere(held)
                .update({
                    status: 'completed',
                    progress: 100,
                    pages: payloadInput.pages
                        ? JSON.stringify(payloadInput.pages)
                        : row.pages,
                    completed_at: now,
                    claim_worker_id: null,
                    claim_token: null,
                    claim_expires_at: null,
                    updated_at: now,
                    updated_by: row.updated_by || row.user_id
                });
            await assertUpdated(knex, row, changed, held);

            const next = await loadRowOrThrow(knex, row.id);
            return serializeRow(next);
        }
    },

    // @ts-ignore
    publish: {
        options: ['id'],
        permissions: false,
        async query(frame) {
            const knex = models.Base.knex;
            const row = await loadRowOrThrow(knex, getJobId(frame));
            await assertCanWriteRow({frame, row});
            // アルバムの DZI は公開の viewer に出さない（見られる人はアルバムの権限で決まる）
            if (row.status !== 'completed' || isAlbumRow(row)) {
                throw new errors.ValidationError({message: tpl(messages.invalidTransition)});
            }
            const now = nowMySql();
            // posts semantics (models/post.js): publishing stamps published_at
            // only when it is still unset — a backdated date survives, and
            // unpublish keeps whatever is stored.
            const update = {is_public: true, updated_at: now, updated_by: row.updated_by || row.user_id};
            if (!row.published_at) {
                update.published_at = now;
            }
            await knex(TABLE).where({id: row.id}).update(update);
            return serializeRow(await loadRowOrThrow(knex, row.id));
        }
    },

    // @ts-ignore
    unpublish: {
        options: ['id'],
        permissions: false,
        async query(frame) {
            const knex = models.Base.knex;
            const row = await loadRowOrThrow(knex, getJobId(frame));
            await assertCanWriteRow({frame, row});
            const now = nowMySql();
            await knex(TABLE).where({id: row.id}).update({is_public: false, updated_at: now, updated_by: row.updated_by || row.user_id});
            return serializeRow(await loadRowOrThrow(knex, row.id));
        }
    },

    // @ts-ignore
    fail: {
        options: ['id'],
        permissions: false,
        async query(frame) {
            const knex = models.Base.knex;
            const payloadInput = getActionPayload(frame);
            // @ts-ignore
            const row = await loadRowOrThrow(knex, getJobId(frame));
            const held = assertWorkerCanUpdate(frame, row, payloadInput);
            const now = nowMySql();
            const changed = await knex(TABLE)
                .where({ id: row.id }).andWhere(held)
                .update({
                    status: 'failed',
                    progress: Number(payloadInput.progress ?? row.progress),
                    error: payloadInput.error || row.error,
                    claim_worker_id: null,
                    claim_token: null,
                    claim_expires_at: null,
                    updated_at: now,
                    updated_by: row.updated_by || row.user_id
                });
            await assertUpdated(knex, row, changed, held);

            const next = await loadRowOrThrow(knex, row.id);
            return serializeRow(next);
        }
    },

    // ─── Project association (many-to-many via social_ai_dzi_job_projects) ───

    // @ts-ignore
    listProjects: {
        options: ['id'],
        permissions: false,
        async query(frame) {
            const knex = models.Base.knex;
            const row = await loadRowOrThrow(knex, getJobId(frame));
            await assertCanReadRow({frame, row});
            return await listReadableLinkedProjects(frame, knex, row.id);
        }
    },

    // @ts-ignore
    linkProject: {
        options: ['id'],
        permissions: false,
        async query(frame) {
            const knex = models.Base.knex;
            const row = await loadRowOrThrow(knex, getJobId(frame));
            await assertCanWriteRow({frame, row});

            const payload = getActionPayload(frame);
            const projectId = String(payload.project_id || '').trim();
            if (!projectId) {
                throw new errors.ValidationError({message: 'project_id is required'});
            }

            const project = await knex('social_ai_projects').where({id: projectId}).first();
            if (!project) {
                throw new errors.NotFoundError({message: 'Project not found'});
            }
            // Linking puts this job into the project: needs write on the project.
            await assertCanWriteProject(frame, project);

            const exists = await knex('social_ai_dzi_job_projects')
                .where({dzi_job_id: row.id, project_id: projectId}).first();

            if (!exists) {
                const ts = Math.floor(Date.now() / 1000).toString(16).padStart(8, '0');
                // @ts-ignore
                const rand = require('crypto').randomBytes(8).toString('hex');
                const linkId = ts + rand;
                const now = nowMySql();
                await knex('social_ai_dzi_job_projects').insert({
                    id: linkId,
                    dzi_job_id: row.id,
                    project_id: projectId,
                    created_at: now
                });
            }

            return await listReadableLinkedProjects(frame, knex, row.id);
        }
    },

    // @ts-ignore
    unlinkProject: {
        options: ['id'],
        permissions: false,
        async query(frame) {
            const knex = models.Base.knex;
            const row = await loadRowOrThrow(knex, getJobId(frame));
            await assertCanWriteRow({frame, row});

            const payload = getActionPayload(frame);
            const projectId = String(payload.project_id || '').trim();
            if (!projectId) {
                throw new errors.ValidationError({message: 'project_id is required'});
            }
            // The project side must be readable (a vanished project can
            // always be unlinked).
            const project = await knex('social_ai_projects').where({id: projectId}).first();
            if (project && !(await canReadProject(frame, project, await staffScope.getStaffScope(getCurrentUserId(frame))))) {
                throw new errors.NoPermissionError({message: tpl(messages.noPermission)});
            }

            await knex('social_ai_dzi_job_projects')
                .where({dzi_job_id: row.id, project_id: projectId})
                .del();

            return await listReadableLinkedProjects(frame, knex, row.id);
        }
    },

    // @ts-ignore
    listByProject: {
        options: ['id'],
        permissions: false,
        async query(frame) {
            const knex = models.Base.knex;
            const projectId = String(frame.options.id || '').trim();
            if (!projectId) {
                throw new errors.ValidationError({message: 'project_id is required'});
            }
            const rows = await knex('social_ai_dzi_jobs as j')
                .join('social_ai_dzi_job_projects as djp', 'djp.dzi_job_id', 'j.id')
                .where('djp.project_id', projectId)
                .select('j.*', 'djp.created_at as linked_at')
                .orderBy('djp.created_at', 'desc');
            // 鍵は claim の応答だけ（行を丸ごと返すので外す）。アルバムの DZI は worker id も出さない（read と同じ）
            return {data: rows.map((row) => {
                const copy = {...row};
                delete copy.claim_token;
                if (copy.album_id) {
                    copy.claim_worker_id = null;
                }
                return copy;
            }), meta: {}};
        }
    }
};

module.exports = controller;
