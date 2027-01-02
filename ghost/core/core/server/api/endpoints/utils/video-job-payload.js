const errors = require('@tryghost/errors');
const videoLimitsUtil = require('./video-limits');
const explainer = require('./explainer-payload');

// Minimal validation of a video job's `payload` (front repo
// docs/planning/video-job-runner-plan.md §4, §7). Ghost only refuses what must
// never reach the worker: an unknown template, oversized input, a talking face
// (removed), and a job whose cost estimate is over the cap. The worker
// re-validates each template's props with its own schema before rendering.
//
// The cost and length limits come from utils/video-limits.js (one job's USD
// and the price table); the payload-size limits below are env values.

const ASSET_ID = /^[a-f0-9]{24}$/;
const KEY = /^[A-Za-z0-9_-]{1,64}$/;
const SLUG = /^[a-z0-9_-]{1,50}$/;
const ASPECTS = ['9:16', '16:9', '1:1'];
const PLACEMENTS = ['bottom-left', 'bottom-right', 'center', 'none'];
const VOICE_PROVIDERS = ['qwen'];
const MAX_PAYLOAD_BYTES = 200000;

// clip-presenter: a phone video with the presenter on top (front repo
// docs/planning/phone-video-avatar-plan.md §6.1, §9). The whole video is ONE
// scene keyed 'clip' (no image), so the worker's script and voice stages
// stay as they are.
const CLIP_TEMPLATE = 'clip-presenter';
const CLIP_SCENE_KEY = 'clip';
const CLIP_FIELDS = new Set(['video_asset_id', 'duration_seconds', 'size_bytes', 'fit', 'trim_start', 'trim_end', 'original_audio_volume']);
const CLIP_FITS = ['contain-blur', 'cover'];
const CAPTIONS = ['none', 'narration'];
// The worker starts the first line 0.3 s into the scene (timeline.js
// VOICE_LEAD_SECONDS).
const VOICE_LEAD_SECONDS = 0.3;
const MIB = 1024 * 1024;

// oral-video: timed narration/caption lines over user-owned photos or video.
// Presenter generation is an optional separately billed step, so its charge is
// counted only when `avatar.paid_generation` is explicitly true.
const ORAL_TEMPLATE = 'oral-video';
const ORAL_FIELDS = new Set(['template_id', 'template_version', 'lang', 'aspect', 'scenes', 'lines', 'voice', 'avatar']);
const ORAL_SCENE_FIELDS = new Set(['key', 'title', 'image_asset_id', 'video_asset_id', 'duration_seconds']);
const ORAL_LINE_FIELDS = new Set(['key', 'scene_key', 'text', 'start_seconds', 'end_seconds']);
const ORAL_VOICE_FIELDS = new Set(['source', 'provider', 'voice', 'tempo', 'audio_asset_id']);
const ORAL_AVATAR_FIELDS = new Set(['mode', 'photo_asset_id', 'consent_id', 'paid_generation', 'lipsync']);
const ORAL_AVATAR_MODES = ['none', 'all', 'first_last'];

// An unset OR empty variable (`VIDEO_JOB_MAX_COST_USD=` in an env file) means the
// default: Number('') is 0, which would turn every limit into 0.
const envNumber = (name, fallback) => {
    const raw = process.env[name];
    if (raw === undefined || String(raw).trim() === '') {
        return fallback;
    }
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
};

const limits = () => {
    const shared = videoLimitsUtil.videoLimits();
    return {
        ...baseLimits(),
        maxClipLines: shared.max_clip_lines,
        maxCostUsd: shared.max_cost_usd,
        photoStoryMaxPhotos: shared.max_photos,
        shared
    };
};

const baseLimits = () => ({
    templateIds: String(process.env.VIDEO_JOB_TEMPLATE_IDS || 'intro,memories,clip-presenter,photo-story,oral-video')
        .split(',').map(id => id.trim()).filter(Boolean),
    maxScenes: envNumber('VIDEO_JOB_MAX_SCENES', 30),
    // All lines of a job; at least the clip / avatar line cap (video-limits.js
    // TECH.maxLines, 60), so a clip-presenter can have its 60 lines.
    maxLines: envNumber('VIDEO_JOB_MAX_LINES', videoLimitsUtil.TECH.maxLines),
    maxLineChars: envNumber('VIDEO_JOB_MAX_LINE_CHARS', 300),
    // The phone video's size limit, read at run time by Ghost here and by the
    // worker (same env name), so it changes without a release.
    clipMaxBytes: envNumber('VIDEO_JOB_CLIP_MAX_MB', 500) * MIB,
    // Photo / text to video (front docs/planning/video-i2v-plan.md §2, §5). Off
    // until the worker can make them. One rate for i2v and t2v (720P); 1080P is
    // 1.5x (the provider's price ratio, video-limits.js).
    i2vEnabled: String(process.env.VIDEO_JOB_I2V_ENABLED || '').toLowerCase() === 'true',
    t2vEnabled: String(process.env.VIDEO_JOB_T2V_ENABLED || '').toLowerCase() === 'true'
});

// i2v / t2v (video-i2v-plan §2). The host decides model, resolution and the
// clip cap and writes them into `payload.i2v`; the worker uses only those
// values. Ghost checks the shape and counts the seconds.
const KINDS = ['image_to_video', 'text_to_video'];
const SCENE_KINDS = ['t2v'];
// people_consent: the creator ticked "the people in the photos agreed" (plan §5);
// recorded on the job and checked by the worker right before it sends a photo.
const I2V_FIELDS = new Set(['model', 'prompt', 'max_seconds', 'resolution', 'duck_model_audio', 'people_consent']);
const RESOLUTIONS = ['720P', '1080P'];
const RESOLUTION_RATE = videoLimitsUtil.RESOLUTION_RATE;
const MODEL = /^[A-Za-z0-9._-]{1,64}$/;
const I2V_MIN_SECONDS = 2;
const I2V_API_MAX_SECONDS = 15;
const I2V_DEFAULT_MAX_SECONDS = 5;
const I2V_PROMPT_MAX = 5000;
const SCENE_PROMPT_MAX = 1000;

// photo-story (front docs/planning/video-photo-story-plan.md §3, §4, §7):
// photos in any number, one narration (`lines` not tied to a photo), one prompt
// and a voice. The worker makes N-1 links (photo k -> photo k+1) and decides the
// motion and fit itself. The shape follows the first photo unless the creator
// picks one (`aspect`: 16:9 or 9:16 only; absent = auto, 2026-12-02 decision).
const STORY_TEMPLATE = 'photo-story';
const STORY_FIELDS = new Set(['template_id', 'template_version', 'lang', 'scenes', 'lines', 'voice', 'i2v', 'base_job_id', 'aspect']);
const STORY_ASPECTS = ['16:9', '9:16'];
const STORY_SCENE_FIELDS = new Set(['key', 'image_asset_id']);
const STORY_LINE_FIELDS = new Set(['key', 'text']);
const STORY_I2V_FIELDS = new Set(['model', 'prompt', 'resolution', 'duck_model_audio', 'people_consent']);
// A link's seconds when there is no narration. 4 s (2026-12-01 decision; the
// worker uses the same): 6 photos (the default 7 USD reaches, video-limits.js)
// are 5 links = 20 s = 2.00 USD.
const STORY_SILENT_LINK_SECONDS = 4;

const fail = (message, code = 'VIDEO_JOB_INVALID_PAYLOAD') => {
    throw new errors.ValidationError({message, code});
};

const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const optionalText = (value, field, max) => {
    if (value === undefined || value === null) {
        return null;
    }
    if (typeof value !== 'string' || value.length > max) {
        fail(`${field} must be a string of at most ${max} characters.`);
    }
    return value;
};

const optionalAssetId = (value, field) => {
    if (value === undefined || value === null || value === '') {
        return null;
    }
    if (typeof value !== 'string' || !ASSET_ID.test(value)) {
        fail(`${field} must be a gallery asset id.`);
    }
    return value;
};

const uniqueKeys = (list, field) => {
    const keys = new Set();
    list.forEach((entry, index) => {
        if (!isObject(entry)) {
            fail(`${field}[${index}] must be an object.`);
        }
        if (typeof entry.key !== 'string' || !KEY.test(entry.key)) {
            fail(`${field}[${index}].key must be 1-64 letters, digits, '-' or '_'.`);
        }
        if (keys.has(entry.key)) {
            fail(`${field}[${index}].key is duplicated: ${entry.key}`);
        }
        keys.add(entry.key);
    });
    return keys;
};

// At add time the voice is not made yet, so its length is estimated from the
// text: characters per second of speech at tempo 1, by language (rough, on the
// generous side so the estimate stays an upper bound). Japanese ~7 (kana and
// kanji mixed), Chinese ~4.5, Korean ~6, anything else (Latin script,
// spaces and punctuation counted) ~14. A slower tempo means more seconds.
const CHARS_PER_SECOND = {ja: 7, zh: 4.5, ko: 6};
const DEFAULT_CHARS_PER_SECOND = 14;

const charsPerSecond = (lang) => {
    const base = String(lang || '').toLowerCase().split(/[-_]/)[0];
    return CHARS_PER_SECOND[base] || DEFAULT_CHARS_PER_SECOND;
};

const lineSeconds = (line, rate) => (isObject(line) && typeof line.text === 'string' ? [...line.text.trim()].length / rate : 0);

const speechRate = (payload) => {
    const tempo = isObject(payload.voice) && typeof payload.voice.tempo === 'number' && payload.voice.tempo > 0
        ? payload.voice.tempo
        : 1;
    return charsPerSecond(payload.lang) * tempo;
};

// The length of the finished video, as the worker lays it out (front
// tools/video-worker/src/templates.js sceneSeconds): each scene lasts
// max(its lines' speech + 0.6 s, time to read its title and body, 3 s), at most
// 60 s; the video is the sum of its scenes. Speech is estimated from the text.
const SCENE_GAP_SECONDS = 0.6;
const MIN_SCENE_SECONDS = 3;
const MAX_SCENE_SECONDS = 60;
const readingSeconds = scene => ([...`${scene.title || ''}${scene.body || ''}`.replace(/\s+/g, '')].length * 0.12) + 1.5;
const wholeSeconds = seconds => Math.ceil(Math.round(seconds * 10) / 10);

const isClipPayload = payload => isObject(payload) && payload.template_id === CLIP_TEMPLATE && isObject(payload.clip);
const isStoryPayload = payload => isObject(payload) && payload.template_id === STORY_TEMPLATE;
const isOralPayload = payload => isObject(payload) && payload.template_id === ORAL_TEMPLATE;

const oralSceneSeconds = (payload) => {
    const linesByScene = new Map();
    (Array.isArray(payload.lines) ? payload.lines : []).forEach((line) => {
        const ends = linesByScene.get(line.scene_key) || [];
        ends.push(line.end_seconds);
        linesByScene.set(line.scene_key, ends);
    });
    return payload.scenes.map((scene) => {
        const lineEnd = Math.max(0, ...(linesByScene.get(scene.key) || []));
        return Math.max(scene.duration_seconds || 0, lineEnd, MIN_SCENE_SECONDS);
    });
};

const oralAvatarSeconds = (payload, sceneSeconds) => {
    const mode = payload.avatar?.mode || 'none';
    if (mode === 'none') {
        return 0;
    }
    const visible = mode === 'all'
        ? sceneSeconds
        : sceneSeconds.length
            ? [sceneSeconds[0], ...(sceneSeconds.length > 1 ? [sceneSeconds[sceneSeconds.length - 1]] : [])]
            : [];
    return visible.reduce((sum, seconds) => sum + seconds, 0);
};

const oralEstimate = (payload, price, shared) => {
    const sceneSeconds = oralSceneSeconds(payload);
    const videoSecondsEstimate = wholeSeconds(sceneSeconds.reduce((sum, seconds) => sum + seconds, 0));
    const avatar = isObject(payload.avatar) ? payload.avatar : {mode: 'none'};
    const paid = avatar.paid_generation === true;
    const faceSeconds = paid ? wholeSeconds(oralAvatarSeconds(payload, sceneSeconds)) : 0;
    const voiceLines = payload.lines.length;
    const voiceUsd = payload.voice.source === 'tts' ? voiceLines * price.voice_line_usd : 0;
    const avatarUsd = faceSeconds * price.face_second_usd;
    const maxSeconds = Number.isFinite(shared.max_seconds)
        ? shared.max_seconds
        : paid && avatar.mode === 'all' ? shared.max_seconds.media_avatar : shared.max_seconds.voice_only;
    return {
        voice_lines: voiceLines,
        i2v_clips: 0,
        i2v_seconds: 0,
        t2v_clips: 0,
        t2v_seconds: 0,
        video_seconds: videoSecondsEstimate,
        avatar_mode: avatar.mode || 'none',
        avatar_paid_generation: paid,
        avatar_face_seconds: faceSeconds,
        voice_usd: Math.round(voiceUsd * 10000) / 10000,
        avatar_usd: Math.round(avatarUsd * 10000) / 10000,
        cost_usd: Math.round((voiceUsd + avatarUsd) * 10000) / 10000,
        max_cost_usd: shared.max_cost_usd,
        max_seconds: maxSeconds,
        prices: price
    };
};

// photo-story's layout (plan §4): K = max(1, N-1) links, each
// d = clamp(ceil((S + 0.6) / K), 2, 15) seconds where S is the narration's
// estimated speech; 4 s without narration. `tooLong`: the narration does not fit
// in K x 15 s. The worker recounts d from the voice it made.
const storyLayout = (payload) => {
    const photos = Array.isArray(payload.scenes) ? payload.scenes.filter(isObject).length : 0;
    const links = Math.max(1, photos - 1);
    const rate = speechRate(payload);
    const lines = Array.isArray(payload.lines) ? payload.lines : [];
    const spoken = lines.reduce((acc, line) => acc + lineSeconds(line, rate), 0);
    const needed = spoken > 0 ? spoken + SCENE_GAP_SECONDS : 0;
    const linkSeconds = spoken > 0
        ? Math.min(I2V_API_MAX_SECONDS, Math.max(I2V_MIN_SECONDS, wholeSeconds(needed / links)))
        : STORY_SILENT_LINK_SECONDS;
    return {photos, links, linkSeconds, needed, tooLong: needed > links * I2V_API_MAX_SECONDS};
};

// The clip's length after the trim (seconds).
const clipSeconds = (clip) => {
    const start = typeof clip.trim_start === 'number' ? clip.trim_start : 0;
    const end = typeof clip.trim_end === 'number' ? clip.trim_end : clip.duration_seconds;
    return typeof end === 'number' ? Math.max(0, end - start) : 0;
};

// clip-presenter (plan §4): max(the trimmed video, the lines' speech + 0.3 s).
const clipVideoSeconds = (payload) => {
    const rate = speechRate(payload);
    const lines = Array.isArray(payload.lines) ? payload.lines : [];
    const spoken = lines.reduce((acc, line) => acc + lineSeconds(line, rate), 0);
    const base = Math.max(clipSeconds(payload.clip), spoken > 0 ? spoken + VOICE_LEAD_SECONDS : 0);
    return base;
};

// Which AI video a scene asks for: 't2v', 'i2v' or null (front video-i2v-plan §2, §10).
const genModeOf = (payload, scene) => {
    if (!hasKind(payload)) {
        return null;
    }
    if (scene.kind === 't2v') {
        return 't2v';
    }
    return payload.kind === 'image_to_video' && scene.image_asset_id ? 'i2v' : null;
};

// Each scene's length, as the worker lays it out (see videoSeconds). An i2v /
// t2v scene without narration lasts at least the chosen seconds (2026-11-29
// decision: the clip is exactly payload.i2v.max_seconds; the scene is longer
// only when its title and body take longer to read, or the 3 s minimum).
const sceneSecondsList = (payload) => {
    const rate = speechRate(payload);
    const lines = Array.isArray(payload.lines) ? payload.lines : [];
    return payload.scenes.filter(isObject).map((scene) => {
        const own = lines.filter(line => isObject(line) && line.scene_key === scene.key);
        const spoken = own.reduce((acc, line) => acc + lineSeconds(line, rate), 0);
        const silentGen = spoken <= 0 && genModeOf(payload, scene) ? clipCap(payload) : 0;
        const seconds = Math.max(spoken > 0 ? spoken + SCENE_GAP_SECONDS : 0, readingSeconds(scene), MIN_SCENE_SECONDS, silentGen, explainerSeconds(payload, scene, own, rate));
        return {scene, seconds: Math.min(MAX_SCENE_SECONDS, seconds), spoken: spoken > 0};
    });
};

// An explainer scene also lasts until its last `at` (a label shown 2 s after a
// line) has been seen for 1 s (front explainer-video-plan.md §3.4); the worker
// does the same with the measured voice.
const explainerSeconds = (payload, scene, own, rate) => {
    if (payload.template_id !== explainer.TEMPLATE) {
        return 0;
    }
    const starts = new Map();
    let at = VOICE_LEAD_SECONDS;
    own.forEach((line) => {
        starts.set(line.key, at);
        at += lineSeconds(line, rate);
    });
    return explainer.lastAtSeconds(scene, starts);
};

/**
 * Estimated length of the video in whole seconds (rounded up).
 * @param {object} payload
 */
const videoSeconds = (payload) => {
    if (isOralPayload(payload)) {
        return wholeSeconds(oralSceneSeconds(payload).reduce((sum, seconds) => sum + seconds, 0));
    }
    if (isClipPayload(payload)) {
        return wholeSeconds(clipVideoSeconds(payload));
    }
    if (isStoryPayload(payload)) {
        const {links, linkSeconds} = storyLayout(payload);
        return links * linkSeconds;
    }
    if (!isObject(payload) || !Array.isArray(payload.scenes)) {
        return 0;
    }
    const total = sceneSecondsList(payload).reduce((sum, entry) => sum + entry.seconds, 0);
    return wholeSeconds(total);
};

const hasKind = payload => isObject(payload) && KINDS.includes(payload.kind);

// The clip length of one i2v / t2v scene (plan §2, 2026-11-29 decision): with
// narration, clamp(ceil(sceneSeconds), 2, min(input.i2v.max_seconds, 15)); without
// narration, exactly min(input.i2v.max_seconds, 15).
const clipCap = (payload) => {
    const max = isObject(payload.i2v) && Number.isSafeInteger(payload.i2v.max_seconds)
        ? payload.i2v.max_seconds
        : I2V_DEFAULT_MAX_SECONDS;
    return Math.min(max, I2V_API_MAX_SECONDS);
};

/**
 * Seconds of AI video the job would ask for (cache ignored, an upper bound).
 * A scene with kind 't2v' is text to video; in an image_to_video job a scene
 * with a photo is image to video. Jobs without `kind` ask for none.
 * @param {object} payload
 */
const genSeconds = (payload) => {
    const out = {i2v_clips: 0, i2v_seconds: 0, t2v_clips: 0, t2v_seconds: 0};
    if (isStoryPayload(payload)) {
        const {links, linkSeconds} = storyLayout(payload);
        out.i2v_clips = links;
        out.i2v_seconds = links * linkSeconds;
        return out;
    }
    if (!hasKind(payload)) {
        return out;
    }
    const cap = clipCap(payload);
    sceneSecondsList(payload).forEach(({scene, seconds, spoken}) => {
        const mode = genModeOf(payload, scene);
        if (!mode) {
            return;
        }
        // True round-up: the estimate is an upper bound, so float noise may add a
        // second but never take one away.
        const clip = spoken ? Math.max(I2V_MIN_SECONDS, Math.min(cap, Math.ceil(seconds))) : cap;
        out[`${mode}_clips`] += 1;
        out[`${mode}_seconds`] += clip;
    });
    return out;
};

const resolutionOfPayload = payload => videoLimitsUtil.resolutionOf(isObject(payload) && isObject(payload.i2v) ? payload.i2v.resolution : null);

/**
 * The longest video this payload's kind may be (video-limits.js): a photo story
 * and photo / text to video by their resolution, anything else (voice only) up
 * to the technical cap.
 */
const maxSecondsOf = (payload, shared) => (isOralPayload(payload)
    ? (payload.avatar?.paid_generation === true && payload.avatar?.mode === 'all' ? shared.max_seconds.media_avatar : shared.max_seconds.voice_only)
    : (isStoryPayload(payload) || hasKind(payload)
        ? shared.max_seconds.i2v[resolutionOfPayload(payload)]
        : shared.max_seconds.voice_only));

// The copy of the limits Ghost wrote on the job when it was accepted (plan
// §6). A request never sets it: validateVideoJobPayload drops one sent in.
const copyOf = payload => (isObject(payload) && isObject(payload.limits) && isObject(payload.limits.prices) ? payload.limits : null);

// The estimate is what the job WOULD cost if nothing were cached (the worker
// skips cached lines, so the real cost is at most this). A job that carries a
// copy of its limits is counted with the copy's prices and cap, so its
// estimate never changes after it was accepted.
const estimate = (payload) => {
    const copy = copyOf(payload);
    const shared = copy ? null : videoLimitsUtil.videoLimits();
    const price = copy ? copy.prices : shared.prices;
    if (isOralPayload(payload)) {
        const oralShared = copy || shared;
        const result = oralEstimate(payload, price, oralShared);
        if (copy) {
            result.max_cost_usd = copy.max_cost_usd;
            result.max_seconds = copy.max_seconds;
        }
        return result;
    }
    const lines = isObject(payload) && Array.isArray(payload.lines) ? payload.lines.length : 0;
    const gen = isObject(payload) && Array.isArray(payload.scenes) ? genSeconds(payload) : genSeconds(null);
    const resolution = resolutionOfPayload(payload);
    const genCost = (gen.i2v_seconds + gen.t2v_seconds) * price.i2v_second_usd * RESOLUTION_RATE[resolution];
    const cost = (lines * price.voice_line_usd) + genCost;
    return {
        voice_lines: lines,
        ...gen,
        video_seconds: videoSeconds(payload),
        cost_usd: Math.round(cost * 10000) / 10000,
        max_cost_usd: copy ? copy.max_cost_usd : shared.max_cost_usd,
        max_seconds: copy ? copy.max_seconds : maxSecondsOf(payload, shared),
        prices: price
    };
};

// Strict schema for oral-video. Times are local to each scene; each line must
// follow the previous line in that scene and fit within an explicit video
// duration when one is supplied. Image scene durations may be inferred from
// captions, with a 3-second minimum.
const validateOralVideo = (payload, cfg) => {
    onlyOralFields(payload, ORAL_FIELDS, '');
    if (payload.aspect !== undefined && !ASPECTS.includes(payload.aspect)) {
        fail(`aspect must be one of ${ASPECTS.join(', ')}.`);
    }
    if (!Array.isArray(payload.scenes) || payload.scenes.length < 1 || payload.scenes.length > cfg.maxScenes) {
        fail(`scenes must have 1-${cfg.maxScenes} entries.`, 'VIDEO_JOB_TOO_LARGE');
    }
    const sceneKeys = uniqueKeys(payload.scenes, 'scenes');
    const sceneAssetIds = [];
    const videoAssetIds = [];
    const declaredDurations = new Map();
    payload.scenes.forEach((scene, index) => {
        onlyOralFields(scene, ORAL_SCENE_FIELDS, `scenes[${index}].`);
        if (typeof scene.title !== 'string' || !scene.title.trim() || scene.title.length > 200) {
            fail(`scenes[${index}].title must be 1-200 characters.`);
        }
        const imageId = optionalAssetId(scene.image_asset_id, `scenes[${index}].image_asset_id`);
        const videoId = optionalAssetId(scene.video_asset_id, `scenes[${index}].video_asset_id`);
        if (Boolean(imageId) === Boolean(videoId)) {
            fail(`scenes[${index}] must name exactly one image_asset_id or video_asset_id.`);
        }
        const duration = scene.duration_seconds;
        if (duration !== undefined && (!nonNegativeNumber(duration) || duration <= 0)) {
            fail(`scenes[${index}].duration_seconds must be a positive number.`);
        }
        if (videoId && duration === undefined) {
            fail(`scenes[${index}].duration_seconds is required for a video asset.`);
        }
        if (duration !== undefined && duration > cfg.shared.max_seconds.voice_only) {
            fail(`scenes[${index}].duration_seconds exceeds the video length limit.`, 'VIDEO_JOB_TOO_LONG');
        }
        declaredDurations.set(scene.key, duration ?? null);
        if (imageId) {
            sceneAssetIds.push(imageId);
        }
        if (videoId) {
            videoAssetIds.push(videoId);
        }
    });

    if (!Array.isArray(payload.lines) || payload.lines.length < 1 || payload.lines.length > cfg.maxLines) {
        fail(`lines must have 1-${cfg.maxLines} entries.`, 'VIDEO_JOB_TOO_LARGE');
    }
    uniqueKeys(payload.lines, 'lines');
    const lastEndByScene = new Map();
    payload.lines.forEach((line, index) => {
        onlyOralFields(line, ORAL_LINE_FIELDS, `lines[${index}].`);
        if (typeof line.scene_key !== 'string' || !sceneKeys.has(line.scene_key)) {
            fail(`lines[${index}].scene_key must name a scene.`);
        }
        if (typeof line.text !== 'string' || !line.text.trim() || line.text.length > cfg.maxLineChars) {
            fail(`lines[${index}].text must be 1-${cfg.maxLineChars} characters.`, 'VIDEO_JOB_LINE_TOO_LONG');
        }
        if (!nonNegativeNumber(line.start_seconds) || !nonNegativeNumber(line.end_seconds) || line.end_seconds <= line.start_seconds) {
            fail(`lines[${index}] must have finite start_seconds and end_seconds with end after start.`);
        }
        if (line.end_seconds > cfg.shared.max_seconds.voice_only) {
            fail(`lines[${index}].end_seconds exceeds the video length limit.`, 'VIDEO_JOB_TOO_LONG');
        }
        const previousEnd = lastEndByScene.get(line.scene_key) || 0;
        if (line.start_seconds < previousEnd) {
            fail(`lines[${index}] subtitle times overlap or move backwards within scene ${line.scene_key}.`);
        }
        const declared = declaredDurations.get(line.scene_key);
        if (declared !== null && line.end_seconds > declared) {
            fail(`lines[${index}].end_seconds exceeds its scene duration.`);
        }
        lastEndByScene.set(line.scene_key, line.end_seconds);
    });

    if (!isObject(payload.voice)) {
        fail('voice must be an object.');
    }
    onlyOralFields(payload.voice, ORAL_VOICE_FIELDS, 'voice.');
    if (!['tts', 'recording'].includes(payload.voice.source)) {
        fail('voice.source must be tts or recording.');
    }
    const voiceAssetId = optionalAssetId(payload.voice.audio_asset_id, 'voice.audio_asset_id');
    if (payload.voice.source === 'recording') {
        if (!voiceAssetId) {
            fail('voice.audio_asset_id is required for a recording.');
        }
        if (payload.voice.provider !== undefined || payload.voice.voice !== undefined || payload.voice.tempo !== undefined) {
            fail('A recording cannot include TTS provider, voice, or tempo settings.');
        }
    } else {
        if (voiceAssetId) {
            fail('voice.audio_asset_id is only allowed for a recording.');
        }
        validateVoice(payload);
        payload.voice.provider = payload.voice.provider || 'qwen';
    }

    let avatar = payload.avatar;
    if (avatar === undefined || avatar === null) {
        avatar = {mode: 'none'};
        payload.avatar = avatar;
    }
    if (!isObject(avatar)) {
        fail('avatar must be an object.');
    }
    onlyOralFields(avatar, ORAL_AVATAR_FIELDS, 'avatar.');
    avatar.mode = avatar.mode || 'none';
    optionalChoice(avatar.mode, 'avatar.mode', ORAL_AVATAR_MODES);
    if (avatar.lipsync !== undefined && typeof avatar.lipsync !== 'boolean') {
        fail('avatar.lipsync must be true or false.');
    }
    if (avatar.lipsync === true) {
        fail('Lip-sync is not available for oral-video.', 'VIDEO_JOB_LIPSYNC_REMOVED');
    }
    if (avatar.paid_generation !== undefined && typeof avatar.paid_generation !== 'boolean') {
        fail('avatar.paid_generation must be true or false.');
    }
    const photoAssetId = optionalAssetId(avatar.photo_asset_id, 'avatar.photo_asset_id');
    const consentId = optionalAssetId(avatar.consent_id, 'avatar.consent_id');
    if (avatar.mode === 'none') {
        if (photoAssetId || consentId || avatar.paid_generation === true) {
            fail('avatar.mode none cannot include a presenter or request paid generation.');
        }
    } else if (!photoAssetId) {
        fail(`avatar.photo_asset_id is required when avatar.mode is ${avatar.mode}.`);
    } else if (avatar.paid_generation === true && !consentId) {
        // A paid face generation sends the presenter's photo to an AI service, so
        // the person's consent record for that photo (avatar.consent_id) is
        // required; the endpoint checks the record is the creator's and matches
        // this photo (assertConsent).
        fail('avatar.paid_generation needs avatar.consent_id (the person\'s consent for the photo).', 'VIDEO_JOB_CONSENT_REQUIRED');
    }

    const assetIds = [...new Set([...sceneAssetIds, ...videoAssetIds, voiceAssetId, photoAssetId].filter(Boolean))];
    const estimateResult = estimate(payload);
    assertCost(cfg, estimateResult);
    assertLengthAndCost(payload, cfg, estimateResult);
    return {
        payload,
        consentId,
        photoAssetId,
        baseJobId: null,
        assetIds,
        videoAssetIds,
        clipAssetId: null,
        estimate: withCopy(payload, cfg, estimateResult)
    };
};

const optionalChoice = (value, field, choices) => {
    if (value !== undefined && value !== null && !choices.includes(value)) {
        fail(`${field} must be one of ${choices.join(', ')}.`);
    }
};

// kind / i2v / scenes[].kind / scenes[].i2v_prompt (plan §2, §3, §10).
const validateGen = (payload, cfg) => {
    const usesGen = payload.kind !== undefined || payload.i2v !== undefined
        || payload.scenes.some(scene => scene.kind !== undefined || scene.i2v_prompt !== undefined);
    if (!usesGen) {
        return;
    }
    if (!KINDS.includes(payload.kind)) {
        fail(`kind must be one of ${KINDS.join(', ')}.`);
    }
    if (payload.template_id === CLIP_TEMPLATE) {
        fail('kind is not for clip-presenter.');
    }
    const i2v = payload.i2v === undefined || payload.i2v === null ? {} : payload.i2v;
    if (!isObject(i2v)) {
        fail('i2v must be an object.');
    }
    Object.keys(i2v).forEach((field) => {
        if (!I2V_FIELDS.has(field)) {
            fail(`i2v.${field} is not allowed.`);
        }
    });
    if (i2v.model !== undefined && (typeof i2v.model !== 'string' || !MODEL.test(i2v.model))) {
        fail('i2v.model must be a model name.');
    }
    const jobPrompt = optionalText(i2v.prompt, 'i2v.prompt', I2V_PROMPT_MAX);
    if (i2v.max_seconds !== undefined
        && (!Number.isSafeInteger(i2v.max_seconds) || i2v.max_seconds < I2V_MIN_SECONDS || i2v.max_seconds > I2V_API_MAX_SECONDS)) {
        fail(`i2v.max_seconds must be a whole number from ${I2V_MIN_SECONDS} to ${I2V_API_MAX_SECONDS}.`);
    }
    optionalChoice(i2v.resolution, 'i2v.resolution', RESOLUTIONS);
    // Write the values the estimate assumed, so the worker cannot pick others.
    if (i2v.resolution === undefined || i2v.resolution === null) {
        i2v.resolution = '720P';
    }
    if (i2v.max_seconds === undefined) {
        i2v.max_seconds = I2V_DEFAULT_MAX_SECONDS;
    }
    if (i2v.duck_model_audio === undefined) {
        i2v.duck_model_audio = true;
    } else if (typeof i2v.duck_model_audio !== 'boolean') {
        fail('i2v.duck_model_audio must be true or false.');
    }
    payload.i2v = i2v;

    let photos = 0;
    let t2vScenes = 0;
    payload.scenes.forEach((scene, index) => {
        optionalChoice(scene.kind, `scenes[${index}].kind`, SCENE_KINDS);
        const scenePrompt = optionalText(scene.i2v_prompt, `scenes[${index}].i2v_prompt`, SCENE_PROMPT_MAX);
        if (scene.kind === 't2v') {
            t2vScenes += 1;
            if (scene.image_asset_id) {
                fail(`scenes[${index}] is t2v and takes no image.`);
            }
            if (!(jobPrompt && jobPrompt.trim()) && !(scenePrompt && scenePrompt.trim())) {
                fail(`scenes[${index}] is t2v and needs i2v.prompt or its own i2v_prompt.`);
            }
        } else if (scene.image_asset_id) {
            photos += 1;
        }
    });
    if (payload.kind === 'image_to_video' && photos < 1) {
        fail('image_to_video needs at least one scene with a photo.');
    }
    if (payload.kind === 'text_to_video' && t2vScenes !== payload.scenes.length) {
        fail('text_to_video takes only t2v scenes (no photos).');
    }
    if (photos > 0 && !cfg.i2vEnabled) {
        fail('Image-to-video is not enabled.', 'VIDEO_JOB_I2V_DISABLED');
    }
    if (i2v.people_consent !== undefined && typeof i2v.people_consent !== 'boolean') {
        fail('i2v.people_consent must be true or false.');
    }
    if (payload.kind === 'image_to_video' && photos > 0 && i2v.people_consent !== true) {
        fail('A photo video needs the creator to confirm that the people in the photos agreed (i2v.people_consent).', 'VIDEO_JOB_PEOPLE_CONSENT_REQUIRED');
    }
    if (t2vScenes > 0 && !cfg.t2vEnabled) {
        fail('Text-to-video is not enabled.', 'VIDEO_JOB_T2V_DISABLED');
    }
};

const validateVoice = (payload) => {
    if (payload.voice === undefined || payload.voice === null) {
        return;
    }
    if (!isObject(payload.voice)) {
        fail('voice must be an object.');
    }
    if (payload.voice.provider !== undefined && !VOICE_PROVIDERS.includes(payload.voice.provider)) {
        fail(`voice.provider must be one of ${VOICE_PROVIDERS.join(', ')}.`);
    }
    optionalText(payload.voice.voice, 'voice.voice', 100);
    const tempo = payload.voice.tempo;
    if (tempo !== undefined && (typeof tempo !== 'number' || tempo < 0.5 || tempo > 2)) {
        fail('voice.tempo must be a number between 0.5 and 2.');
    }
};

const onlyFields = (value, allowed, field) => {
    Object.keys(value).forEach((name) => {
        if (!allowed.has(name)) {
            fail(`${field}${name} is not allowed for ${STORY_TEMPLATE}.`);
        }
    });
};

const onlyOralFields = (value, allowed, field) => {
    Object.keys(value).forEach((name) => {
        if (!allowed.has(name)) {
            fail(`${field}${name} is not allowed for ${ORAL_TEMPLATE}.`);
        }
    });
};

// The cost and length checks every template shares (after its shape is
// checked). The USD comes first: each kind's length is derived from it, so a
// job over both is told about the money (plan §5). The refusals carry the
// numbers the screen shows (plan §7).
const assertCost = (cfg, cost) => {
    if (cost.cost_usd > cfg.maxCostUsd) {
        throw videoLimitsUtil.jobCostError({
            message: `Estimated cost ${cost.cost_usd} USD is over the limit of ${cfg.maxCostUsd} USD.`,
            estimateUsd: cost.cost_usd,
            maxUsd: cfg.maxCostUsd,
            estimateSeconds: cost.video_seconds,
            maxSeconds: cost.max_seconds
        });
    }
};

const assertLengthAndCost = (payload, cfg, cost) => {
    assertCost(cfg, cost);
    const maxVideoSeconds = cost.max_seconds;
    if (cost.video_seconds > maxVideoSeconds) {
        throw videoLimitsUtil.tooLongError({
            message: `The video would be about ${cost.video_seconds} seconds; at most ${maxVideoSeconds} seconds are allowed.`,
            estimateSeconds: cost.video_seconds,
            maxSeconds: maxVideoSeconds
        });
    }
};

// Writes the copy of the limits on the payload (stored with the job).
const withCopy = (payload, cfg, cost) => {
    payload.limits = videoLimitsUtil.snapshot(cfg.shared, cost.max_seconds);
    return {...cost, max_cost_usd: payload.limits.max_cost_usd, max_seconds: payload.limits.max_seconds, prices: payload.limits.prices};
};

// photo-story (plan §7). Returns the same shape as validateVideoJobPayload.
const validatePhotoStory = (payload, cfg) => {
    onlyFields(payload, STORY_FIELDS, '');
    if (payload.aspect !== undefined && !STORY_ASPECTS.includes(payload.aspect)) {
        fail(`aspect must be one of ${STORY_ASPECTS.join(', ')} for ${STORY_TEMPLATE} (or left out to follow the first photo).`);
    }
    // The shape takes up to the technical cap; the number this job's USD
    // allows (cfg.photoStoryMaxPhotos) is checked after the cost.
    const shapeMaxPhotos = videoLimitsUtil.TECH.maxPhotos;
    if (!Array.isArray(payload.scenes) || payload.scenes.length < 1 || payload.scenes.length > shapeMaxPhotos) {
        fail(`scenes must have 1-${shapeMaxPhotos} photos.`, 'VIDEO_JOB_TOO_LARGE');
    }
    uniqueKeys(payload.scenes, 'scenes');
    const assetIds = payload.scenes.map((scene, index) => {
        onlyFields(scene, STORY_SCENE_FIELDS, `scenes[${index}].`);
        const id = optionalAssetId(scene.image_asset_id, `scenes[${index}].image_asset_id`);
        if (!id) {
            fail(`scenes[${index}].image_asset_id is required.`);
        }
        return id;
    });

    const lines = payload.lines === undefined ? [] : payload.lines;
    if (!Array.isArray(lines) || lines.length > cfg.maxLines) {
        fail(`lines must have at most ${cfg.maxLines} entries.`, 'VIDEO_JOB_TOO_LARGE');
    }
    uniqueKeys(lines, 'lines');
    lines.forEach((line, index) => {
        onlyFields(line, STORY_LINE_FIELDS, `lines[${index}].`);
        if (typeof line.text !== 'string' || !line.text.trim() || line.text.length > cfg.maxLineChars) {
            fail(`lines[${index}].text must be 1-${cfg.maxLineChars} characters. Split long lines.`, 'VIDEO_JOB_LINE_TOO_LONG');
        }
    });

    validateVoice(payload);

    if (!cfg.i2vEnabled) {
        fail('Image-to-video is not enabled.', 'VIDEO_JOB_I2V_DISABLED');
    }
    const i2v = payload.i2v === undefined || payload.i2v === null ? {} : payload.i2v;
    if (!isObject(i2v)) {
        fail('i2v must be an object.');
    }
    onlyFields(i2v, STORY_I2V_FIELDS, 'i2v.');
    if (i2v.model !== undefined && (typeof i2v.model !== 'string' || !MODEL.test(i2v.model))) {
        fail('i2v.model must be a model name.');
    }
    optionalText(i2v.prompt, 'i2v.prompt', I2V_PROMPT_MAX);
    optionalChoice(i2v.resolution, 'i2v.resolution', RESOLUTIONS);
    if (i2v.resolution === undefined || i2v.resolution === null) {
        i2v.resolution = '720P';
    }
    if (i2v.duck_model_audio === undefined) {
        i2v.duck_model_audio = true;
    } else if (typeof i2v.duck_model_audio !== 'boolean') {
        fail('i2v.duck_model_audio must be true or false.');
    }
    if (i2v.people_consent !== true) {
        fail('A photo video needs the creator to confirm that the people in the photos agreed (i2v.people_consent).', 'VIDEO_JOB_PEOPLE_CONSENT_REQUIRED');
    }
    payload.i2v = i2v;

    const baseJobId = optionalAssetId(payload.base_job_id, 'base_job_id');

    // The narration not fitting the photos is a mismatch of the content (like
    // MEDIA_AVATAR_SCRIPT_TOO_LONG): told before any limit, since raising a
    // limit does not fix it.
    if (storyLayout(payload).tooLong) {
        fail('The narration is too long for these photos. Shorten it or add photos.', 'narration_too_long');
    }
    const cost = estimate(payload);
    assertCost(cfg, cost);
    if (payload.scenes.length > cfg.photoStoryMaxPhotos) {
        fail(`scenes must have 1-${cfg.photoStoryMaxPhotos} photos.`, 'VIDEO_JOB_TOO_LARGE');
    }
    assertLengthAndCost(payload, cfg, cost);

    return {payload, consentId: null, photoAssetId: null, baseJobId, assetIds: [...new Set(assetIds)], clipAssetId: null, estimate: withCopy(payload, cfg, cost)};
};

const nonNegativeNumber = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;

// The clip-presenter fields (allow-listed). Returns the video's asset id; the
// endpoint checks it is the caller's own video (video-asset-access.js).
const validateClip = (payload, lines, cfg) => {
    const clip = payload.clip;
    if (!isObject(clip)) {
        fail('clip must be an object.');
    }
    Object.keys(clip).forEach((field) => {
        if (!CLIP_FIELDS.has(field)) {
            fail(`clip.${field} is not allowed.`);
        }
    });
    const videoAssetId = optionalAssetId(clip.video_asset_id, 'clip.video_asset_id');
    if (!videoAssetId) {
        fail('clip.video_asset_id is required.');
    }
    if (!nonNegativeNumber(clip.duration_seconds) || clip.duration_seconds === 0) {
        fail('clip.duration_seconds must be a positive number.');
    }
    if (!Number.isSafeInteger(clip.size_bytes) || clip.size_bytes < 1) {
        fail('clip.size_bytes must be a positive integer.');
    }
    if (clip.size_bytes > cfg.clipMaxBytes) {
        fail(`The video is over ${Math.floor(cfg.clipMaxBytes / MIB)} MB.`, 'clip_too_large');
    }
    optionalChoice(clip.fit, 'clip.fit', CLIP_FITS);
    // The original sound is one level, 0 (muted) to 1 (as it is), like the media
    // job's original audio level. Left out: 0 when the guide talks, 1 when not
    // (front plan §5.1, decided 2026-11-29), written here so the worker gets it.
    if (clip.original_audio_volume === undefined || clip.original_audio_volume === null) {
        clip.original_audio_volume = lines.length ? 0 : 1;
    } else if (!nonNegativeNumber(clip.original_audio_volume) || clip.original_audio_volume > 1) {
        fail('clip.original_audio_volume must be a number from 0 to 1.');
    }
    if (clip.trim_start !== undefined && clip.trim_start !== null && !nonNegativeNumber(clip.trim_start)) {
        fail('clip.trim_start must be a number of seconds, 0 or more.');
    }
    if (clip.trim_end !== undefined && clip.trim_end !== null) {
        const start = typeof clip.trim_start === 'number' ? clip.trim_start : 0;
        if (!nonNegativeNumber(clip.trim_end) || clip.trim_end <= start || clip.trim_end > clip.duration_seconds) {
            fail('clip.trim_end must be after clip.trim_start and within the video.');
        }
    } else if (typeof clip.trim_start === 'number' && clip.trim_start >= clip.duration_seconds) {
        fail('clip.trim_start must be within the video.');
    }

    if ((payload.aspect ?? '9:16') !== '9:16') {
        fail('aspect must be 9:16 for clip-presenter.');
    }
    const [scene] = payload.scenes;
    if (payload.scenes.length !== 1 || scene.key !== CLIP_SCENE_KEY || Object.keys(scene).some(field => field !== 'key')) {
        fail(`clip-presenter takes exactly one scene: {key: '${CLIP_SCENE_KEY}'}.`);
    }
    optionalChoice(payload.captions, 'captions', CAPTIONS);
    if (lines.length > cfg.maxClipLines) {
        fail(`clip-presenter takes at most ${cfg.maxClipLines} lines.`, 'VIDEO_JOB_TOO_LARGE');
    }
    return videoAssetId;
};

/**
 * Validates the payload shape. Database checks (consent, base job) are done by
 * the endpoint with the ids this returns.
 *
 * @param {unknown} payload
 * @returns {{payload: object, consentId: string|null, photoAssetId: string|null, baseJobId: string|null, assetIds: string[], clipAssetId: string|null, estimate: object}}
 */
const validateVideoJobPayload = (payload) => {
    const cfg = limits();
    if (!isObject(payload)) {
        fail('payload must be an object.');
    }
    // Only Ghost writes the copy of the limits (withCopy).
    delete payload.limits;
    if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > MAX_PAYLOAD_BYTES) {
        fail(`payload must be at most ${MAX_PAYLOAD_BYTES} bytes.`);
    }

    if (typeof payload.template_id !== 'string' || !cfg.templateIds.includes(payload.template_id)) {
        fail('template_id is not an allowed template.', 'VIDEO_JOB_UNKNOWN_TEMPLATE');
    }
    if (payload.template_version !== undefined
        && (!Number.isSafeInteger(payload.template_version) || payload.template_version < 1)) {
        fail('template_version must be a positive integer.');
    }
    // photo-story has its own shapes (validatePhotoStory), so its message tells them.
    if (payload.template_id !== STORY_TEMPLATE && payload.aspect !== undefined && !ASPECTS.includes(payload.aspect)) {
        fail(`aspect must be one of ${ASPECTS.join(', ')}.`);
    }
    optionalText(payload.lang, 'lang', 16);
    // explainer (front docs/planning/explainer-video-plan.md): its own scene
    // types; the lines, voice and cost go through the checks below.
    const explainerAssetIds = payload.template_id === explainer.TEMPLATE ? explainer.validateExplainer(payload).assetIds : [];
    if (payload.template_id === STORY_TEMPLATE) {
        return validatePhotoStory(payload, cfg);
    }
    if (payload.template_id === ORAL_TEMPLATE) {
        return validateOralVideo(payload, cfg);
    }

    if (!Array.isArray(payload.scenes) || payload.scenes.length < 1 || payload.scenes.length > cfg.maxScenes) {
        fail(`scenes must have 1-${cfg.maxScenes} entries.`, 'VIDEO_JOB_TOO_LARGE');
    }
    const sceneKeys = uniqueKeys(payload.scenes, 'scenes');
    const sceneAssetIds = [];
    payload.scenes.forEach((scene, index) => {
        const imageAssetId = optionalAssetId(scene.image_asset_id, `scenes[${index}].image_asset_id`);
        if (imageAssetId) {
            sceneAssetIds.push(imageAssetId);
        }
        optionalText(scene.kicker, `scenes[${index}].kicker`, 100);
        optionalText(scene.title, `scenes[${index}].title`, 200);
        optionalText(scene.body, `scenes[${index}].body`, 1000);
        if (scene.pan !== undefined && (typeof scene.pan !== 'number' || !Number.isFinite(scene.pan) || Math.abs(scene.pan) > 1)) {
            fail(`scenes[${index}].pan must be a number between -1 and 1.`);
        }
    });

    const lines = payload.lines === undefined ? [] : payload.lines;
    if (!Array.isArray(lines) || lines.length > cfg.maxLines) {
        fail(`lines must have at most ${cfg.maxLines} entries.`, 'VIDEO_JOB_TOO_LARGE');
    }
    uniqueKeys(lines, 'lines');
    lines.forEach((line, index) => {
        if (typeof line.scene_key !== 'string' || !sceneKeys.has(line.scene_key)) {
            fail(`lines[${index}].scene_key must name a scene.`);
        }
        if (typeof line.text !== 'string' || !line.text.trim() || line.text.length > cfg.maxLineChars) {
            // A line is one voice clip; long
            // text is refused so the person splits it (the runner never cuts it).
            fail(`lines[${index}].text must be 1-${cfg.maxLineChars} characters. Split long lines.`, 'VIDEO_JOB_LINE_TOO_LONG');
        }
    });

    const isClip = payload.template_id === CLIP_TEMPLATE;
    if (!isClip && payload.clip !== undefined && payload.clip !== null) {
        fail('clip is only for clip-presenter.');
    }
    const clipAssetId = isClip ? validateClip(payload, lines, cfg) : null;
    validateGen(payload, cfg);

    validateVoice(payload);

    // avatar: absent / null = no presenter at all. With a photo it may be a still
    // presenter (lipsync false; a talking face is refused). `motion` is the
    // presenter's movement preset, chosen by the screen (a slug, not free code).
    let consentId = null;
    let photoAssetId = null;
    if (payload.avatar !== undefined && payload.avatar !== null) {
        const avatar = payload.avatar;
        if (!isObject(avatar)) {
            fail('avatar must be an object or null.');
        }
        photoAssetId = optionalAssetId(avatar.photo_asset_id, 'avatar.photo_asset_id');
        consentId = optionalAssetId(avatar.consent_id, 'avatar.consent_id');
        if (avatar.placement !== undefined && !PLACEMENTS.includes(avatar.placement)) {
            fail(`avatar.placement must be one of ${PLACEMENTS.join(', ')}.`);
        }
        if (avatar.motion !== undefined && avatar.motion !== null
            && (typeof avatar.motion !== 'string' || !SLUG.test(avatar.motion))) {
            fail('avatar.motion must be a preset name.');
        }
        if (avatar.lipsync !== undefined && typeof avatar.lipsync !== 'boolean') {
            fail('avatar.lipsync must be true or false.');
        }
        // The talking face (Wan3 lip-sync) was removed from the video worker
        // (front video-i2v-plan.md §7); it comes back as a media job. A still
        // presenter (lipsync false or absent) is still allowed.
        if (avatar.lipsync === true) {
            fail('Talking-face video was removed. Use a still presenter (lipsync false).', 'VIDEO_JOB_LIPSYNC_REMOVED');
        }
    }

    const baseJobId = optionalAssetId(payload.base_job_id, 'base_job_id');

    const cost = estimate(payload);
    // The USD first (plan §5): a job over both is told about the money.
    assertCost(cfg, cost);
    const maxVideoSeconds = cost.max_seconds;
    // The video alone (trimmed) over the limit is the video's fault; only when
    // the lines push it over is it narration_too_long.
    const clipOnly = isClip ? wholeSeconds(clipSeconds(payload.clip)) : 0;
    if (clipOnly > maxVideoSeconds) {
        throw videoLimitsUtil.tooLongError({
            message: `The video is about ${clipOnly} seconds after the trim; at most ${maxVideoSeconds} seconds are allowed.`,
            estimateSeconds: clipOnly,
            maxSeconds: maxVideoSeconds
        });
    }
    if (isClip && cost.video_seconds > maxVideoSeconds) {
        throw videoLimitsUtil.tooLongError({
            message: `With the lines the video would be about ${cost.video_seconds} seconds; at most ${maxVideoSeconds} seconds are allowed.`,
            code: 'narration_too_long',
            estimateSeconds: cost.video_seconds,
            maxSeconds: maxVideoSeconds
        });
    }
    assertLengthAndCost(payload, cfg, cost);

    // Every gallery asset the worker will read. The endpoint checks that the
    // creator may use each one (utils/video-asset-access.js).
    const assetIds = [...new Set([...sceneAssetIds, ...explainerAssetIds, photoAssetId].filter(Boolean))];

    return {payload, consentId, photoAssetId, baseJobId, assetIds, clipAssetId, estimate: withCopy(payload, cfg, cost)};
};

module.exports = {
    validateVideoJobPayload,
    estimate,
    copyOf,
    maxSecondsOf,
    videoSeconds,
    genSeconds,
    limits
};
