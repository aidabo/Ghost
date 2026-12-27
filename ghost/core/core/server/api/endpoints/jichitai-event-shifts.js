// 行事の当日表（時刻 × 何を × 役割。計画 15.3「タイムテーブル」）の口。
//
// - 机（staff＋requireDeskRole）: `GET/POST /jichitai/events/:post_id/shifts`、`PUT/DELETE /jichitai/events/:post_id/shifts/:id`
// - 公開（members app・未ログイン可）: `GET /members/api/jichitai/events/:post_id/shifts` は
//   **is_public が真の行だけ**を、時刻・何を・役割・**担当者の名前（assignees）**で返す
//   （2026-12-06 の決定）。**メモ（note）は返さない**（自由記述。公開してよい文は title に書く）。
//   公開の口は行事の Post が**公開・掲載中**のときだけ返す（下書き・予約・members 限定は 404）。
// - `roles` と `assignees` は**送った配列で丸ごと置き換える**（省略すると空になる。PUT も同じ）。
const logging = require('@tryghost/logging');
const models = require('../../models');
const {isPubliclyReadablePost} = require('./utils/public-post');

const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ROLES = 10;
const MAX_ASSIGNEES = 10;

const asText = value => (typeof value === 'string' ? value.trim() : '');
const isId = value => OBJECT_ID_RE.test(String(value || '').trim());
/** Ghost の base が id・created_by・日時を作るための context（呼んだ人）。 */
const contextOf = req => ({context: {user: req.user?.id}});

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

function validateShift(body) {
    const details = {};
    const startTime = asText(body?.start_time);
    const endTime = asText(body?.end_time);
    const title = asText(body?.title);
    const note = asText(body?.note);
    if (!TIME_RE.test(startTime)) {
        details.start_time = '開始は 09:30 の形で入れてください。';
    }
    if (endTime && !TIME_RE.test(endTime)) {
        details.end_time = '終了は 09:30 の形で入れてください。';
    } else if (endTime && TIME_RE.test(startTime) && endTime < startTime) {
        // 文字列比較でよい（どちらも HH:MM の 0 詰め）
        details.end_time = '終了は開始より後にしてください。';
    }
    if (!title) {
        details.title = '何をするかを入れてください。';
    } else if (title.length > 191) {
        details.title = '何をするかは 191 文字までです。';
    }
    if (note.length > 500) {
        details.note = 'メモは 500 文字までです。';
    }
    const rawRoles = Array.isArray(body?.roles) ? body.roles : [];
    // 重複は先に除く（10 個の上限は「送った数」ではなく「残る数」で見る）
    const roles = [...new Set(rawRoles.map(role => asText(role)).filter(Boolean))];
    if (roles.length > MAX_ROLES) {
        details.roles = `役割は ${MAX_ROLES} 個までです。`;
    }
    if (roles.some(role => role.length > 40)) {
        details.roles = '役割は 1 つ 40 文字までです。';
    }
    const rawAssignees = Array.isArray(body?.assignees) ? body.assignees : [];
    const assignees = [...new Set(rawAssignees.map(name => asText(name)).filter(Boolean))];
    if (assignees.length > MAX_ASSIGNEES) {
        details.assignees = `担当は ${MAX_ASSIGNEES} 人までです。`;
    }
    if (assignees.some(name => name.length > 40)) {
        details.assignees = '担当の名前は 1 人 40 文字までです。';
    }
    if (body?.is_public !== undefined && typeof body.is_public !== 'boolean') {
        details.is_public = '公開は true / false で送ってください。';
    }
    let date = null;
    if (body?.date !== undefined && body?.date !== null && asText(body.date) !== '') {
        date = dateOnly(body.date);
        if (!date) {
            details.date = '日付は 2026-07-25 の形で入れてください。';
        }
    }
    return {
        ok: Object.keys(details).length === 0,
        details,
        value: {
            date,
            start_time: startTime,
            end_time: endTime || null,
            title,
            note,
            roles: JSON.stringify(roles),
            assignees: JSON.stringify(assignees),
            is_public: body?.is_public === true
        }
    };
}

async function ensurePost(postId) {
    return await models.Post.findOne({id: postId}, {context: {internal: true}, require: false});
}

async function list(req, res) {
    const postId = asText(req.params.post_id);
    if (!isId(postId)) {
        return notFound(res, 'Event not found.');
    }
    try {
        res.json({shifts: await models.JichitaiEventShift.listForEvent(postId)});
    } catch (error) {
        sendError(res, error, 'Failed to read jichitai event shifts.');
    }
}

async function add(req, res) {
    const postId = asText(req.params.post_id);
    if (!isId(postId)) {
        return notFound(res, 'Event not found.');
    }
    const input = validateShift(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        const post = await ensurePost(postId);
        if (!post) {
            return notFound(res, 'Event not found.');
        }
        const shift = await models.JichitaiEventShift.add({...input.value, event_post_id: postId}, contextOf(req));
        res.status(201).json({shift: shift.toJSON ? shift.toJSON() : shift});
    } catch (error) {
        sendError(res, error, 'Failed to add jichitai event shift.');
    }
}

async function edit(req, res) {
    const postId = asText(req.params.post_id);
    const id = asText(req.params.id);
    if (!isId(postId) || !isId(id)) {
        return notFound(res, 'Shift not found.');
    }
    const input = validateShift(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        const existing = await models.JichitaiEventShift.findOne({id, event_post_id: postId}, {require: false});
        if (!existing) {
            return notFound(res, 'Shift not found.');
        }
        const shift = await models.JichitaiEventShift.edit(input.value, {id, ...contextOf(req)});
        res.json({shift: shift.toJSON ? shift.toJSON() : shift});
    } catch (error) {
        sendError(res, error, 'Failed to edit jichitai event shift.');
    }
}

async function destroy(req, res) {
    const postId = asText(req.params.post_id);
    const id = asText(req.params.id);
    if (!isId(postId) || !isId(id)) {
        return notFound(res, 'Shift not found.');
    }
    try {
        const existing = await models.JichitaiEventShift.findOne({id, event_post_id: postId}, {require: false});
        if (!existing) {
            return notFound(res, 'Shift not found.');
        }
        await models.JichitaiEventShift.destroy({id});
        res.status(204).send();
    } catch (error) {
        sendError(res, error, 'Failed to delete jichitai event shift.');
    }
}

async function publicList(req, res) {
    const postId = asText(req.params.post_id);
    if (!isId(postId)) {
        return notFound(res, 'Event not found.');
    }
    try {
        // 公開・掲載中（だれでも読める）の行事だけ返す（下書き・予約・members 限定は 404）
        const post = await models.Post.findOne({id: postId}, {context: {internal: true}, require: false});
        if (!isPubliclyReadablePost(post)) {
            return notFound(res, 'Event not found.');
        }
        res.json({shifts: await models.JichitaiEventShift.listPublicForEvent(postId)});
    } catch (error) {
        logging.error(error);
        res.status(500).json({errors: [{message: 'Failed to read jichitai event shifts.'}]});
    }
}

module.exports = {list, add, edit, destroy, publicList, validateShift};
