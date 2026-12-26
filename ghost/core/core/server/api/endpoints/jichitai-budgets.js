// 自治会の予算（行事別）の口（docs/planning/jichitai-budget-cleaning-plan.md §1.2）。
//
// - 机だけ（staff＋requireDeskRole）: `GET /jichitai/budgets?year=`、`POST`、`PUT/DELETE /jichitai/budgets/:id`、
//   `POST /jichitai/budgets/copy`（前年度から写す）、`GET /jichitai/budgets/report?year=`（予算対比）
// - 予算は 年度 × 科目 × 行事 で 1 行（重複は 409）。実績は social_ledger_entries から数える
// - **公開しない**（役員だけ。読者面の口は無い）
const logging = require('@tryghost/logging');
const models = require('../../models');

const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;
// jichitai_budgets.amount は integer unsigned（MySQL の INT UNSIGNED、最大 4294967295）。
// これを超える値は DB で落ちる（または切られる）ので、入口で 400 にする。
const MAX_AMOUNT = 4294967295;

const asText = value => (typeof value === 'string' ? value.trim() : '');
const isId = value => OBJECT_ID_RE.test(String(value || '').trim());
const validYear = value => Number.isInteger(value) && value >= 2000 && value <= 2100;

function sendError(res, error, message) {
    const status = error?.statusCode || 500;
    if (status >= 500) {
        logging.error(error);
        return res.status(500).json({errors: [{message}]});
    }
    res.status(status).json({errors: [{message: error?.message || message}]});
}

const invalid = (res, details) => res.status(400).json({errors: [{message: '入力を確かめてください。', details}]});
const notFound = (res, message) => res.status(404).json({errors: [{message}]});

function readYear(value) {
    const year = Number(value);
    return validYear(year) ? year : null;
}

function validateBudget(body) {
    const details = {};
    const year = body?.year;
    const category = asText(body?.category);
    const event = asText(body?.event);
    const note = asText(body?.note);
    const amount = body?.amount;
    // 送られなければ undefined（追加では支出にし、編集では今の値を変えない。古い画面は kind を送らない）
    const kind = body?.kind === undefined || body?.kind === null || body?.kind === '' ? undefined : body.kind;

    if (!validYear(year)) {
        details.year = '年度を入れてください（例: 2026）。';
    }
    if (!category) {
        details.category = '科目を入れてください。';
    } else if (category.length > 191) {
        details.category = '科目は 191 文字までです。';
    }
    if (event.length > 191) {
        details.event = '行事は 191 文字までです。';
    }
    if (!Number.isInteger(amount) || amount < 0) {
        details.amount = '予算額は 0 以上の整数（円）で入れてください。';
    } else if (amount > MAX_AMOUNT) {
        details.amount = '予算額が大きすぎます。';
    }
    if (note.length > 1000) {
        details.note = 'メモは 1000 文字までです。';
    }
    if (kind !== undefined && kind !== 'expense' && kind !== 'income') {
        details.kind = '収入（income）か支出（expense）を選んでください。';
    }

    return {
        ok: Object.keys(details).length === 0,
        details,
        value: kind === undefined ? {fiscal_year: year, category, event, amount, note} : {fiscal_year: year, kind, category, event, amount, note}
    };
}

// ---- 予算（机） ----

async function list(req, res) {
    const year = readYear(req.query.year);
    if (!year) {
        return invalid(res, {year: '年度を入れてください（例: 2026）。'});
    }
    try {
        res.json({year, budgets: await models.JichitaiBudget.list(year)});
    } catch (error) {
        sendError(res, error, 'Failed to read jichitai budgets.');
    }
}

async function add(req, res) {
    const input = validateBudget(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    const {fiscal_year: year, category, event} = input.value;
    try {
        const existing = await models.JichitaiBudget.findByKey(year, category, event);
        if (existing) {
            return res.status(409).json({errors: [{message: '同じ年度・科目・行事の予算があります（1 つの科目は収入か支出のどちらか一方です）。'}]});
        }
        const now = new Date();
        const budget = await models.JichitaiBudget.add(
            {kind: 'expense', ...input.value, created_at: now, updated_at: now},
            {context: {user: req.user?.id}}
        );
        res.status(201).json({budget: budget.toJSON ? budget.toJSON() : budget});
    } catch (error) {
        sendError(res, error, 'Failed to add jichitai budget.');
    }
}

async function edit(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res, 'Budget not found.');
    }
    const input = validateBudget(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    const {fiscal_year: year, category, event} = input.value;
    try {
        const existing = await models.JichitaiBudget.findByKey(year, category, event, id);
        if (existing) {
            return res.status(409).json({errors: [{message: '同じ年度・科目・行事の予算があります（1 つの科目は収入か支出のどちらか一方です）。'}]});
        }
        const budget = await models.JichitaiBudget.edit(
            {...input.value, updated_at: new Date()},
            {id}
        );
        res.json({budget: budget.toJSON ? budget.toJSON() : budget});
    } catch (error) {
        if (error?.statusCode === 404 || error?.errorType === 'NotFoundError') {
            return notFound(res, 'Budget not found.');
        }
        sendError(res, error, 'Failed to edit jichitai budget.');
    }
}

async function destroy(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res, 'Budget not found.');
    }
    try {
        const existing = await models.JichitaiBudget.findOne({id}, {require: false});
        if (!existing) {
            return notFound(res, 'Budget not found.');
        }
        await models.JichitaiBudget.destroy({id});
        res.status(204).send();
    } catch (error) {
        sendError(res, error, 'Failed to delete jichitai budget.');
    }
}

/** 前年度から写す（金額はそのまま。写す先に 1 行でもあれば 409）。 */
async function copy(req, res) {
    const fromYear = req.body?.from_year;
    const toYear = req.body?.to_year;
    if (!validYear(fromYear) || !validYear(toYear)) {
        return invalid(res, {year: '写す年度と写す先の年度を入れてください（2000〜2100）。'});
    }
    if (fromYear === toYear) {
        return invalid(res, {year: '写す年度と写す先の年度が同じです。'});
    }
    try {
        const count = await models.JichitaiBudget.copyFromYear(fromYear, toYear);
        res.json({copied: count});
    } catch (error) {
        if (error?.statusCode === 409 || error?.errorType === 'ConflictError') {
            return res.status(409).json({errors: [{message: error.message}]});
        }
        sendError(res, error, 'Failed to copy jichitai budgets.');
    }
}

/** 予算対比（予算・昨年度実績・今期実績・差・達成率）。収入の部（income_rows）と決算の数（summary）も返す。 */
async function report(req, res) {
    const year = readYear(req.query.year);
    if (!year) {
        return invalid(res, {year: '年度を入れてください（例: 2026）。'});
    }
    try {
        res.json(await models.JichitaiBudget.report(year));
    } catch (error) {
        sendError(res, error, 'Failed to read the jichitai budget report.');
    }
}

module.exports = {list, add, edit, destroy, copy, report, validateBudget};
