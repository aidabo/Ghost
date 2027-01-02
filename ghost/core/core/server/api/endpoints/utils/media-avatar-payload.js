const errors = require('@tryghost/errors');
const {limits: videoLimits} = require('./video-job-payload');
const videoLimitsUtil = require('./video-limits');

// The `avatar` input of a `media_avatar` media job (front repo
// docs/planning/video-i2v-plan.md §8, §8.1, PR 6a-G): a presenter (a news
// avatar profile, or an uploaded photo) talks in a circle over the creator's
// own video. Ghost checks the shape, counts the cost (voice lines and the
// talking-face seconds sent to Wan3) and refuses what is over the per-job cap
// shared with video jobs (VIDEO_JOB_MAX_COST_USD). The cost and length limits
// and the prices come from utils/video-limits.js; the estimate stored on the
// job carries a copy of them (max_cost_usd, max_seconds, prices) that the media
// runner checks against (front docs/planning/video-limits-simplify-plan.md §6).

const JOB_TYPES = ['media_translation', 'media_avatar'];
const AVATAR_JOB_TYPE = 'media_avatar';
const ID = /^[a-f0-9]{24}$/;
const VOICE = /^[A-Za-z0-9 _.-]{1,64}$/;
const TONE_MAX = 500;
const ASPECTS = ['16:9', '9:16'];
const FITS = ['cover', 'contain-blur'];
const CAPTIONS = ['none', 'narration'];
const VOICE_PROVIDERS = ['qwen'];
// Which part of the narration gets a talking face (front docs/planning/
// talking-video-flow-plan.md §5): `all` every sentence (the old behaviour and
// the default for a request without the field), `first` the first sentence
// only (the face is made only for it; after it no circle is shown, the voice
// and the captions go on), `first_last` the first and the last sentence (one
// sentence is not counted twice), `none` no face (the voice and the captions
// still run the whole way; the presenter is omitted — sending one is refused).
// A "sentence" is one entry of `lines` (the dialog asks for one sentence per
// line, and the runner joins and times the narration line by line), so `first`
// is the whole of lines[0], even if a creator wrote two sentences on it;
// without a script `first` is the first segment of the transcription and
// `first_last` the first and the last segment.
const FACE_SCOPES = ['all', 'first', 'first_last', 'none'];
const FIELDS = new Set(['video_asset_id', 'presenter', 'lines', 'voice', 'original_audio_volume', 'captions', 'trim_start', 'trim_end',
    'aspect', 'fit', 'source_duration_seconds', 'base_job_id', 'face_scope']);
const PRESENTER_FIELDS = new Set(['profile_id', 'photo_asset_id', 'people_consent']);
const VOICE_FIELDS = new Set(['provider', 'voice', 'tone', 'speed']);
// Wan3 makes 2 to 15 seconds per call (news lipsync-model-catalog max_seconds).
// The runner joins the lines into one narration and sends it in chunks of up
// to 15 s cut between sentences (front docs/planning/
// media-avatar-continuous-lipsync-plan.md 3.3); a line over 15 s is split at
// its quietest point, so a line may be up to 30 s.
const FACE_MIN_SECONDS = 2;
const CHUNK_MAX_SECONDS = 15;
const LINE_MAX_SECONDS = 30;
// The narration: 0.3 s before the first line, 0.3 s between lines (plan 3.2).
const NARRATION_LEAD_SECONDS = 0.3;
const NARRATION_GAP_SECONDS = 0.3;
// Estimate: lines are packed into chunks of up to 15 s (with their gaps), as
// the runner does; a line over 15 s takes ceil(s / 15) chunks. Without a
// script a chunk is taken as 13 s. Each Wan3 call is the chunk rounded up
// plus 1 s (Wan3 delays the voice by up to ~0.8 s, plan 10.1), so about
// 1.5 s more per chunk.
const ESTIMATE_CHUNK_SECONDS = 13;
const ESTIMATE_EXTRA_SECONDS_PER_CHUNK = 1.5;
// "Cut about N characters": English counts words (about 6 characters a word).
const CHARS_PER_WORD = {en: 6};
const DEFAULT_SPEED = 0.85;
// Without a script the runner writes the lines from the video's own speech:
// about one line per 10 s of video.
const SECONDS_PER_TRANSCRIBED_LINE = 10;

const CHARS_PER_SECOND = {ja: 7, zh: 4.5, ko: 6};
const DEFAULT_CHARS_PER_SECOND = 14;
// A narration up to this much longer than the (trimmed) video is still made:
// the runner holds the video's last frame for the extra seconds (the voice,
// the lip sync and the captions are all kept). Longer is refused (plan 4.1,
// the user's decision of 2026-12-03). The same number is in the dialog and the
// runner (front SCRIPT_OVER_GRACE_SECONDS); a constant, not an env.
const SCRIPT_OVER_GRACE_SECONDS = 5;

const limits = () => {
    const video = videoLimits();
    const shared = video.shared;
    return {
        maxCostUsd: shared.max_cost_usd,
        voiceLineCostUsd: shared.prices.voice_line_usd,
        maxLines: shared.max_clip_lines,
        maxLineChars: video.maxLineChars,
        // Wan3's list price, 0.05 USD a second (plan §11 decision 3).
        faceSecondCostUsd: shared.prices.face_second_usd,
        maxVideoSeconds: shared.max_seconds.media_avatar,
        // With the face limited to the first line (`first`), the first and last
        // lines (`first_last`) or no face (`none`), the length is no longer
        // bounded by the face seconds: the longest voice-only video (the
        // technical cap unless one job's USD is tiny). The cost (the face of
        // those lines + the voice) is still checked against the per-job cap.
        maxFirstScopeSeconds: shared.max_seconds.voice_only,
        shared
    };
};

const fail = (message, code = 'MEDIA_AVATAR_INVALID_INPUT') => {
    throw new errors.ValidationError({message, code});
};

const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const onlyFields = (value, allowed, field) => {
    Object.keys(value).forEach((key) => {
        if (!allowed.has(key)) {
            fail(`${field}.${key} is not a known field.`);
        }
    });
};

const optionalNumber = (value, field, min, max) => {
    if (value === undefined || value === null) {
        return null;
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
        fail(`${field} must be a number between ${min} and ${max}.`);
    }
    return value;
};

const choice = (value, field, choices, fallback) => {
    if (value === undefined || value === null) {
        return fallback;
    }
    if (!choices.includes(value)) {
        fail(`${field} must be one of ${choices.join(', ')}.`);
    }
    return value;
};

const charsPerSecond = (lang) => {
    const base = String(lang || '').toLowerCase().split(/[-_]/)[0];
    return CHARS_PER_SECOND[base] || DEFAULT_CHARS_PER_SECOND;
};

const lineSeconds = (text, rate) => [...text.trim()].length / rate;

const round1 = value => Math.round(value * 10) / 10;

/**
 * The joined narration of a script (lead + lines + gaps) and the chunks the
 * runner sends to Wan3 for it (lines packed in order up to 15 s). The cost
 * estimate and the length check both use this.
 */
const narrationPlan = (lines, rate) => {
    let seconds = 0;
    let chunks = 0;
    let span = Infinity;
    lines.forEach((line, index) => {
        const speech = lineSeconds(line.text, rate);
        const step = (index === 0 ? NARRATION_LEAD_SECONDS : NARRATION_GAP_SECONDS) + speech;
        seconds += step;
        if (speech > CHUNK_MAX_SECONDS) {
            chunks += Math.ceil(speech / CHUNK_MAX_SECONDS);
            span = Infinity;
        } else if (span + step <= CHUNK_MAX_SECONDS) {
            span += step;
        } else {
            chunks += 1;
            span = step;
        }
    });
    return {seconds, chunks};
};

const narrationSeconds = (lines, rate) => narrationPlan(lines, rate).seconds;

const money = value => Math.round(value * 10000) / 10000;

/** Face seconds sent to Wan3 for `seconds` of narration in `chunks` calls. */
const chunkedFaceSeconds = (seconds, chunks) => Math.max(FACE_MIN_SECONDS, Math.ceil(seconds + chunks * ESTIMATE_EXTRA_SECONDS_PER_CHUNK - 1e-9));

/** The longest (trimmed) video of a face scope. */
const maxSecondsOf = (cfg, faceScope) => (faceScope === 'all' ? cfg.maxVideoSeconds : cfg.maxFirstScopeSeconds);

/**
 * The job type of a create request. Anything but the two known types is
 * refused; no type is a translation (the old default).
 */
const normalizeJobType = (value) => {
    if (value === undefined || value === null || value === '') {
        return 'media_translation';
    }
    if (!JOB_TYPES.includes(value)) {
        fail(`job_type must be one of ${JOB_TYPES.join(', ')}.`, 'MEDIA_JOB_INVALID_TYPE');
    }
    return value;
};

/**
 * The job types a runner can process (claim `job_types`). A runner that sends
 * none is an old one: it gets translations only, never an avatar job it would
 * treat as a translation.
 */
const claimableJobTypes = (value) => {
    if (value === undefined || value === null || value === '') {
        return ['media_translation'];
    }
    const list = (Array.isArray(value) ? value : String(value).split(','))
        .map(item => String(item).trim())
        .filter(Boolean);
    // Named types must all be known: a typo is refused, never read as an old
    // runner (which would hand it translations it cannot process).
    const unknown = list.filter(item => !JOB_TYPES.includes(item));
    if (!list.length || unknown.length) {
        fail(`job_types must name only ${JOB_TYPES.join(', ')}.`, 'MEDIA_JOB_INVALID_TYPE');
    }
    return [...new Set(list)];
};

/**
 * Seconds and cost of an avatar job (an upper bound: nothing is cached yet).
 * With lines: the runner joins them into one narration and sends it to Wan3
 * in chunks of up to 15 s cut between lines (narrationPlan).
 * Without lines: the runner transcribes the video, so the whole (trimmed)
 * video may be spoken.
 * The voice is made for every line whatever the face scope; the face only for
 * the scope's lines (`first`: the first line; without a script, one chunk of
 * the transcription).
 */
const estimate = (avatar, lang) => {
    const cfg = limits();
    const rate = charsPerSecond(lang) * (avatar.voice.speed || DEFAULT_SPEED);
    let lines;
    let spoken;
    let chunks;
    if (avatar.lines.length) {
        lines = avatar.lines.length;
        ({seconds: spoken, chunks} = narrationPlan(avatar.lines, rate));
    } else {
        spoken = avatar.used_seconds;
        lines = Math.max(1, Math.ceil(spoken / SECONDS_PER_TRANSCRIBED_LINE));
        chunks = Math.max(1, Math.ceil(spoken / ESTIMATE_CHUNK_SECONDS));
    }
    let faceSeconds = chunkedFaceSeconds(spoken, chunks);
    if (avatar.face_scope === 'none') {
        faceSeconds = 0;
    } else if (avatar.face_scope === 'first') {
        if (avatar.lines.length) {
            const first = narrationPlan(avatar.lines.slice(0, 1), rate);
            faceSeconds = chunkedFaceSeconds(first.seconds, first.chunks);
        } else {
            // Without a script the first sentence is the first segment of
            // the transcription, unknown here: one chunk. ceil(13 + 1.5) =
            // 15 s is what the runner asks Wan3 for at most in one call (its
            // chunks are up to 14 s, asked as ceil(14 + 1) = 15 s). A first
            // segment over 14 s (rare) takes two calls; the runner checks
            // the real seconds against the per-job cap before sending.
            faceSeconds = chunkedFaceSeconds(Math.min(spoken, ESTIMATE_CHUNK_SECONDS), 1);
        }
    } else if (avatar.face_scope === 'first_last') {
        if (avatar.lines.length) {
            const first = narrationPlan(avatar.lines.slice(0, 1), rate);
            const last = avatar.lines.length > 1 ? narrationPlan(avatar.lines.slice(-1), rate) : null;
            faceSeconds = chunkedFaceSeconds(first.seconds, first.chunks)
                + (last ? chunkedFaceSeconds(last.seconds, last.chunks) : 0);
        } else {
            const firstSeconds = Math.min(spoken, ESTIMATE_CHUNK_SECONDS);
            const lastSeconds = spoken > ESTIMATE_CHUNK_SECONDS ? Math.min(spoken - firstSeconds, ESTIMATE_CHUNK_SECONDS) : 0;
            faceSeconds = chunkedFaceSeconds(firstSeconds, 1) + (lastSeconds ? chunkedFaceSeconds(lastSeconds, 1) : 0);
        }
    }
    const voiceUsd = money(lines * cfg.voiceLineCostUsd);
    const faceUsd = money(faceSeconds * cfg.faceSecondCostUsd);
    return {
        voice_lines: lines,
        face_scope: avatar.face_scope,
        narration_seconds: round1(spoken),
        // Seconds the runner holds the video's last frame when the narration
        // runs past the video (within SCRIPT_OVER_GRACE_SECONDS); 0 otherwise.
        hold_seconds: round1(Math.max(0, spoken - avatar.used_seconds)),
        face_seconds: faceSeconds,
        voice_usd: voiceUsd,
        face_usd: faceUsd,
        total_usd: money(voiceUsd + faceUsd),
        // The copy of the limits the runner checks against (plan §6).
        max_cost_usd: cfg.maxCostUsd,
        max_seconds: maxSecondsOf(cfg, avatar.face_scope),
        prices: {
            face_second_usd: cfg.faceSecondCostUsd,
            voice_line_usd: cfg.voiceLineCostUsd
        }
    };
};

/**
 * Checks and normalizes `avatar`. The presenter's image is NOT taken from the
 * request: the endpoint resolves it from the profile or the gallery asset.
 *
 * @param {object} input the request's `avatar`
 * @param {{lang?: string}} options lang = the job's target_lang (the voice language)
 * @returns {{avatar: object, videoAssetId: string|null, profileId: string|null, photoAssetId: string|null, baseJobId: string|null, estimate: object}}
 */
const validateMediaAvatarInput = (input, {lang} = {}) => {
    const cfg = limits();
    if (!isObject(input)) {
        fail('A media_avatar job needs an `avatar` object.');
    }
    onlyFields(input, FIELDS, 'avatar');

    // The video is a gallery asset: the endpoint checks it is the creator's
    // own (assertOwnVideo, as clip-presenter) and takes its URL and file name
    // from the asset row. Without it (a front from before video_asset_id) the
    // endpoint finds the creator's own asset by the request's file_url.
    const videoAssetId = input.video_asset_id ?? null;
    if (videoAssetId !== null && (typeof videoAssetId !== 'string' || !ID.test(videoAssetId))) {
        fail('avatar.video_asset_id must be the gallery id of your own video.');
    }

    const faceScope = choice(input.face_scope, 'avatar.face_scope', FACE_SCOPES, 'all');
    const presenter = input.presenter;
    let profileId = null;
    let photoAssetId = null;
    if (faceScope === 'none') {
        if (presenter !== undefined && presenter !== null) {
            fail('avatar.presenter must be omitted when avatar.face_scope is none.');
        }
    } else {
        if (!isObject(presenter)) {
            fail('avatar.presenter is required unless avatar.face_scope is none.');
        }
        onlyFields(presenter, PRESENTER_FIELDS, 'avatar.presenter');
        profileId = presenter.profile_id || null;
        photoAssetId = presenter.photo_asset_id || null;
        if (Boolean(profileId) === Boolean(photoAssetId)) {
            fail('avatar.presenter needs exactly one of profile_id or photo_asset_id.');
        }
        if (profileId && (typeof profileId !== 'string' || !ID.test(profileId))) {
            fail('avatar.presenter.profile_id must be an avatar profile id.');
        }
        if (photoAssetId && (typeof photoAssetId !== 'string' || !ID.test(photoAssetId))) {
            fail('avatar.presenter.photo_asset_id must be a gallery asset id.');
        }
        if (presenter.people_consent !== undefined && typeof presenter.people_consent !== 'boolean') {
            fail('avatar.presenter.people_consent must be true or false.');
        }
        // An uploaded photo is sent to an AI abroad: the creator must confirm the
        // person in it agreed (plan §5, §8.1). A registered profile was approved
        // (rights_status) when it was registered.
        if (photoAssetId && presenter.people_consent !== true) {
            fail('A presenter photo needs the creator to confirm that the person in it agreed (avatar.presenter.people_consent).', 'MEDIA_AVATAR_PEOPLE_CONSENT_REQUIRED');
        }
    }

    const rawLines = input.lines === undefined || input.lines === null ? [] : input.lines;
    if (!Array.isArray(rawLines)) {
        fail('avatar.lines must be a list.');
    }
    if (rawLines.length > cfg.maxLines) {
        fail(`avatar.lines may have at most ${cfg.maxLines} lines.`, 'MEDIA_AVATAR_TOO_LARGE');
    }
    const lines = rawLines.map((line, index) => {
        const text = isObject(line) ? line.text : line;
        if (typeof text !== 'string' || !text.trim() || text.length > cfg.maxLineChars) {
            fail(`avatar.lines[${index}] must be a text of 1 to ${cfg.maxLineChars} characters.`);
        }
        return {text: text.trim()};
    });

    const voice = isObject(input.voice) ? input.voice : {};
    if (input.voice !== undefined && !isObject(input.voice)) {
        fail('avatar.voice must be an object.');
    }
    onlyFields(voice, VOICE_FIELDS, 'avatar.voice');
    const provider = choice(voice.provider, 'avatar.voice.provider', VOICE_PROVIDERS, 'qwen');
    if (voice.voice !== undefined && voice.voice !== null && (typeof voice.voice !== 'string' || !VOICE.test(voice.voice))) {
        fail('avatar.voice.voice must be a voice name.');
    }
    if (voice.tone !== undefined && voice.tone !== null && (typeof voice.tone !== 'string' || voice.tone.length > TONE_MAX)) {
        fail(`avatar.voice.tone must be a text of at most ${TONE_MAX} characters.`);
    }
    const speed = optionalNumber(voice.speed, 'avatar.voice.speed', 0.5, 2) ?? DEFAULT_SPEED;

    const sourceSeconds = optionalNumber(input.source_duration_seconds, 'avatar.source_duration_seconds', 0.1, 24 * 3600);
    if (sourceSeconds === null) {
        fail('avatar.source_duration_seconds (the length of the video) is required.');
    }
    const trimStart = optionalNumber(input.trim_start, 'avatar.trim_start', 0, sourceSeconds) ?? 0;
    const trimEnd = optionalNumber(input.trim_end, 'avatar.trim_end', 0, sourceSeconds) ?? sourceSeconds;
    if (trimEnd - trimStart < 1) {
        fail('avatar.trim_end must be at least 1 second after avatar.trim_start.');
    }
    const usedSeconds = trimEnd - trimStart;

    const baseJobId = input.base_job_id || null;
    if (baseJobId && (typeof baseJobId !== 'string' || !ID.test(baseJobId))) {
        fail('avatar.base_job_id must be a media job id.');
    }

    const avatar = {
        video_asset_id: videoAssetId,
        presenter: faceScope === 'none' ? null : {
            profile_id: profileId,
            photo_asset_id: photoAssetId,
            people_consent: presenter.people_consent === true
        },
        lines,
        voice: {
            provider,
            voice: voice.voice || null,
            tone: voice.tone || null,
            speed
        },
        // With a script the original sound is off by default (§8.1).
        original_audio_volume: optionalNumber(input.original_audio_volume, 'avatar.original_audio_volume', 0, 1) ?? (lines.length ? 0 : 1),
        // Captions on unless asked off, as the dialog (plan 5.4).
        captions: choice(input.captions, 'avatar.captions', CAPTIONS, 'narration'),
        trim_start: trimStart,
        trim_end: trimEnd,
        aspect: choice(input.aspect, 'avatar.aspect', ASPECTS, '9:16'),
        fit: choice(input.fit, 'avatar.fit', FITS, 'contain-blur'),
        source_duration_seconds: sourceSeconds,
        used_seconds: usedSeconds,
        face_scope: faceScope,
        base_job_id: baseJobId
    };

    // A line over 30 s cannot be split into two Wan3 calls: refused.
    const rate = charsPerSecond(lang) * speed;
    lines.forEach((line, index) => {
        if (lineSeconds(line.text, rate) > LINE_MAX_SECONDS) {
            fail(`avatar.lines[${index}] is too long for the avatar to say at once (${LINE_MAX_SECONDS} s); split it.`, 'MEDIA_AVATAR_LINE_TOO_LONG');
        }
    });

    // A narration more than SCRIPT_OVER_GRACE_SECONDS longer than the (trimmed)
    // video is refused before anything is made, with the numbers the dialog
    // shows (plan 4.1); up to that, the runner holds the last frame. Without a
    // script the runner checks the real voice.
    const narration = lines.length ? narrationSeconds(lines, rate) : 0;
    if (lines.length) {
        if (narration > usedSeconds + SCRIPT_OVER_GRACE_SECONDS + 1e-9) {
            const over = narration - usedSeconds;
            const base = String(lang || '').toLowerCase().split(/[-_]/)[0];
            // The characters to cut so that it fits within the grace. From the
            // unrounded seconds, at least 1 (never "cut 0 characters").
            const overChars = Math.max(1, Math.ceil((over - SCRIPT_OVER_GRACE_SECONDS) * rate / (CHARS_PER_WORD[base] || 1) - 1e-9));
            // Always past the grace in the text: 5.01 s is not rounded to "5 s"
            // (which the message says is made).
            const overSeconds = Math.max(round1(SCRIPT_OVER_GRACE_SECONDS + 0.1), round1(over));
            const unit = CHARS_PER_WORD[base] ? 'words' : 'characters';
            throw new errors.ValidationError({
                message: `The narration (about ${round1(narration)} s) is about ${overSeconds} s longer than the video (${round1(usedSeconds)} s); up to ${SCRIPT_OVER_GRACE_SECONDS} s longer is made by holding the last frame. Cut about ${overChars} ${unit} from the script, or use a longer part of the video.`,
                code: 'MEDIA_AVATAR_SCRIPT_TOO_LONG',
                errorDetails: {
                    narration_seconds: round1(narration),
                    video_seconds: round1(usedSeconds),
                    over_seconds: overSeconds,
                    over_chars: overChars
                }
            });
        }
    }

    // The limits after the script check: a narration longer than the video is
    // fixed in the script or the video, never by raising a limit (plan §7).
    // The USD first: the length is derived from it (plan §5).
    // The finished video is as long as the narration when it runs past the
    // video (the last frame is held): the limits count those seconds too. The
    // face (the cost) is already counted from the narration.
    const cost = estimate(avatar, lang);
    const outputSeconds = usedSeconds + Math.max(0, narration - usedSeconds);
    const maxSeconds = maxSecondsOf(cfg, faceScope);
    if (cost.total_usd > cfg.maxCostUsd) {
        throw videoLimitsUtil.jobCostError({
            estimateUsd: cost.total_usd,
            maxUsd: cfg.maxCostUsd,
            estimateSeconds: round1(outputSeconds),
            maxSeconds
        });
    }
    if (outputSeconds > maxSeconds) {
        throw videoLimitsUtil.tooLongError({
            message: `The video may be at most ${maxSeconds} seconds (after trimming, with the held last frame).`,
            estimateSeconds: round1(outputSeconds),
            maxSeconds
        });
    }
    return {avatar, videoAssetId, profileId, photoAssetId, baseJobId, estimate: cost};
};

module.exports = {
    JOB_TYPES,
    AVATAR_JOB_TYPE,
    normalizeJobType,
    claimableJobTypes,
    validateMediaAvatarInput,
    estimate,
    narrationSeconds,
    narrationPlan,
    SCRIPT_OVER_GRACE_SECONDS,
    FACE_SCOPES,
    limits
};
