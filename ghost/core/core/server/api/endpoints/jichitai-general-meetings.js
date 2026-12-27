// 自治会の総会資料の口（総会 1 件と、その章立て）。
//
// - 机だけ（staff＋requireDeskRole）。**公開しない**（役員だけ）
// - 総会: `GET/POST /jichitai/general-meetings`、`PUT/DELETE /jichitai/general-meetings/:id`（消すと章も消す）
// - 章: `GET/POST /jichitai/general-meetings/:id/sections`、`PUT /jichitai/general-meetings/:id/sections/order`、
//   `PUT/DELETE /jichitai/meeting-sections/:id`
//
// 本文と応答の例:
// - `POST /jichitai/general-meetings` body `{fiscal_year: 2025, number: 59, title: '第59回 定期総会', held_on: '2026-04-19'}`
//   → 201 `{meeting: {...}}`
// - `POST /jichitai/general-meetings/:id/sections` body `{title: '会計報告', kind: 'source', department: '会計',
//   source_key: 'audit:2025', source_file: 'kansa.xlsx', body_md: '...'}` → 201 `{section: {...}}`
//   （sort_order を省くと最後に。status を省くと 'draft'。source_file があれば imported_at に今）
// - `PUT /jichitai/general-meetings/:id/sections/order` body `{ids: [...その総会の章の id を全部]}` → `{sections: [...]}`
// - 総会は 1 年度に 1 件。同じ年度があれば追加・直すは 409
// - 直す（PUT）は送った項目だけ変える。body_md は 20 万文字まで（本文の上限は 2mb）
const logging = require('@tryghost/logging');
const models = require('../../models');

const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const KINDS = ['text', 'source', 'draft'];
const STATUSES = ['draft', 'ready'];
const MAX_BODY = 200000;

const asText = value => (typeof value === 'string' ? value.trim() : (typeof value === 'number' && Number.isFinite(value) ? String(value) : ''));
const isId = value => OBJECT_ID_RE.test(String(value || '').trim());
const isEmpty = value => value === undefined || value === null || value === '';
const has = (body, key) => Object.prototype.hasOwnProperty.call(body || {}, key);
const toJSON = model => (model?.toJSON ? model.toJSON() : model);

/** 'YYYY-MM-DD' で、実在する日か。 */
function isDate(value) {
    const match = DATE_RE.exec(String(value || ''));
    if (!match) {
        return false;
    }
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return date.getUTCFullYear() === Number(match[1]) && date.getUTCMonth() === Number(match[2]) - 1 && date.getUTCDate() === Number(match[3]);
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
const notFound = (res, what = 'Meeting') => res.status(404).json({errors: [{message: `${what} not found.`}]});
const DUPLICATE_YEAR = 'この年度の総会資料はもうあります。';
const duplicateYear = res => res.status(409).json({errors: [{message: DUPLICATE_YEAR}]});
const isUniqueError = error => error?.code === 'ER_DUP_ENTRY' || String(error?.message || '').includes('UNIQUE constraint failed');

/** その年度にほかの総会があるか（1 年度に 1 件。exceptId は直している総会）。 */
async function yearTaken(fiscalYear, exceptId = null) {
    const existing = await models.JichitaiGeneralMeeting.findOne({fiscal_year: fiscalYear}, {require: false});
    return Boolean(existing) && existing.id !== exceptId;
}
const isNotFound = error => error?.statusCode === 404 || error?.errorType === 'NotFoundError';

/** 空なら null、文字なら長さを確かめる。 */
function optionalText(body, key, max, label, details, value) {
    const text = isEmpty(body[key]) ? null : asText(body[key]);
    if (text !== null && text.length > max) {
        details[key] = `${label}は ${max} 文字までです。`;
    }
    value[key] = text || null;
}

/**
 * 総会を確かめる。partial（直す）なら送った項目だけ。
 * @returns {{ok: boolean, details: object, value: object}}
 */
function validateMeeting(body = {}, {partial = false} = {}) {
    const details = {};
    const value = {};
    if (!partial || has(body, 'fiscal_year')) {
        const year = Number(body.fiscal_year);
        if (isEmpty(body.fiscal_year) || !Number.isInteger(year) || year < 1900 || year > 2200) {
            details.fiscal_year = '年度は西暦の整数（例: 2025）で入れてください。';
        }
        value.fiscal_year = year;
    }
    if (!partial || has(body, 'number')) {
        const number = isEmpty(body.number) ? null : Number(body.number);
        if (number !== null && (!Number.isInteger(number) || number < 1 || number > 10000)) {
            details.number = '回は 1 以上の整数にしてください。';
        }
        value.number = number;
    }
    if (!partial || has(body, 'title')) {
        const title = asText(body.title);
        if (!title) {
            details.title = '名前を入れてください。';
        } else if (title.length > 191) {
            details.title = '名前は 191 文字までです。';
        }
        value.title = title;
    }
    if (!partial || has(body, 'held_on')) {
        const heldOn = isEmpty(body.held_on) ? null : asText(body.held_on);
        if (heldOn !== null && !isDate(heldOn)) {
            details.held_on = '開く日は YYYY-MM-DD で入れてください。';
        }
        value.held_on = heldOn;
    }
    return {ok: Object.keys(details).length === 0, details, value};
}

/**
 * 章を確かめる。partial（直す）なら送った項目だけ。
 * @returns {{ok: boolean, details: object, value: object}}
 */
function validateSection(body = {}, {partial = false} = {}) {
    const details = {};
    const value = {};
    const want = key => !partial || has(body, key);
    if (want('title')) {
        const title = asText(body.title);
        if (!title) {
            details.title = '章の名前を入れてください。';
        } else if (title.length > 191) {
            details.title = '章の名前は 191 文字までです。';
        }
        value.title = title;
    }
    if (want('kind')) {
        const kind = asText(body.kind);
        if (!KINDS.includes(kind)) {
            details.kind = '種類は text・source・draft のどれかにしてください。';
        }
        value.kind = kind;
    }
    if (has(body, 'status') && !isEmpty(body.status)) {
        const status = asText(body.status);
        if (!STATUSES.includes(status)) {
            details.status = '状態は draft か ready にしてください。';
        }
        value.status = status;
    } else if (has(body, 'status')) {
        details.status = '状態は draft か ready にしてください。';
    }
    if (has(body, 'sort_order') && !isEmpty(body.sort_order)) {
        const sortOrder = Number(body.sort_order);
        if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) {
            details.sort_order = '並びは 0 以上の整数にしてください。';
        }
        value.sort_order = sortOrder;
    }
    if (has(body, 'body_md')) {
        const bodyMd = isEmpty(body.body_md) ? '' : body.body_md;
        if (typeof bodyMd !== 'string') {
            details.body_md = '本文は文字で入れてください。';
        } else if (bodyMd.length > MAX_BODY) {
            details.body_md = `本文は ${MAX_BODY} 文字までです。`;
        }
        value.body_md = bodyMd;
    }
    if (has(body, 'department')) {
        optionalText(body, 'department', 40, '担当', details, value);
    }
    if (has(body, 'source_key')) {
        optionalText(body, 'source_key', 191, '取り込み元', details, value);
    }
    if (has(body, 'source_file')) {
        optionalText(body, 'source_file', 191, 'ファイル名', details, value);
    }
    return {ok: Object.keys(details).length === 0, details, value};
}

async function findMeeting(id) {
    return isId(id) ? await models.JichitaiGeneralMeeting.findOne({id}, {require: false}) : null;
}

async function list(req, res) {
    try {
        res.json({meetings: await models.JichitaiGeneralMeeting.list()});
    } catch (error) {
        sendError(res, error, 'Failed to read general meetings.');
    }
}

async function add(req, res) {
    const input = validateMeeting(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        if (await yearTaken(input.value.fiscal_year)) {
            return duplicateYear(res);
        }
        const now = new Date();
        const meeting = await models.JichitaiGeneralMeeting.add(
            {...input.value, created_by: req.user?.id || null, created_at: now, updated_at: now},
            {context: {user: req.user?.id}}
        );
        res.status(201).json({meeting: toJSON(meeting)});
    } catch (error) {
        if (isUniqueError(error)) {
            return duplicateYear(res);
        }
        sendError(res, error, 'Failed to add a general meeting.');
    }
}

async function edit(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res);
    }
    const input = validateMeeting(req.body, {partial: true});
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        if (input.value.fiscal_year !== undefined && await yearTaken(input.value.fiscal_year, id)) {
            return duplicateYear(res);
        }
        const meeting = await models.JichitaiGeneralMeeting.edit({...input.value, updated_at: new Date()}, {id});
        res.json({meeting: toJSON(meeting)});
    } catch (error) {
        if (isNotFound(error)) {
            return notFound(res);
        }
        if (isUniqueError(error)) {
            return duplicateYear(res);
        }
        sendError(res, error, 'Failed to edit a general meeting.');
    }
}

async function destroy(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res);
    }
    try {
        const deleted = await models.JichitaiGeneralMeeting.destroyWithSections(id);
        if (!deleted) {
            return notFound(res);
        }
        res.status(204).send();
    } catch (error) {
        sendError(res, error, 'Failed to delete a general meeting.');
    }
}

async function sectionsList(req, res) {
    const id = asText(req.params.id);
    try {
        if (!(await findMeeting(id))) {
            return notFound(res);
        }
        res.json({sections: await models.JichitaiMeetingSection.listFor(id)});
    } catch (error) {
        sendError(res, error, 'Failed to read meeting sections.');
    }
}

async function sectionAdd(req, res) {
    const meetingId = asText(req.params.id);
    const input = validateSection(req.body);
    try {
        if (!(await findMeeting(meetingId))) {
            return notFound(res);
        }
        if (!input.ok) {
            return invalid(res, input.details);
        }
        const now = new Date();
        const value = {status: 'draft', body_md: '', ...input.value};
        if (value.sort_order === undefined) {
            value.sort_order = await models.JichitaiMeetingSection.nextSortOrder(meetingId);
        }
        if (value.source_file) {
            value.imported_at = now;
        }
        const section = await models.JichitaiMeetingSection.add(
            {...value, meeting_id: meetingId, created_by: req.user?.id || null, created_at: now, updated_at: now},
            {context: {user: req.user?.id}}
        );
        res.status(201).json({section: toJSON(section)});
    } catch (error) {
        sendError(res, error, 'Failed to add a meeting section.');
    }
}

async function sectionEdit(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res, 'Section');
    }
    const input = validateSection(req.body, {partial: true});
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        const existing = await models.JichitaiMeetingSection.findOne({id}, {require: false});
        if (!existing) {
            return notFound(res, 'Section');
        }
        const now = new Date();
        const value = {...input.value, updated_at: now};
        if (has(input.value, 'source_file') && input.value.source_file && input.value.source_file !== existing.get('source_file')) {
            value.imported_at = now;
        }
        const section = await models.JichitaiMeetingSection.edit(value, {id});
        res.json({section: toJSON(section)});
    } catch (error) {
        if (isNotFound(error)) {
            return notFound(res, 'Section');
        }
        sendError(res, error, 'Failed to edit a meeting section.');
    }
}

async function sectionDestroy(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res, 'Section');
    }
    try {
        const existing = await models.JichitaiMeetingSection.findOne({id}, {require: false});
        if (!existing) {
            return notFound(res, 'Section');
        }
        await models.JichitaiMeetingSection.destroy({id});
        res.status(204).send();
    } catch (error) {
        sendError(res, error, 'Failed to delete a meeting section.');
    }
}

async function sectionsOrder(req, res) {
    const meetingId = asText(req.params.id);
    const ids = req.body?.ids;
    try {
        if (!(await findMeeting(meetingId))) {
            return notFound(res);
        }
        if (!Array.isArray(ids) || !ids.every(isId)) {
            return invalid(res, {ids: '章の id を並べて送ってください。'});
        }
        const sections = await models.JichitaiMeetingSection.reorder(meetingId, ids.map(asText));
        if (!sections) {
            return invalid(res, {ids: 'この総会の章を全部、1 回ずつ入れてください（開き直してから並べ替えてください）。'});
        }
        res.json({sections});
    } catch (error) {
        sendError(res, error, 'Failed to reorder meeting sections.');
    }
}

module.exports = {
    list, add, edit, destroy,
    sectionsList, sectionAdd, sectionEdit, sectionDestroy, sectionsOrder,
    validateMeeting, validateSection, isDate
};
