const errors = require('@tryghost/errors');
const logging = require('@tryghost/logging');

// The one place for the cost and length limits of video jobs and media_avatar
// jobs (front repo docs/planning/video-limits-simplify-plan.md §4, §5, §11).
//
// A person decides only two amounts (Ghost env, read here and in
// video-job-budget.js):
//   VIDEO_JOB_MAX_COST_USD          one job (default 7 USD)
//   VIDEO_JOB_MONTHLY_MAX_COST_USD  the month (video-job-budget.js, 30 USD)
// Everything else comes from them:
//   - prices: the code's table below; an env value overrides one (Ghost only)
//   - the longest video of each kind = min(the technical cap, one job's USD
//     divided by what one second costs), so the screen can say "N seconds
//     more" before sending
//   - photos for a photo story = what that length needs ((N - 1) x 15 s)
// The old length envs (VIDEO_JOB_MAX_SECONDS, VIDEO_JOB_MAX_CLIP_LINES,
// VIDEO_JOB_PHOTO_STORY_MAX_PHOTOS) are not needed any more. When one is
// still set the SMALLER value wins, so a tenant never gets looser limits than
// before (plan §9).
//
// media_translation (a long video's translation) is outside all of this: it
// never passes here (social-ai-media-jobs.js add).

const DEFAULT_MAX_COST_USD = 7;

// Code prices (USD). 1080P costs 1.5x 720P (the provider's price ratio). The
// face is Wan3 (480P) at its list price, 0.05 USD a second (plan §11 decision
// 3). One voice line is 0.002 (more than the list price; decision 8).
const PRICES = {
    i2vSecondUsd: {env: 'VIDEO_JOB_I2V_SECOND_COST_USD', value: 0.10},
    faceSecondUsd: {env: 'MEDIA_AVATAR_FACE_SECOND_COST_USD', value: 0.05},
    voiceLineUsd: {env: 'VIDEO_JOB_VOICE_LINE_COST_USD', value: 0.002}
};
const RESOLUTION_RATE = {'720P': 1, '1080P': 1.5};
const RESOLUTIONS = Object.keys(RESOLUTION_RATE);

// Technical caps (not cost): changed by a code PR, never by env (decision 4).
//   maxVideoSeconds  one finished video (render time, the 500 MB file, the runner)
//   maxPhotos        a photo story's photos (payload size)
//   maxLines         lines of a clip-presenter / an avatar job
//   i2vClipSeconds   one Wan i2v / t2v call (2-15 s)
//   faceChunkSeconds one Wan3 call (voice up to 15 s)
const TECH = {
    maxVideoSeconds: 180,
    maxPhotos: 20,
    maxLines: 60,
    i2vClipSeconds: 15,
    faceChunkSeconds: 15
};

// The voice of a narrated video: about one line per 10 s of speech.
const SECONDS_PER_VOICE_LINE = 10;

const LEGACY_LENGTH_ENVS = ['VIDEO_JOB_MAX_SECONDS', 'VIDEO_JOB_MAX_CLIP_LINES', 'VIDEO_JOB_PHOTO_STORY_MAX_PHOTOS'];

// An unset OR empty variable means the default (Number('') would be 0).
const envNumber = (name) => {
    const raw = process.env[name];
    if (raw === undefined || String(raw).trim() === '') {
        return null;
    }
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : null;
};

const withEnv = (name, fallback) => envNumber(name) ?? fallback;
const atMost = (value, name) => {
    const old = envNumber(name);
    return old === null ? value : Math.min(value, old);
};

const money = value => Math.round(value * 10000) / 10000;

let warnedLegacy = false;
// Once per process: names only, never the values.
const warnLegacyOnce = () => {
    if (warnedLegacy) {
        return;
    }
    warnedLegacy = true;
    const set = LEGACY_LENGTH_ENVS.filter(name => envNumber(name) !== null);
    if (set.length) {
        logging.warn(`[video-limits] ${set.join(', ')} ${set.length === 1 ? 'is' : 'are'} no longer needed: the lengths come from VIDEO_JOB_MAX_COST_USD. While set, the smaller value is used.`);
    }
};

/** One job's cap in USD (VIDEO_JOB_MAX_COST_USD, default 7). */
const maxCostUsd = () => withEnv('VIDEO_JOB_MAX_COST_USD', DEFAULT_MAX_COST_USD);

/** The price table, env overrides applied (USD). */
const prices = () => ({
    i2v_second_usd: withEnv(PRICES.i2vSecondUsd.env, PRICES.i2vSecondUsd.value),
    face_second_usd: withEnv(PRICES.faceSecondUsd.env, PRICES.faceSecondUsd.value),
    voice_line_usd: withEnv(PRICES.voiceLineUsd.env, PRICES.voiceLineUsd.value),
    resolution_rate: {...RESOLUTION_RATE}
});

// The longest video whose estimate fits in `capUsd` at `perSecondUsd`, at
// most `techSeconds`.
const secondsFor = (capUsd, perSecondUsd, techSeconds) => (perSecondUsd > 0
    ? Math.min(techSeconds, Math.floor((capUsd / perSecondUsd) + 1e-9))
    : techSeconds);

/**
 * The limits of a job made now: one job's USD, the prices and, for each kind
 * of video, its longest length.
 *
 *   max_seconds.media_avatar  the trimmed video of an avatar job
 *   max_seconds.i2v[res]      a photo story / photo or text to video at res
 *   max_seconds.voice_only    memories / intro / clip-presenter (voice only:
 *                             the technical cap unless one job's USD is tiny)
 *
 * @param {{maxCostUsd?: number}} [options] another one-job cap (tests)
 */
const videoLimits = ({maxCostUsd: cap = maxCostUsd()} = {}) => {
    warnLegacyOnce();
    const price = prices();
    const voicePerSecond = price.voice_line_usd / SECONDS_PER_VOICE_LINE;
    const techSeconds = atMost(TECH.maxVideoSeconds, 'VIDEO_JOB_MAX_SECONDS');
    const i2v = Object.fromEntries(RESOLUTIONS.map(res => [
        res,
        secondsFor(cap, (price.i2v_second_usd * RESOLUTION_RATE[res]) + voicePerSecond, techSeconds)
    ]));
    const photos = Math.min(TECH.maxPhotos, Math.ceil(i2v['720P'] / TECH.i2vClipSeconds) + 1);
    return {
        max_cost_usd: cap,
        prices: price,
        max_seconds: {
            media_avatar: secondsFor(cap, price.face_second_usd + voicePerSecond, techSeconds),
            i2v,
            voice_only: secondsFor(cap, voicePerSecond, techSeconds)
        },
        max_photos: atMost(photos, 'VIDEO_JOB_PHOTO_STORY_MAX_PHOTOS'),
        max_clip_lines: atMost(TECH.maxLines, 'VIDEO_JOB_MAX_CLIP_LINES'),
        tech: {
            max_video_seconds: TECH.maxVideoSeconds,
            max_photos: TECH.maxPhotos,
            max_lines: TECH.maxLines,
            i2v_clip_seconds: TECH.i2vClipSeconds,
            face_chunk_seconds: TECH.faceChunkSeconds
        }
    };
};

const resolutionOf = value => (RESOLUTION_RATE[value] ? value : '720P');

/**
 * The copy of the limits written on a job when it is accepted (plan §6). The
 * runner / worker compare against this, so changing env later never fails a
 * job that was already accepted.
 */
const snapshot = (limits, maxSeconds) => ({
    max_cost_usd: limits.max_cost_usd,
    max_seconds: maxSeconds,
    prices: {...limits.prices, resolution_rate: {...limits.prices.resolution_rate}}
});

/** The copy's one-job cap, or the current one for a job made before copies. */
const snapshotMaxCostUsd = copy => (copy && typeof copy.max_cost_usd === 'number' && Number.isFinite(copy.max_cost_usd)
    ? copy.max_cost_usd
    : maxCostUsd());

// The 422 refusals share one `details` shape (plan §7). The codes stay as they
// were; `reason` says which limit was hit.

/** Over one job's USD: reason job_cost. */
const jobCostError = ({estimateUsd, maxUsd, estimateSeconds = null, maxSeconds = null, message = null}) => new errors.ValidationError({
    message: message || `The estimated cost ${money(estimateUsd)} USD is over the per-job limit of ${maxUsd} USD.`,
    code: 'VIDEO_JOB_BUDGET_EXCEEDED',
    errorDetails: {
        reason: 'job_cost',
        estimate_usd: money(estimateUsd),
        max_job_usd: maxUsd,
        ...(estimateSeconds === null ? {} : {estimate_seconds: estimateSeconds}),
        ...(maxSeconds === null ? {} : {max_seconds: maxSeconds})
    }
});

/** Longer than the kind allows: reason too_long. */
const tooLongError = ({message, code = 'VIDEO_JOB_TOO_LONG', estimateSeconds, maxSeconds}) => new errors.ValidationError({
    message,
    code,
    errorDetails: {reason: 'too_long', estimate_seconds: estimateSeconds, max_seconds: maxSeconds}
});

module.exports = {
    DEFAULT_MAX_COST_USD,
    TECH,
    RESOLUTION_RATE,
    RESOLUTIONS,
    LEGACY_LENGTH_ENVS,
    maxCostUsd,
    prices,
    videoLimits,
    resolutionOf,
    snapshot,
    snapshotMaxCostUsd,
    jobCostError,
    tooLongError,
    // tests
    resetLegacyWarning: () => {
        warnedLegacy = false;
    }
};
