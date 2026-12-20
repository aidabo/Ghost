const errors = require('@tryghost/errors');
const moment = require('moment-timezone');
const {videoLimits} = require('./video-limits');

// The tenant's monthly video budget (front repo docs/planning/video-job-runner-plan.md
// §7.1: 30 USD a month by default). One Ghost is one tenant, so the month total
// is the sum over every video job of this database.
//
// Amounts are kept in micro-USD integers (1 USD = 1,000,000) so sums never pick
// up float noise (0.1 + 0.2). The API speaks USD.
//
// Each job carries:
//   cost_month            'YYYY-MM' in the SITE timezone (settings `timezone`),
//                         the month the job's cost counts in
//   cost_estimate_micros  the add-time estimate (cache ignored, an upper bound)
//   cost_reserved_micros  the job's hold: the estimate at add, then whatever
//                         total the worker reserves (POST .../reserve-cost)
//   cost_actual_micros    what the worker reports it really spent (null = not
//                         reported)
//
// What a job counts in its month:
//   queued / running              max(reserved, actual)
//   completed / failed / canceled actual when reported, else reserved (a paid
//                                 call that was sent is paid even if canceled)
// A queued job that is canceled before any worker claimed it releases its hold
// (cancel sets reserved to 0).
//
// Two requests at once cannot both pass: every check runs in a transaction that
// first locks the month's row in social_ai_video_cost_months (SELECT … FOR
// UPDATE), so checks of one month are serialized.

const MICROS = 1000000;
// Columns are unsigned integers; anything above this is refused, not stored.
const MAX_MICROS = 4000 * MICROS;
const LOCKS = 'social_ai_video_cost_months';
const OPEN_STATUSES = new Set(['queued', 'running']);
const MONTHLY_BUDGET_EXCEEDED = 'VIDEO_JOB_MONTHLY_BUDGET_EXCEEDED';
const MONTHLY_COUNT_EXCEEDED = 'VIDEO_JOB_MONTHLY_COUNT_EXCEEDED';

const toMicros = usd => Math.round(Number(usd) * MICROS);
const toUsd = micros => Math.round(Number(micros || 0)) / MICROS;

// An unset or empty variable means the default (Number('') would be 0).
const monthlyMaxMicros = () => {
    const raw = process.env.VIDEO_JOB_MONTHLY_MAX_COST_USD;
    if (raw === undefined || String(raw).trim() === '') {
        return toMicros(30);
    }
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? toMicros(value) : toMicros(30);
};

/**
 * @param {Date} date
 * @param {string|null|undefined} timezone site timezone (settings `timezone`)
 * @returns {string} 'YYYY-MM'
 */
const monthOf = (date, timezone) => {
    const zone = timezone && moment.tz.zone(timezone) ? timezone : 'Etc/UTC';
    return moment(date).tz(zone).format('YYYY-MM');
};

const chargeOf = (row) => {
    const reserved = Number(row.cost_reserved_micros || 0);
    const actual = row.cost_actual_micros === null || row.cost_actual_micros === undefined
        ? null
        : Number(row.cost_actual_micros);
    if (OPEN_STATUSES.has(row.status)) {
        return Math.max(reserved, actual || 0);
    }
    return actual === null ? reserved : actual;
};

/**
 * A USD amount from a request, as micro-USD. Refuses anything that is not a
 * finite number in [0, 4000].
 */
const parseUsd = (value, field) => {
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    if (typeof number !== 'number' || !Number.isFinite(number) || number < 0 || toMicros(number) > MAX_MICROS) {
        throw new errors.ValidationError({message: `${field} must be a number of USD between 0 and ${MAX_MICROS / MICROS}.`});
    }
    return toMicros(number);
};

// Locks the month (creating its row the first time). Must run inside `trx`.
const lockMonth = async (trx, month) => {
    await trx(LOCKS).insert({month, created_at: new Date().toISOString().slice(0, 19).replace('T', ' ')})
        .onConflict('month').ignore();
    await trx(LOCKS).where({month}).forUpdate().first();
};

// What a person may use, as the screen shows it: the length of one video and the
// number of videos a month (the USD caps above are the inner guard). The length
// is the technical cap of a voice-only video (video-limits.js: each kind's own
// length is in `limits`); the number of videos is env for now (front
// docs/planning/video-limits-simplify-plan.md §11 decision 5: kept until the
// service plans exist).
const envCount = (name, fallback) => {
    const raw = process.env[name];
    if (raw === undefined || String(raw).trim() === '') {
        return fallback;
    }
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
};

/**
 * @returns {{maxVideoSeconds: number, monthlyMaxJobs: number}}
 */
const serviceLimits = () => ({
    maxVideoSeconds: videoLimits().max_seconds.voice_only,
    // A placeholder until the plan table exists.
    monthlyMaxJobs: Math.floor(envCount('VIDEO_JOB_MONTHLY_MAX_JOBS', 30))
});

// A job counts as one of the month's videos while it is queued / running /
// completed, and when it failed or was canceled after costing something. A
// failed or canceled job that cost nothing does not count.
const countsAsVideo = row => ['queued', 'running', 'completed'].includes(row.status) || chargeOf(row) > 0;

// The month's use without `exceptJobId` (the job being checked). `locking`
// reads the latest committed rows (FOR SHARE) instead of the transaction's
// snapshot, so a check never sums an older view than the lock it holds.
//
// The month holds video jobs AND media_avatar media jobs (front repo
// video-i2v-plan.md §8.1: the avatar on a phone video shares the video budget).
// Media translations have no cost_month and count in no month.
const BUDGET_TABLES = ['social_ai_video_jobs', 'social_ai_media_jobs'];

const monthUsage = async (trx, month, exceptJobId = null, {locking = false} = {}) => {
    const rows = [];
    for (const table of BUDGET_TABLES) {
        const query = trx(table)
            .where({cost_month: month})
            .select('status', 'cost_reserved_micros', 'cost_actual_micros');
        if (exceptJobId) {
            query.whereNot('id', exceptJobId);
        }
        if (locking) {
            query.forShare();
        }
        rows.push(...await query);
    }
    const removed = await trx(LOCKS).where({month}).first('removed_cost_micros', 'removed_jobs');
    return {
        micros: rows.reduce((sum, row) => sum + chargeOf(row), 0) + Number(removed?.removed_cost_micros || 0),
        jobs: rows.filter(countsAsVideo).length + Number(removed?.removed_jobs || 0)
    };
};

/**
 * Before video jobs are deleted: adds what they count in their month to that
 * month's row, so deleting a job (or its project) never gives the budget back.
 * Must run inside the `trx` that deletes them.
 *
 * @param {import('knex').Knex.Transaction} trx
 * @param {string[]} jobIds
 * @param {string} [table] social_ai_video_jobs (default) or social_ai_media_jobs
 */
const keepRemovedJobs = async (trx, jobIds, table = 'social_ai_video_jobs') => {
    if (!jobIds.length) {
        return;
    }
    if (!BUDGET_TABLES.includes(table)) {
        throw new errors.IncorrectUsageError({message: `keepRemovedJobs: ${table} is not a budget table.`});
    }
    const rows = await trx(table)
        .whereIn('id', jobIds)
        .whereNotNull('cost_month')
        .select('cost_month', 'status', 'cost_reserved_micros', 'cost_actual_micros');
    const byMonth = new Map();
    for (const row of rows) {
        const entry = byMonth.get(row.cost_month) || {micros: 0, jobs: 0};
        entry.micros += chargeOf(row);
        entry.jobs += countsAsVideo(row) ? 1 : 0;
        byMonth.set(row.cost_month, entry);
    }
    for (const [month, entry] of byMonth) {
        await lockMonth(trx, month);
        await trx(LOCKS).where({month}).update({
            removed_cost_micros: trx.raw('removed_cost_micros + ?', [entry.micros]),
            removed_jobs: trx.raw('removed_jobs + ?', [entry.jobs])
        });
    }
};

const summary = (month, usage, maxMicros = monthlyMaxMicros(), limits = serviceLimits()) => ({
    month,
    max_video_seconds: limits.maxVideoSeconds,
    monthly_max_jobs: limits.monthlyMaxJobs,
    month_jobs: usage.jobs,
    remaining_jobs: Math.max(0, limits.monthlyMaxJobs - usage.jobs),
    monthly_max_usd: toUsd(maxMicros),
    month_total_usd: toUsd(usage.micros),
    remaining_usd: toUsd(Math.max(0, maxMicros - usage.micros))
});

/**
 * Locks the month and refuses when (the rest of the month) + `chargeMicros` is
 * over the monthly USD cap, or — with `newVideo` (a job that is not yet one of
 * this month's) — when the month already has its number of videos. Exactly at
 * a cap passes. Must run inside `trx`.
 *
 * @returns {Promise<object>} the month summary including this job
 */
const assertMonthlyBudget = async (trx, {month, chargeMicros, exceptJobId = null, newVideo = false}) => {
    await lockMonth(trx, month);
    const maxMicros = monthlyMaxMicros();
    const limits = serviceLimits();
    const others = await monthUsage(trx, month, exceptJobId, {locking: true});
    // The refusals carry the same `details` shape as the per-job ones (plan §7).
    if (newVideo && others.jobs + 1 > limits.monthlyMaxJobs) {
        throw new errors.ValidationError({
            message: `This month (${month}) already has ${others.jobs} of ${limits.monthlyMaxJobs} videos.`,
            code: MONTHLY_COUNT_EXCEEDED,
            context: JSON.stringify(summary(month, others, maxMicros, limits)),
            errorDetails: {
                reason: 'month_count',
                month,
                month_jobs: others.jobs,
                monthly_max_jobs: limits.monthlyMaxJobs
            }
        });
    }
    if (others.micros + chargeMicros > maxMicros) {
        throw new errors.ValidationError({
            message: `The monthly video budget of ${toUsd(maxMicros)} USD for ${month} would be exceeded: ${toUsd(others.micros)} USD is used or reserved and this needs ${toUsd(chargeMicros)} USD.`,
            code: MONTHLY_BUDGET_EXCEEDED,
            context: JSON.stringify(summary(month, others, maxMicros, limits)),
            errorDetails: {
                reason: 'month_cost',
                month,
                estimate_usd: toUsd(chargeMicros),
                monthly_max_usd: toUsd(maxMicros),
                month_remaining_usd: toUsd(Math.max(0, maxMicros - others.micros))
            }
        });
    }
    return summary(month, {micros: others.micros + chargeMicros, jobs: others.jobs + 1}, maxMicros, limits);
};

module.exports = {
    MICROS,
    BUDGET_TABLES,
    MONTHLY_BUDGET_EXCEEDED,
    MONTHLY_COUNT_EXCEEDED,
    serviceLimits,
    toMicros,
    toUsd,
    monthOf,
    chargeOf,
    parseUsd,
    monthlyMaxMicros,
    monthUsage,
    keepRemovedJobs,
    assertMonthlyBudget,
    lockMonth,
    summary
};
