// 自治会の年間予定・ToDo・理事会の出欠の口（計画 15.3）。
//
// - 机（staff＋requireDeskRole）: 年間予定の一覧・追加・変更・削除・前年度から写す、
//   ToDo の一覧・追加・変更・完了/戻す・削除、理事会 1 本の出欠の一覧・入れる
// - 公開（members app。未ログインでも呼べる）: `GET /members/api/jichitai/schedule`
//   **is_public が真の行だけ**を、読者に見せてよい項目（日付・時刻・題名・種類・場所）だけで返す
// - レジュメ（議題）の本文は Ghost の下書きの Post 1 本（#理事会）。この口は出欠だけを持つ
const logging = require('@tryghost/logging');
const models = require('../../models');

const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const ATTENDANCE = ['present', 'absent', 'proxy'];

const asText = value => (typeof value === 'string' ? value.trim() : '');
const isId = value => OBJECT_ID_RE.test(String(value || '').trim());

function dateOnly(value) {
    const text = asText(value);
    if (!DATE_RE.test(text)) {
        return null;
    }
    const date = new Date(`${text}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) {
        return null;
    }
    return date.toISOString().slice(0, 10) === text ? date : null;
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

function validateEntry(body) {
    const details = {};
    const year = body?.year;
    const date = dateOnly(body?.date);
    const title = asText(body?.title);
    const startTime = asText(body?.start_time);
    const endTime = asText(body?.end_time);
    const kind = asText(body?.kind);
    const place = asText(body?.place);
    const note = asText(body?.note);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        details.year = '年度を入れてください（例: 2026）。';
    }
    if (!date) {
        details.date = '日付は 2026-11-28 の形で入れてください。';
    }
    if (startTime && !TIME_RE.test(startTime)) {
        details.start_time = '時刻は 09:30 の形で入れてください。';
    }
    if (endTime && !TIME_RE.test(endTime)) {
        details.end_time = '時刻は 09:30 の形で入れてください。';
    }
    if (!title) {
        details.title = '題名を入れてください。';
    } else if (title.length > 191) {
        details.title = '題名は 191 文字までです。';
    }
    if (kind.length > 40) {
        details.kind = '種類は 40 文字までです。';
    }
    if (place.length > 191) {
        details.place = '場所は 191 文字までです。';
    }
    if (note.length > 1000) {
        details.note = 'メモは 1000 文字までです。';
    }
    if (body?.is_public !== undefined && typeof body.is_public !== 'boolean') {
        details.is_public = '公開は true / false で送ってください。';
    }
    const postId = asText(body?.post_id);
    if (postId && !isId(postId)) {
        details.post_id = '記事の id の形が違います。';
    }
    return {
        ok: Object.keys(details).length === 0,
        details,
        value: {
            fiscal_year: year,
            date,
            start_time: startTime || null,
            end_time: endTime || null,
            title,
            kind,
            place: place || null,
            note,
            is_public: body?.is_public === true,
            post_id: postId || null
        }
    };
}

function validateTodo(body) {
    const details = {};
    const title = asText(body?.title);
    const assignee = asText(body?.assignee);
    if (!title) {
        details.title = '題名を入れてください。';
    } else if (title.length > 191) {
        details.title = '題名は 191 文字までです。';
    }
    if (assignee.length > 191) {
        details.assignee = '担当は 191 文字までです。';
    }
    let dueOn = null;
    if (body?.due_on !== undefined && body?.due_on !== null && asText(body.due_on) !== '') {
        dueOn = dateOnly(body.due_on);
        if (!dueOn) {
            details.due_on = '期限は 2026-11-28 の形で入れてください。';
        }
    }
    const meetingPostId = asText(body?.meeting_post_id);
    if (meetingPostId && !isId(meetingPostId)) {
        details.meeting_post_id = '理事会の id の形が違います。';
    }
    return {
        ok: Object.keys(details).length === 0,
        details,
        value: {title, assignee, due_on: dueOn, meeting_post_id: meetingPostId || null}
    };
}

// ---- 年間予定（机） ----

async function entriesList(req, res) {
    try {
        res.json({entries: await models.JichitaiScheduleEntry.list()});
    } catch (error) {
        sendError(res, error, 'Failed to read jichitai schedule entries.');
    }
}

async function entryAdd(req, res) {
    const input = validateEntry(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        const now = new Date();
        const entry = await models.JichitaiScheduleEntry.add({...input.value, created_at: now, updated_at: now}, {context: {user: req.user?.id}});
        res.status(201).json({entry: entry.toJSON ? entry.toJSON() : entry});
    } catch (error) {
        sendError(res, error, 'Failed to add jichitai schedule entry.');
    }
}

async function entryEdit(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res, 'Schedule entry not found.');
    }
    const input = validateEntry(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        const entry = await models.JichitaiScheduleEntry.edit({...input.value, updated_at: new Date()}, {id});
        res.json({entry: entry.toJSON ? entry.toJSON() : entry});
    } catch (error) {
        if (error?.statusCode === 404 || error?.errorType === 'NotFoundError') {
            return notFound(res, 'Schedule entry not found.');
        }
        sendError(res, error, 'Failed to edit jichitai schedule entry.');
    }
}

async function entryDestroy(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res, 'Schedule entry not found.');
    }
    try {
        const existing = await models.JichitaiScheduleEntry.findOne({id}, {require: false});
        if (!existing) {
            return notFound(res, 'Schedule entry not found.');
        }
        await models.JichitaiScheduleEntry.destroy({id});
        res.status(204).send();
    } catch (error) {
        sendError(res, error, 'Failed to delete jichitai schedule entry.');
    }
}

/** 前年度から写す（写した行は非公開で作る）。 */
async function entriesCopy(req, res) {
    const fromYear = req.body?.from_year;
    const toYear = req.body?.to_year;
    const validYear = value => Number.isInteger(value) && value >= 2000 && value <= 2100;
    if (!validYear(fromYear) || !validYear(toYear)) {
        return invalid(res, {year: '写す年度と写す先の年度を入れてください（2000〜2100）。'});
    }
    // 同じ年度への写しは行を倍にするだけなので止める
    if (fromYear === toYear) {
        return invalid(res, {year: '写す年度と写す先の年度が同じです。'});
    }
    try {
        const count = await models.JichitaiScheduleEntry.copyFromYear(fromYear, toYear);
        res.json({copied: count});
    } catch (error) {
        if (error?.statusCode === 409 || error?.errorType === 'ConflictError') {
            return res.status(409).json({errors: [{message: error.message}]});
        }
        sendError(res, error, 'Failed to copy jichitai schedule entries.');
    }
}

// ---- ToDo（机） ----

async function todosList(req, res) {
    try {
        res.json({todos: await models.JichitaiTodo.list()});
    } catch (error) {
        sendError(res, error, 'Failed to read jichitai todos.');
    }
}

async function todoAdd(req, res) {
    const input = validateTodo(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        const now = new Date();
        const todo = await models.JichitaiTodo.add({
            ...input.value,
            status: 'open',
            done_at: null,
            created_at: now,
            updated_at: now
        }, {context: {user: req.user?.id}});
        res.status(201).json({todo: todo.toJSON ? todo.toJSON() : todo});
    } catch (error) {
        sendError(res, error, 'Failed to add jichitai todo.');
    }
}

async function todoEdit(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res, 'Todo not found.');
    }
    const input = validateTodo(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        const todo = await models.JichitaiTodo.edit({...input.value, updated_at: new Date()}, {id});
        res.json({todo: todo.toJSON ? todo.toJSON() : todo});
    } catch (error) {
        if (error?.statusCode === 404 || error?.errorType === 'NotFoundError') {
            return notFound(res, 'Todo not found.');
        }
        sendError(res, error, 'Failed to edit jichitai todo.');
    }
}

async function todoStatus(req, res, status) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res, 'Todo not found.');
    }
    try {
        const existing = await models.JichitaiTodo.findOne({id}, {require: false});
        if (!existing) {
            return notFound(res, 'Todo not found.');
        }
        const now = new Date();
        const todo = await models.JichitaiTodo.edit({
            status,
            done_at: status === 'done' ? now : null,
            updated_at: now
        }, {id});
        res.json({todo: todo.toJSON ? todo.toJSON() : todo});
    } catch (error) {
        sendError(res, error, 'Failed to update jichitai todo.');
    }
}

const todoDone = (req, res) => todoStatus(req, res, 'done');
const todoOpen = (req, res) => todoStatus(req, res, 'open');

async function todoDestroy(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res, 'Todo not found.');
    }
    try {
        const existing = await models.JichitaiTodo.findOne({id}, {require: false});
        if (!existing) {
            return notFound(res, 'Todo not found.');
        }
        await models.JichitaiTodo.destroy({id});
        res.status(204).send();
    } catch (error) {
        sendError(res, error, 'Failed to delete jichitai todo.');
    }
}

// ---- 理事会の出欠（机） ----

async function attendanceList(req, res) {
    const postId = asText(req.params.post_id);
    if (!isId(postId)) {
        return notFound(res, 'Meeting not found.');
    }
    try {
        res.json({attendance: await models.JichitaiMeetingAttendance.listForMeeting(postId)});
    } catch (error) {
        sendError(res, error, 'Failed to read jichitai meeting attendance.');
    }
}

async function attendanceSet(req, res) {
    const postId = asText(req.params.post_id);
    const officerId = asText(req.params.officer_id);
    if (!isId(postId) || !isId(officerId)) {
        return notFound(res, 'Meeting or officer not found.');
    }
    const status = asText(req.body?.status);
    if (!ATTENDANCE.includes(status)) {
        return invalid(res, {status: '出席・欠席・委任のどれかを送ってください。'});
    }
    try {
        // 理事会の Post・役員の行があるかを先に確かめる（無いと外部キー違反で 500 になる）
        const [post, officer] = await Promise.all([
            models.Post.findOne({id: postId}, {context: {internal: true}, require: false}),
            models.JichitaiOfficer.findOne({id: officerId}, {require: false})
        ]);
        if (!post || !officer) {
            return notFound(res, 'Meeting or officer not found.');
        }
        await models.JichitaiMeetingAttendance.setFor(postId, officerId, status);
        res.json({attendance: await models.JichitaiMeetingAttendance.listForMeeting(postId)});
    } catch (error) {
        sendError(res, error, 'Failed to update jichitai meeting attendance.');
    }
}

// ---- 公開（members app） ----

async function publicSchedule(req, res) {
    try {
        res.json({entries: await models.JichitaiScheduleEntry.listPublic()});
    } catch (error) {
        logging.error(error);
        res.status(500).json({errors: [{message: 'Failed to read jichitai schedule.'}]});
    }
}

module.exports = {
    entriesList, entryAdd, entryEdit, entryDestroy, entriesCopy,
    todosList, todoAdd, todoEdit, todoDone, todoOpen, todoDestroy,
    attendanceList, attendanceSet, publicSchedule,
    validateEntry, validateTodo
};
