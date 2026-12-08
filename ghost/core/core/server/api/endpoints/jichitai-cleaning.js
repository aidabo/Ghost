// 自治会の清掃の当番の口（docs/planning/jichitai-budget-cleaning-plan.md §2.2）。
//
// - 机だけ（staff＋requireDeskRole）: `GET /jichitai/cleaning?year=`、`POST`、
//   `PUT/DELETE /jichitai/cleaning/:id`、`POST /jichitai/cleaning/copy`（前年度から写す）
// - 日付 × 班 で 1 行（重複は 409）。氏名・連絡先は持たない（班の名前だけ）
// - **公開しない**（役員だけ。読者面の口は無い）
//
// 本文と応答の例:
// - 追加 `POST /jichitai/cleaning` body `{year: 2026, date: '2026-05-10', band_name: '8班', note: '9時集合'}`
//   （db の列名は fiscal_year。本文は画面に合わせて year）
//   → 201 `{duty: {id, fiscal_year, date, band_name, note, ...}}`
// - 写す `POST /jichitai/cleaning/copy` body `{from_year: 2025, to_year: 2026}`
//   → 200 `{copied: 4, skipped: 0}`（skipped は「同じ日・同じ班になって写さなかった行」と
//   「日付が作れない行（形が違う・年が範囲外）」の数）
const logging = require('@tryghost/logging');
const models = require('../../models');
const {isDuplicateKey} = require('../../models/jichitai-cleaning-duty');

const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const asText = value => (typeof value === 'string' ? value.trim() : '');
const isId = value => OBJECT_ID_RE.test(String(value || '').trim());
const validYear = value => Number.isInteger(value) && value >= 2000 && value <= 2100;

/** 'YYYY-MM-DD' で、実在する日か（2026-02-30 を弾く）。 */
function isDate(value) {
    const match = DATE_RE.exec(String(value || ''));
    if (!match) {
        return false;
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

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

// 一意（UNIQUE）に当たったかの判定はモデルと同じものを使う（1 か所に保つ）
const duplicated = res => res.status(409).json({errors: [{message: '同じ日・同じ班の当番があります。'}]});

function readYear(value) {
    const year = Number(value);
    return validYear(year) ? year : null;
}

function validateDuty(body) {
    const details = {};
    const year = body?.year;
    const date = asText(body?.date);
    const bandName = asText(body?.band_name);
    const note = asText(body?.note);

    if (!validYear(year)) {
        details.year = '年度を入れてください（例: 2026）。';
    }
    if (!isDate(date)) {
        details.date = '清掃の日を入れてください（例: 2026-05-10）。';
    }
    if (!bandName) {
        details.band_name = '班を入れてください（例: 8班）。';
    } else if (bandName.length > 191) {
        details.band_name = '班は 191 文字までです。';
    }
    if (note.length > 1000) {
        details.note = 'メモは 1000 文字までです。';
    }

    return {
        ok: Object.keys(details).length === 0,
        details,
        value: {fiscal_year: year, date, band_name: bandName, note}
    };
}

// ---- 清掃の当番（机） ----

async function list(req, res) {
    const year = readYear(req.query.year);
    if (!year) {
        return invalid(res, {year: '年度を入れてください（例: 2026）。'});
    }
    try {
        res.json({year, duties: await models.JichitaiCleaningDuty.list(year)});
    } catch (error) {
        sendError(res, error, 'Failed to read jichitai cleaning duties.');
    }
}

async function add(req, res) {
    const input = validateDuty(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    const {date, band_name: bandName} = input.value;
    try {
        const existing = await models.JichitaiCleaningDuty.findByKey(date, bandName);
        if (existing) {
            return res.status(409).json({errors: [{message: '同じ日・同じ班の当番があります。'}]});
        }
        const now = new Date();
        const duty = await models.JichitaiCleaningDuty.add(
            {...input.value, created_at: now, updated_at: now},
            {context: {user: req.user?.id}}
        );
        res.status(201).json({duty: duty.toJSON ? duty.toJSON() : duty});
    } catch (error) {
        if (isDuplicateKey(error)) {
            return duplicated(res);
        }
        sendError(res, error, 'Failed to add a jichitai cleaning duty.');
    }
}

async function edit(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res, 'Cleaning duty not found.');
    }
    const input = validateDuty(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    const {date, band_name: bandName} = input.value;
    try {
        const existing = await models.JichitaiCleaningDuty.findByKey(date, bandName, id);
        if (existing) {
            return res.status(409).json({errors: [{message: '同じ日・同じ班の当番があります。'}]});
        }
        const duty = await models.JichitaiCleaningDuty.edit(
            {...input.value, updated_at: new Date()},
            {id}
        );
        res.json({duty: duty.toJSON ? duty.toJSON() : duty});
    } catch (error) {
        if (isDuplicateKey(error)) {
            return duplicated(res);
        }
        if (error?.statusCode === 404 || error?.errorType === 'NotFoundError') {
            return notFound(res, 'Cleaning duty not found.');
        }
        sendError(res, error, 'Failed to edit a jichitai cleaning duty.');
    }
}

async function destroy(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res, 'Cleaning duty not found.');
    }
    try {
        const existing = await models.JichitaiCleaningDuty.findOne({id}, {require: false});
        if (!existing) {
            return notFound(res, 'Cleaning duty not found.');
        }
        await models.JichitaiCleaningDuty.destroy({id});
        res.status(204).send();
    } catch (error) {
        sendError(res, error, 'Failed to delete a jichitai cleaning duty.');
    }
}

/** 前年度から写す（月日はそのまま・年だけ足す。写す先に 1 行でもあれば 409）。 */
async function copy(req, res) {
    const fromYear = req.body?.from_year;
    const toYear = req.body?.to_year;
    if (!validYear(fromYear) || !validYear(toYear)) {
        return invalid(res, {year: '写す年度と写す先の年度を入れてください（2000〜2100）。'});
    }
    if (fromYear >= toYear) {
        return invalid(res, {year: '写す先は前の年度より後にしてください。'});
    }
    try {
        // 応答は名前を挙げて返す（モデルに項目が増えても、そのまま外に出さない）
        const result = await models.JichitaiCleaningDuty.copyFromYear(fromYear, toYear);
        res.json({copied: Number(result?.copied) || 0, skipped: Number(result?.skipped) || 0});
    } catch (error) {
        if (error?.statusCode === 409 || error?.errorType === 'ConflictError') {
            return res.status(409).json({errors: [{message: error.message}]});
        }
        sendError(res, error, 'Failed to copy jichitai cleaning duties.');
    }
}

module.exports = {list, add, edit, destroy, copy, validateDuty, isDate};
