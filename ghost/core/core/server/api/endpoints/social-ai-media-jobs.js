// @ts-ignore
const tpl = require('@tryghost/tpl');
const errors = require('@tryghost/errors');
const models = require('../../models');
const storage = require('../../adapters/storage');
const socialMediaAssets = require('./utils/social-media-assets');
const staffScope = require('./utils/staff-scope');
const budget = require('./utils/video-job-budget');
const avatarPayload = require('./utils/media-avatar-payload');
const {assertAssetsUsable, assertOwnVideo} = require('./utils/video-asset-access');
const settingsCache = require('../../../shared/settings-cache');
// @ts-ignore
const logging = require('@tryghost/logging');

const ALLOWED_INCLUDES = ['user', 'group'];

const messages = {
    userRequired: 'No login user authentication.',
    notFound: 'AI media job not found.',
    noPermission: 'You are not allowed to access this AI media job.',
    groupNotFound: 'Group not found.',
    invalidJobId: '`id` is required.',
    invalidTransition: 'The requested job transition is not allowed.',
    invalidCorrectedTranscript: '`corrected_transcript_json` must be valid JSON with a segments array.',
    invalidPriority: '`priority` must be a non-negative number.',
    avatarRetry: 'A media_avatar job is not retried: make a new one with base_job_id (it reuses what was made).',
    profileNotUsable: 'The presenter must be an active avatar profile with approved rights and an image.',
    baseJobNotUsable: 'base_job_id must be a media_avatar job you can read.'
};

// media_avatar (front repo docs/planning/video-i2v-plan.md §8.1, PR 6a-G):
// the cost is held in the tenant's monthly video budget (utils/video-job-budget.js),
// under the per-job cap of video jobs (VIDEO_JOB_MAX_COST_USD).
const currentCostMonth = () => budget.monthOf(new Date(), settingsCache.get('timezone'));

const costFields = row => (row.cost_month ? {
    cost_month: row.cost_month,
    cost_estimate_usd: budget.toUsd(row.cost_estimate_micros),
    cost_reserved_usd: budget.toUsd(row.cost_reserved_micros),
    cost_actual_usd: row.cost_actual_micros === null || row.cost_actual_micros === undefined
        ? null
        : budget.toUsd(row.cost_actual_micros)
} : {cost_month: null});

// Fields only the server or the runner may set: never taken from a create
// request (they would let a request write the shared monthly budget or skip
// the queue).
const PROTECTED_FIELDS = ['id', 'status', 'progress', 'cost_month', 'cost_estimate_micros', 'cost_reserved_micros', 'cost_actual_micros',
    'claim_worker_id', 'claim_expires_at', 'started_at', 'completed_at', 'canceled_at', 'retry_count', 'error_code', 'error_message',
    'artifacts_json', 'artifact_manifest_json', 'settings_json', 'created_at', 'created_by', 'updated_at', 'updated_by'];
const withoutProtected = (payload) => {
    const clean = {...payload};
    PROTECTED_FIELDS.forEach(field => delete clean[field]);
    return clean;
};

// The worker's real spend (`cost_usd`, USD) on complete / fail: only from a
// worker integration on a job a runner claimed (a staff session cannot write
// the shared budget). Never refused (what was paid was paid) and never lowered.
const actualPatch = (payloadInput, row, frame) => (payloadInput.cost_usd === undefined || payloadInput.cost_usd === null || !row.cost_month
    || !getCurrentIntegrationId(frame) || !row.claim_worker_id
    ? {}
    : {cost_actual_micros: Math.max(budget.parseUsd(payloadInput.cost_usd, 'cost_usd'), Number(row.cost_actual_micros || 0))});

// Written under the month lock, so no budget check of that month sums an
// older view (same as video jobs).
const withCostLock = (cost, row, write) => {
    if (cost.cost_actual_micros === undefined) {
        return write(models.Base.knex);
    }
    return models.Base.knex.transaction(async (trx) => {
        await budget.lockMonth(trx, row.cost_month);
        await write(trx);
    });
};

// The presenter's face: an active news avatar profile whose rights are
// approved and whose active version has an image (the same rule as the news
// presenter list), or a gallery photo the creator may use. The image URL is
// resolved here, never taken from the request.
const resolvePresenter = async ({knex, actor, validated}) => {
    if (validated.profileId) {
        const profile = await knex('social_ai_avatar_profiles').where({id: validated.profileId}).first();
        const version = profile && await knex('social_ai_avatar_profile_versions')
            .leftJoin('social_media_assets', 'social_ai_avatar_profile_versions.image_asset_id', 'social_media_assets.id')
            .where({'social_ai_avatar_profile_versions.profile_id': profile.id, 'social_ai_avatar_profile_versions.status': 'active'})
            .orderBy('social_ai_avatar_profile_versions.version', 'desc')
            .first('social_media_assets.storage_url as image_url');
        if (!profile || profile.status !== 'active' || profile.rights_status !== 'approved' || !version?.image_url) {
            throw new errors.ValidationError({message: tpl(messages.profileNotUsable), code: 'MEDIA_AVATAR_PROFILE_NOT_USABLE'});
        }
        return {
            image_url: version.image_url,
            display_name: profile.display_name,
            voice_name: profile.voice_name || null
        };
    }
    const [asset] = await assertAssetsUsable({
        knex,
        SocialGroup: models.SocialGroup,
        isSystemAdmin: isAdminUser
    }, actor, [validated.photoAssetId]);
    if (asset.asset_type && asset.asset_type !== 'image') {
        throw new errors.ValidationError({message: 'avatar.presenter.photo_asset_id must be an image.', code: 'MEDIA_AVATAR_INVALID_INPUT'});
    }
    return {image_url: asset.storage_url, display_name: null, voice_name: null};
};

// Transition (front repo video-i2v-plan.md §9.2): a front from before
// avatar.video_asset_id sends only file_url. Ghost does not trust the URL: it
// takes the creator's own video whose storage_url is that URL (the gallery
// lists storage_url as the item's url, and an upload returns it), and the
// caller still runs assertOwnVideo on it. Remove once every front sends the id.
const findOwnVideoByUrl = async ({knex, owner, url}) => {
    const value = String(url || '').trim();
    if (!value) {
        throw new errors.ValidationError({message: 'avatar.video_asset_id (the gallery id of your own video) is required (an older front may send file_url for now).', code: 'MEDIA_AVATAR_INVALID_INPUT'});
    }
    const row = owner && await knex('social_media_assets')
        .where({storage_url: value, user_id: owner, owner_scope: 'user'})
        .whereNull('group_id')
        .orderBy('created_at', 'desc')
        .first('id');
    if (!row) {
        // So a URL form the transition does not know (another host, a query)
        // shows up in the logs, not only as the user's 403. No URL is logged.
        logging.warn('[social-ai-media-jobs] media_avatar: file_url matched no own video of the creator (transition path)');
        throw new errors.NoPermissionError({message: 'Only a video you uploaded to your own area can be used.'});
    }
    return row.id;
};

// A remake reuses the voice and face clips of a job the creator can read
// (their own, or any for a system admin).
const assertBaseJob = async ({knex, actor, baseJobId}) => {
    if (!baseJobId) {
        return;
    }
    const base = await knex(TABLE).where({id: baseJobId}).first('id', 'job_type', 'user_id');
    if (!base || base.job_type !== avatarPayload.AVATAR_JOB_TYPE || (base.user_id !== actor && !(actor && await isAdminUser(actor)))) {
        throw new errors.ValidationError({message: tpl(messages.baseJobNotUsable), code: 'MEDIA_AVATAR_BASE_JOB_NOT_USABLE'});
    }
};

// @ts-ignore
const getPayload = (frame) => frame.data?.socialaimediajobs?.[0] || {};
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
const SocialAiMediaJobModel = models.SocialAiMediaJob;
// @ts-ignore
const TABLE = SocialAiMediaJobModel?.prototype?.tableName || 'social_ai_media_jobs';

// System admin (Owner / Administrator / Admin). Super Editor is not (it manages
// newsroom jobs through assertCanReadRow).
// @ts-ignore
const isAdminUser = async userId => (await staffScope.getStaffScope(userId)).isSystemAdmin;

const nowMySql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

const mediaAssetType = (mimeType, fileName) => {
    const mime = String(mimeType || '').toLowerCase();
    if (mime.startsWith('image/')) return 'image';
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';
    const name = String(fileName || '').toLowerCase();
    if (/\.(png|jpe?g|gif|webp|avif)$/.test(name)) return 'image';
    if (/\.(mp4|mov|webm|m4v|ogv)$/.test(name)) return 'video';
    if (/\.(mp3|wav|m4a|aac|flac)$/.test(name)) return 'audio';
    return 'file';
};

const registerProjectArtifacts = async (row, artifactManifest, artifacts) => {
    if (!row?.project_id) return;
    const items = Array.isArray(artifactManifest?.items) ? artifactManifest.items : [];
    const fallback = Array.isArray(artifacts) ? artifacts : [];
    const candidates = [...items, ...fallback].map(item => ({
        storageKey: item.storageKey || item.storage_key || null,
        storageUrl: item.storageUrl || item.storage_url || item.url || null,
        fileName: item.fileName || item.file_name || null,
        mimeType: item.mimeType || item.mime_type || null
    })).filter(item => item.storageUrl || item.storageKey);
    const seen = new Set();
    const store = storage.getStorage('media');
    for (const item of candidates) {
        const identity = String(item.storageKey || item.storageUrl || '').trim();
        if (!identity || seen.has(identity)) continue;
        seen.add(identity);
        await socialMediaAssets.upsertAsset({
            knex: models.Base.knex,
            store,
            url: String(item.storageUrl || item.storageKey).trim(),
            assetType: mediaAssetType(item.mimeType, item.fileName),
            originalFilename: item.fileName,
            jobId: row.id,
            projectId: row.project_id,
            userId: row.user_id || null,
            groupId: row.group_id || null,
            ownerScope: 'media_jobs'
        });
    }
};

// @ts-ignore
const getJobId = (frame) => frame.options?.id || frame.data?.id || null;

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

    const isAdmin = await isAdminUser(currentUserId);
    if (isAdmin) {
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
    const isAdmin = currentUserId ? await isAdminUser(currentUserId) : false;
    if (isAdmin) {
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
const formatJsonField = (value, fallback) => {
    if (!value) {
        return fallback;
    }

    if (typeof value === 'object') {
        return value;
    }

    try {
        return JSON.parse(value);
    } catch (err) {
        return fallback;
    }
};

// @ts-ignore
const toNullableString = (value) => {
    const normalized = String(value || '').trim();
    return normalized || null;
};

// @ts-ignore
const findArtifactByType = (artifacts, type) => {
    if (!Array.isArray(artifacts)) {
        return null;
    }
    return artifacts.find(artifact => String(artifact?.type || '').trim() === type) || null;
};

// @ts-ignore
const findManifestItem = (artifactManifest, type, fileName) => {
    const items = Array.isArray(artifactManifest?.items) ? artifactManifest.items : [];
    if (type) {
        // @ts-ignore
        const byType = items.find(item => String(item?.type || '').trim() === type);
        if (byType) {
            return byType;
        }
    }
    if (fileName) {
        // @ts-ignore
        return items.find(item => String(item?.fileName || '').trim() === fileName) || null;
    }
    return null;
};

// @ts-ignore
const mergeSettingsJson = (existingValue, patchValue) => {
    const existing = formatJsonField(existingValue, {});
    const patch = patchValue && typeof patchValue === 'object' ? patchValue : {};
    return JSON.stringify({
        ...existing,
        ...patch
    });
};

// @ts-ignore
const normalizeWritePayload = (payloadInput) => {
    const payload = { ...(payloadInput || {}) };
    if (payload.file_url && !payload.input_asset_url) {
        payload.input_asset_url = payload.file_url;
    }
    delete payload.file_url;
    return payload;
};

// @ts-ignore
const serializeRow = (row) => {
    const settings = formatJsonField(row.settings_json, {});
    const artifacts = formatJsonField(row.artifacts_json, []);
    const artifactManifest = formatJsonField(row.artifact_manifest_json, null);
    const transcriptArtifact = findArtifactByType(artifacts, 'transcript_json');
    const translatedTranscriptArtifact = findArtifactByType(artifacts, 'translated_transcript_json');
    const subtitleSrtArtifact = findArtifactByType(artifacts, 'subtitle_srt');
    const subtitleVttArtifact = findArtifactByType(artifacts, 'subtitle_vtt');
    const extractedAudioArtifact = findArtifactByType(artifacts, 'extracted_audio');
    const dubbedAudioArtifact = findArtifactByType(artifacts, 'dubbed_audio');
    const outputVideoArtifact = findArtifactByType(artifacts, 'output_video');
    const inputArtifact = findArtifactByType(artifacts, 'input');

    return {
        id: row.id,
        job_id: row.id,
        job_type: row.job_type,
        project_id: row.project_id || null,
        user_id: row.user_id,
        group_id: row.group_id,
        visibility: row.visibility,
        scope_type: row.scope_type,
        status: row.status,
        progress: row.progress,
        priority: row.priority,
        mode: row.mode,
        source_lang: row.source_lang,
        target_lang: row.target_lang,
        subtitle_lang: toNullableString(settings.subtitle_lang),
        stt_model: row.stt_model,
        translation_model: row.translation_model,
        tts_model: row.tts_model,
        tts_voice: row.tts_voice,
        tts_tone: row.tts_tone,
        subtitle_render: row.subtitle_render,
        output_playback_speed: row.output_playback_speed,
        dubbing_style: toNullableString(settings.dubbing_style),
        custom_translation_instruction: toNullableString(settings.custom_translation_instruction),
        reuse_previous_transcript: settings.reuse_previous_transcript === true,
        corrected_transcript_json: toNullableString(settings.corrected_transcript_json),
        corrected_transcript_updated_at: toNullableString(settings.corrected_transcript_updated_at),
        reused_transcript_from_job_id: toNullableString(settings.reused_transcript_from_job_id),
        original_audio_volume:
            typeof settings.original_audio_volume === 'number' ? settings.original_audio_volume : null,
        dubbed_audio_volume:
            typeof settings.dubbed_audio_volume === 'number' ? settings.dubbed_audio_volume : null,
        input_asset_url: row.input_asset_url,
        input_file_name: row.input_file_name,
        input_duration_ms: findManifestItem(artifactManifest, 'input', row.input_file_name || 'input')?.durationMs || null,
        extracted_audio_duration_ms: extractedAudioArtifact?.durationMs || findManifestItem(artifactManifest, 'extracted_audio', 'audio.wav')?.durationMs || null,
        dubbed_audio_duration_ms: dubbedAudioArtifact?.durationMs || findManifestItem(artifactManifest, 'dubbed_audio', 'dubbed-audio.mp3')?.durationMs || null,
        output_video_duration_ms: outputVideoArtifact?.durationMs || findManifestItem(artifactManifest, 'output_video', 'output-video.mp4')?.durationMs || null,
        transcript_url: toNullableString(transcriptArtifact?.url),
        translated_transcript_url: toNullableString(translatedTranscriptArtifact?.url),
        subtitle_srt_url: toNullableString(subtitleSrtArtifact?.url),
        subtitle_vtt_url: toNullableString(subtitleVttArtifact?.url),
        extracted_audio_url: toNullableString(extractedAudioArtifact?.url),
        dubbed_audio_url: toNullableString(dubbedAudioArtifact?.url),
        output_video_url: toNullableString(outputVideoArtifact?.url),
        input_url: toNullableString(inputArtifact?.url || row.input_asset_url),
        settings,
        avatar: row.job_type === avatarPayload.AVATAR_JOB_TYPE && settings.avatar && typeof settings.avatar === 'object'
            ? settings.avatar
            : null,
        ...costFields(row),
        artifacts,
        artifact_manifest: artifactManifest,
        error_code: row.error_code,
        error_message: row.error_message,
        claim_worker_id: row.claim_worker_id,
        claim_expires_at: row.claim_expires_at,
        retry_count: row.retry_count,
        started_at: row.started_at,
        completed_at: row.completed_at,
        canceled_at: row.canceled_at,
        created_at: row.created_at,
        updated_at: row.updated_at
    };
};

// Gate for edit / cancel / retry (despite the name). Super Editor manages jobs
// of newsroom projects, or project-less newsroom jobs.
// @ts-ignore
const assertCanReadRow = async ({ frame, row }) => {
    const currentUserId = getCurrentUserId(frame);
    const integrationId = getCurrentIntegrationId(frame);
    const scope = await staffScope.getStaffScope(currentUserId);

    if (integrationId || scope.isSystemAdmin || await staffScope.canManageJobAsNewsroomEditor(scope, row)) {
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

// @ts-ignore
const assertCanWriteGroup = async ({ frame, groupId, targetUserId }) => {
    await assertGroupAccess({
        frame,
        groupId,
        targetUserId,
        permission: 'write'
    });
};

// @ts-ignore
const loadModelForUpdateOrThrow = async (frame) => loadModelOrThrow(getJobId(frame));

// @ts-ignore
const loadRowForActionOrThrow = async (knex, frame) => loadRowOrThrow(knex, getJobId(frame));

// @ts-ignore
const loadModelOrThrow = async (id) => {
    if (!id) {
        throw new errors.ValidationError({
            message: tpl(messages.invalidJobId)
        });
    }

    // @ts-ignore
    const model = await SocialAiMediaJobModel.findOne({ id });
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

/** @type {import('@tryghost/api-framework').Controller} */
const controller = {
    docName: 'socialaimediajobs',

    browse: {
        headers: {
            cacheInvalidate: false
        },
        options: [
            'group_id',
            'user_id',
            'status',
            'job_type',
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
        permissions: true,
        async query(frame) {
            //logging.info('[social-ai-media-jobs] read: input frame snapshot', JSON.stringify(frame));
            const targetUserId = await resolveTargetUserId(frame);
            // @ts-ignore
            const groupId = frame.options?.group_id || null;
            await assertGroupAccess({
                frame,
                groupId,
                targetUserId,
                permission: 'read'
            });
            // The checked group must reach the query (the bare group_id option
            // is not a permitted findPage option). Without group_id the listing
            // stays as it is today (unscoped, pre-existing).
            const currentUserId = getCurrentUserId(frame);
            if (groupId && !getCurrentIntegrationId(frame) && !(currentUserId && await isAdminUser(currentUserId))) {
                // @ts-ignore
                frame.options.filter = staffScope.andFilter(frame.options.filter, `group_id:${staffScope.nqlId(groupId, 'group_id')}`);
            }
            // ?job_type=media_avatar lists one kind (the avatar dialog's history).
            // @ts-ignore
            const jobType = frame.options?.job_type;
            if (jobType) {
                if (!avatarPayload.JOB_TYPES.includes(jobType)) {
                    throw new errors.ValidationError({message: `job_type must be one of ${avatarPayload.JOB_TYPES.join(', ')}.`});
                }
                // @ts-ignore
                frame.options.filter = staffScope.andFilter(frame.options.filter, `job_type:${jobType}`);
            }
            // @ts-ignore
            return await models.SocialAiMediaJob.findPage({ ...frame.options, withRelated: ALLOWED_INCLUDES });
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
        permissions: true,
        async query(frame) {
            //logging.info('[social-ai-media-jobs] read: input frame snapshot', JSON.stringify(frame));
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
            return await loadModelOrThrow(frame.options.id);
        }
    },

    edit: {
        statusCode: 200,
        headers: { cacheInvalidate: false },
        options: ['id', 'include', 'transacting'],
        data: [
            'id',
            'priority',
            'corrected_transcript_json'
        ],
        permissions: true,
        // @ts-ignore
        async query(frame) {
            const payloadInput = getPayload(frame);
            const id = getJobId(frame);
            const model = await loadModelForUpdateOrThrow(frame);
            const row = model.toJSON();
            await assertCanReadRow({ frame, row });

            const currentUserId = getCurrentUserId(frame);
            const targetUserId = await resolveTargetUserId(frame);
            const payload = {};

            if (Object.prototype.hasOwnProperty.call(payloadInput, 'priority')) {
                const nextPriority = Number(payloadInput.priority);
                if (!Number.isFinite(nextPriority) || nextPriority < 0) {
                    throw new errors.ValidationError({
                        message: tpl(messages.invalidPriority)
                    });
                }
                const isAdmin = currentUserId ? await isAdminUser(currentUserId) : false;
                if (!isAdmin) {
                    throw new errors.NoPermissionError({
                        message: tpl(messages.noPermission)
                    });
                }
                if (row.status !== 'queued') {
                    throw new errors.ValidationError({
                        message: tpl(messages.invalidTransition)
                    });
                }
                payload.priority = Math.round(nextPriority);
            }

            if (Object.prototype.hasOwnProperty.call(payloadInput, 'corrected_transcript_json')) {
                const correctedTranscriptJson = String(payloadInput.corrected_transcript_json || '').trim();
                if (!correctedTranscriptJson) {
                    throw new errors.ValidationError({
                        message: tpl(messages.invalidCorrectedTranscript)
                    });
                }
                let parsedCorrectedTranscript;
                try {
                    parsedCorrectedTranscript = JSON.parse(correctedTranscriptJson);
                } catch (err) {
                    throw new errors.ValidationError({
                        message: tpl(messages.invalidCorrectedTranscript)
                    });
                }
                if (!Array.isArray(parsedCorrectedTranscript?.segments)) {
                    throw new errors.ValidationError({
                        message: tpl(messages.invalidCorrectedTranscript)
                    });
                }

                // A public job group needs no membership for a Super Editor
                // managing the newsroom job.
                if (!(await staffScope.canManageJobAsNewsroomEditor(await staffScope.getStaffScope(currentUserId), row))) {
                    await assertCanWriteGroup({
                        frame,
                        groupId: row.group_id,
                        targetUserId: targetUserId || row.user_id
                    });
                }
                payload.settings_json = JSON.stringify({
                    ...formatJsonField(row.settings_json, {}),
                    corrected_transcript_json: correctedTranscriptJson,
                    corrected_transcript_updated_at: new Date().toISOString()
                });
            }

            if (Object.keys(payload).length === 0) {
                return serializeRow(row);
            }

            // @ts-ignore
            return await models.SocialAiMediaJob.edit({
                ...payload,
                id
            }, frame.options);
        }
    },

    // @ts-ignore
    add: {
        statusCode: 201,
        headers: { cacheInvalidate: false },
        options: ['include', 'transacting'],
        data: [
            'user_id',
            'group_id',
            'project_id',
            'visibility',
            'scope_type',
            'priority',
            'mode',
            'source_lang',
            'target_lang',
            'subtitle_lang',
            'stt_model',
            'translation_model',
            'tts_model',
            'tts_voice',
            'tts_tone',
            'original_audio_volume',
            'dubbed_audio_volume',
            'dubbing_style',
            'subtitle_render',
            'output_playback_speed',
            'custom_translation_instruction',
            'reuse_previous_transcript',
            'corrected_transcript_json',
            'file_url',
            'input_file_name',
            'job_type',
            'avatar'
        ],
        permissions: true,
        async query(frame) {
            const payloadInput = withoutProtected(getPayload(frame));
            const payload = normalizeWritePayload(payloadInput);
            const currentUserId = getCurrentUserId(frame);
            const integrationId = getCurrentIntegrationId(frame);
            // logging.info('[social-ai-media-jobs] add: input frame snapshot', {
            //     // @ts-ignore
            //     has_root_doc: Array.isArray(frame.data?.socialaimediajobs),
            //     frame_data: frame.data || null,
            //     payload,
            //     context_user: currentUserId,
            //     context_integration: integrationId,
            //     // @ts-ignore
            //     options_user_id: frame.options?.user_id || null
            // });
            const targetUserId = await resolveTargetUserId({
                ...frame,
                data: {
                    ...frame.data,
                    // @ts-ignore
                    user_id: payload.user_id || frame.data?.user_id || null
                }
            });
            const actorUserId = currentUserId || targetUserId;
            const groupId = payload.group_id || null;
            // logging.info('[social-ai-media-jobs] add: resolved identities', {
            //     target_user_id: targetUserId,
            //     actor_user_id: actorUserId,
            //     group_id: groupId
            // });

            if (groupId) {
                await assertCanWriteGroup({
                    frame,
                    groupId,
                    targetUserId: targetUserId || actorUserId
                });
            }

            if (!actorUserId && !integrationId) {
                throw new errors.NoPermissionError({
                    message: tpl(messages.userRequired)
                });
            }

            const projectId = String(payload.project_id || '').trim() || null;
            const jobType = avatarPayload.normalizeJobType(payload.job_type);
            if (jobType !== avatarPayload.AVATAR_JOB_TYPE) {
                if (payload.avatar !== undefined) {
                    throw new errors.ValidationError({message: '`avatar` is only for job_type media_avatar.', code: 'MEDIA_AVATAR_INVALID_INPUT'});
                }
                delete payload.job_type;
                // @ts-ignore
                return await models.SocialAiMediaJob.add({
                    ...payload,
                    user_id: targetUserId || actorUserId,
                    group_id: groupId,
                    project_id: projectId,
                    visibility: payload.visibility || 'private',
                    scope_type: payload.scope_type || (groupId ? 'group' : 'user'),
                    settings_json: JSON.stringify(payloadInput || {})
                }, frame.options);
            }

            // media_avatar: check the input, resolve the presenter's face,
            // count the cost and hold it in the month (like a video job).
            const knex = models.Base.knex;
            const owner = targetUserId || actorUserId;
            // One language for the estimate and the stored job.
            const lang = String(payload.target_lang || '').trim() || 'ja';
            const validated = avatarPayload.validateMediaAvatarInput(payload.avatar, {lang});
            // The video (plan §9.2): only the creator's own, uploaded to their
            // own area — the same rule as clip-presenter, so not an admin's
            // pick for someone else either. Its URL and file name come from
            // the asset, never from the request's file_url.
            if (currentUserId && currentUserId !== owner) {
                throw new errors.NoPermissionError({message: 'An avatar video can only be made for yourself (it uses your own video).'});
            }
            const videoAssetId = validated.videoAssetId || await findOwnVideoByUrl({knex, owner, url: payload.input_asset_url});
            const video = await assertOwnVideo({knex}, owner, videoAssetId, 'avatar.video_asset_id');
            const presenter = validated.avatar.face_scope === 'none'
                ? {profile_id: null, photo_asset_id: null, people_consent: false, voice_name: null}
                : await resolvePresenter({knex, actor: owner, validated});
            await assertBaseJob({knex, actor: owner, baseJobId: validated.baseJobId});
            const avatar = {
                ...validated.avatar,
                video_asset_id: video.id,
                presenter: {...validated.avatar.presenter, ...presenter},
                voice: {
                    ...validated.avatar.voice,
                    // A profile brings its own voice unless one was chosen.
                    voice: validated.avatar.voice.voice || presenter.voice_name || null
                },
                estimate: validated.estimate
            };
            const costMonth = currentCostMonth();
            const estimateMicros = budget.toMicros(validated.estimate.total_usd);
            const rest = {...payload};
            delete rest.avatar;
            delete rest.job_type;
            delete rest.input_asset_url;
            delete rest.input_file_name;
            let created;
            await knex.transaction(async (trx) => {
                await budget.assertMonthlyBudget(trx, {month: costMonth, chargeMicros: estimateMicros, newVideo: true});
                // @ts-ignore
                created = await models.SocialAiMediaJob.add({
                    ...rest,
                    job_type: avatarPayload.AVATAR_JOB_TYPE,
                    input_asset_url: video.storage_url,
                    input_file_name: String(video.original_filename || String(video.storage_url).split('/').pop() || '').slice(0, 255) || null,
                    // The voice language (the column is required).
                    target_lang: lang,
                    status: 'queued',
                    cost_actual_micros: null,
                    mode: 'avatar',
                    tts_voice: avatar.voice.voice,
                    user_id: owner,
                    group_id: groupId,
                    project_id: projectId,
                    visibility: payload.visibility || 'private',
                    scope_type: payload.scope_type || (groupId ? 'group' : 'user'),
                    cost_month: costMonth,
                    cost_estimate_micros: estimateMicros,
                    cost_reserved_micros: estimateMicros,
                    settings_json: JSON.stringify({...rest, job_type: avatarPayload.AVATAR_JOB_TYPE, avatar})
                }, {...frame.options, transacting: trx});
            });
            return created;
        }
    },

    // @ts-ignore
    cancel: {
        options: ['id'],
        permissions: true,
        async query(frame) {
            const knex = models.Base.knex;
            const currentUserId = getCurrentUserId(frame);
            // @ts-ignore
            const row = (await loadModelForUpdateOrThrow(frame)).toJSON();
            await assertCanReadRow({ frame, row });

            if (!['queued', 'running'].includes(row.status)) {
                throw new errors.ValidationError({
                    message: tpl(messages.invalidTransition)
                });
            }

            const now = nowMySql();
            // A queued job no runner took has cost nothing: its hold goes back to
            // the month. A running one may have sent paid calls: the hold stays.
            // Decided in the UPDATE itself, so a claim between the read and the
            // write keeps the hold.
            let release = {};
            if (row.cost_month) {
                const released = await knex(TABLE)
                    .where({id: row.id, status: 'queued'})
                    .whereNull('claim_worker_id')
                    .update({cost_reserved_micros: 0});
                release = released ? {cost_reserved_micros: 0} : {};
            }
            await knex(TABLE)
                .where({ id: row.id })
                .update({
                    status: 'canceled',
                    canceled_at: now,
                    updated_at: now,
                    updated_by: currentUserId || row.user_id
                });

            return {
                ...serializeRow({
                    ...row,
                    status: 'canceled',
                    canceled_at: now,
                    ...release
                })
            };
        }
    },

    // @ts-ignore
    retry: {
        options: ['id'],
        permissions: true,
        async query(frame) {
            const knex = models.Base.knex;
            const currentUserId = getCurrentUserId(frame);
            // @ts-ignore
            const row = (await loadModelForUpdateOrThrow(frame)).toJSON();
            await assertCanReadRow({ frame, row });

            if (!['failed', 'canceled', 'completed'].includes(row.status)) {
                throw new errors.ValidationError({
                    message: tpl(messages.invalidTransition)
                });
            }
            if (row.job_type === avatarPayload.AVATAR_JOB_TYPE) {
                throw new errors.ValidationError({message: tpl(messages.avatarRetry), code: 'MEDIA_AVATAR_NO_RETRY'});
            }

            const now = nowMySql();
            await knex(TABLE)
                .where({ id: row.id })
                .update({
                    status: 'queued',
                    progress: 0,
                    error_code: null,
                    error_message: null,
                    claim_worker_id: null,
                    claim_expires_at: null,
                    started_at: null,
                    completed_at: null,
                    canceled_at: null,
                    retry_count: Number(row.retry_count || 0) + 1,
                    updated_at: now,
                    updated_by: currentUserId || row.user_id
                });

            return {
                ...serializeRow({
                    ...row,
                    status: 'queued',
                    progress: 0,
                    error_code: null,
                    error_message: null,
                    claim_worker_id: null,
                    claim_expires_at: null,
                    started_at: null,
                    completed_at: null,
                    canceled_at: null,
                    retry_count: Number(row.retry_count || 0) + 1
                })
            };
        }
    },

    // @ts-ignore
    claim: {
        permissions: true,
        async query(frame) {
            const knex = models.Base.knex;
            const payloadInput = getActionPayload(frame);
            // @ts-ignore
            const workerId = payloadInput.worker_id || frame.options?.worker_id || 'runner';
            const claimTtlSeconds = Number(payloadInput.claim_ttl_seconds || 300);
            const nowDate = new Date();
            const expiresAt = new Date(nowDate.getTime() + claimTtlSeconds * 1000);
            const now = nowMySql();
            const claimExpiresAt = expiresAt.toISOString().slice(0, 19).replace('T', ' ');
            // Only the job types this runner can process (an old runner sends
            // none and gets translations only).
            const jobTypes = avatarPayload.claimableJobTypes(payloadInput.job_types);

            const row = await knex(TABLE)
                .whereIn('job_type', jobTypes)
                .where(function () {
                    this.where('status', 'queued').orWhere(function () {
                        this.where('status', 'running').andWhere('claim_expires_at', '<', now);
                    });
                })
                .andWhere(function () {
                    this.whereNull('claim_expires_at').orWhere('claim_expires_at', '<', now);
                })
                .orderBy('priority', 'desc')
                .orderBy('updated_at', 'asc')
                .first();

            if (!row) {
                return [];
            }

            await knex(TABLE)
                .where({ id: row.id })
                .update({
                    status: 'running',
                    claim_worker_id: workerId,
                    claim_expires_at: claimExpiresAt,
                    started_at: row.started_at || now,
                    updated_at: now,
                    updated_by: row.updated_by || row.user_id
                });

            const claimed = await loadRowOrThrow(knex, row.id);
            return serializeRow(claimed);
        }
    },

    // @ts-ignore
    progress: {
        options: ['id'],
        permissions: true,
        async query(frame) {
            const knex = models.Base.knex;
            const payloadInput = getActionPayload(frame);
            // @ts-ignore
            const row = await loadRowForActionOrThrow(knex, frame);
            // A finished avatar job is not put back in the queue (it would be
            // made and paid again; a remake is a new job with base_job_id).
            if (row.job_type === avatarPayload.AVATAR_JOB_TYPE && ['completed', 'failed', 'canceled'].includes(row.status)
                && payloadInput.status && payloadInput.status !== row.status) {
                throw new errors.ValidationError({message: tpl(messages.invalidTransition)});
            }
            const now = nowMySql();
            await knex(TABLE)
                .where({ id: row.id })
                .update({
                    progress: Number(payloadInput.progress ?? row.progress),
                    status: payloadInput.status || row.status,
                    error_code: payloadInput.error_code ?? row.error_code,
                    error_message: payloadInput.error_message ?? row.error_message,
                    claim_worker_id: payloadInput.claim_worker_id ?? row.claim_worker_id,
                    claim_expires_at: payloadInput.claim_expires_at ?? row.claim_expires_at,
                    settings_json: payloadInput.settings_patch
                        ? mergeSettingsJson(row.settings_json, payloadInput.settings_patch)
                        : row.settings_json,
                    artifacts_json: payloadInput.artifacts_json
                        ? JSON.stringify(payloadInput.artifacts_json)
                        : row.artifacts_json,
                    artifact_manifest_json: payloadInput.artifact_manifest_json
                        ? JSON.stringify(payloadInput.artifact_manifest_json)
                        : row.artifact_manifest_json,
                    updated_at: now,
                    updated_by: row.updated_by || row.user_id
                });

            const next = await loadRowOrThrow(knex, row.id);
            return serializeRow(next);
        }
    },

    // @ts-ignore
    complete: {
        options: ['id'],
        permissions: true,
        async query(frame) {
            const knex = models.Base.knex;
            const payloadInput = getActionPayload(frame);
            // @ts-ignore
            const row = await loadRowForActionOrThrow(knex, frame);
            const now = nowMySql();
            const cost = actualPatch(payloadInput, row, frame);
            await withCostLock(cost, row, db => db(TABLE)
                .where({ id: row.id })
                .update({
                    status: 'completed',
                    ...cost,
                    progress: 100,
                    completed_at: now,
                    claim_worker_id: null,
                    claim_expires_at: null,
                    settings_json: payloadInput.settings_patch
                        ? mergeSettingsJson(row.settings_json, payloadInput.settings_patch)
                        : row.settings_json,
                    artifacts_json: payloadInput.artifacts_json
                        ? JSON.stringify(payloadInput.artifacts_json)
                        : row.artifacts_json,
                    artifact_manifest_json: payloadInput.artifact_manifest_json
                        ? JSON.stringify(payloadInput.artifact_manifest_json)
                        : row.artifact_manifest_json,
                    updated_at: now,
                    updated_by: row.updated_by || row.user_id
                }));

            await registerProjectArtifacts(
                row,
                payloadInput.artifact_manifest_json || formatJsonField(row.artifact_manifest_json, null),
                payloadInput.artifacts_json || formatJsonField(row.artifacts_json, [])
            );

            const next = await loadRowOrThrow(knex, row.id);
            return serializeRow(next);
        }
    },

    // @ts-ignore
    fail: {
        options: ['id'],
        permissions: true,
        async query(frame) {
            const knex = models.Base.knex;
            const payloadInput = getActionPayload(frame);
            // @ts-ignore
            const row = await loadRowForActionOrThrow(knex, frame);
            const now = nowMySql();
            const cost = actualPatch(payloadInput, row, frame);
            await withCostLock(cost, row, db => db(TABLE)
                .where({ id: row.id })
                .update({
                    status: 'failed',
                    ...cost,
                    progress: Number(payloadInput.progress ?? row.progress),
                    error_code: payloadInput.error_code || row.error_code,
                    error_message: payloadInput.error_message || row.error_message,
                    claim_worker_id: null,
                    claim_expires_at: null,
                    settings_json: payloadInput.settings_patch
                        ? mergeSettingsJson(row.settings_json, payloadInput.settings_patch)
                        : row.settings_json,
                    updated_at: now,
                    updated_by: row.updated_by || row.user_id
                }));

            const next = await loadRowOrThrow(knex, row.id);
            return serializeRow(next);
        }
    }
};

module.exports = controller;
