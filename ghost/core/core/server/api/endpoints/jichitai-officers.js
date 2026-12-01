// 自治会の役員の名簿（jichitai_officers）の口。
//
// - 読者面: `GET /members/api/jichitai/officers`（未ログインでも呼べる）
//   - 未ログイン: 役職・名前だけ。電話・メモは返さない
//   - 会員セッションがある: **同意（tel_consent）がある行だけ**電話を返す
//   - メモ（note）は返さない（画面に出さない決まり）
// - 役員の机: `/ghost/api/admin/jichitai/officers`（staff セッション。authAdminApi）
//   一覧・追加・変更・削除。名簿の管理用に電話・同意・メモも扱う。
//
// 電話はサイト設定 my_config には置かない（Content API の公開の settings に出るため）。
// **「会員」の前提**: ここでは Ghost の member セッションがある人を会員として扱う（自治会テナントは
// 招待で会員を作る運用。誰でも登録できる設定にした場合は、登録しただけの人も同意の行の電話を読める。
// 絞りたくなったら status・ラベルなどで確かめる。2026-12-01 時点の前提）。
// 設計: docs/planning/jichitai-tenant-plan.md 4.1・4.2・13.5・未決 21。
const errors = require('@tryghost/errors');
const logging = require('@tryghost/logging');
const models = require('../../models');
const membersService = require('../../services/members');

const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;
const MAX_ROLE = 191;
const MAX_NAME = 191;
const MAX_TEL = 191;
const MAX_NOTE = 1000;
const MAX_TERM = 191;
const MAX_SORT = 100000;

const asText = value => (typeof value === 'string' ? value.trim() : '');

/** 入力を確かめる（staff の追加・変更だけ）。返り値はそのまま DB に入れてよい形。 */
function validateInput(body) {
    const errorsByField = {};
    const role = asText(body?.role);
    const name = asText(body?.name);
    const tel = asText(body?.tel);
    const note = asText(body?.note);
    const term = asText(body?.term);
    if (!name) {
        errorsByField.name = '名前を入れてください。';
    } else if (name.length > MAX_NAME) {
        errorsByField.name = `名前は ${MAX_NAME} 文字までです。`;
    }
    if (role.length > MAX_ROLE) {
        errorsByField.role = `役職は ${MAX_ROLE} 文字までです。`;
    }
    if (tel.length > MAX_TEL) {
        errorsByField.tel = `電話は ${MAX_TEL} 文字までです。`;
    }
    if (note.length > MAX_NOTE) {
        errorsByField.note = `メモは ${MAX_NOTE} 文字までです。`;
    }
    if (term.length > MAX_TERM) {
        errorsByField.term = `任期は ${MAX_TERM} 文字までです。`;
    }
    // 同意は true/false だけで受ける（"true" などの文字列は同意とみなさない）。
    const telConsent = body?.tel_consent === true;
    if (body?.tel_consent !== undefined && typeof body.tel_consent !== 'boolean') {
        errorsByField.tel_consent = '同意は true / false で送ってください。';
    }
    // 電話が空なら同意は意味がないので、同意は立てない（空の番号を「同意あり」にしない）。
    const consent = tel ? telConsent : false;
    let sortOrder = 0;
    if (body?.sort_order !== undefined) {
        if (!Number.isInteger(body.sort_order) || body.sort_order < 0 || body.sort_order > MAX_SORT) {
            errorsByField.sort_order = `並び順は 0〜${MAX_SORT} の整数です。`;
        } else {
            sortOrder = body.sort_order;
        }
    }
    return {
        ok: Object.keys(errorsByField).length === 0,
        errors: errorsByField,
        value: {role, name, tel, tel_consent: consent, note, term, sort_order: sortOrder}
    };
}

/**
 * bookshelf のモデルは値をプロパティとして持たない（id 以外）。応答に使うときは `toJSON()` を通す。
 * 素のオブジェクトが来たとき（テスト・将来の別の呼び方）はそのまま使う。
 */
function jsonOf(row) {
    return row && typeof row.toJSON === 'function' ? row.toJSON() : row;
}

function normalizeDeskRow(row) {
    return {
        id: row.id,
        role: row.role || '',
        name: row.name || '',
        tel: row.tel || '',
        tel_consent: Boolean(row.tel_consent),
        note: row.note || '',
        term: row.term || '',
        sort_order: Number(row.sort_order || 0)
    };
}

function sendError(res, error, message) {
    const status = error?.statusCode || 500;
    if (status >= 500) {
        logging.error(error);
        return res.status(500).json({errors: [{message}]});
    }
    res.status(status).json({errors: [{message: error?.message || message}]});
}

/**
 * 机の口（名簿）を使える staff の役割。`authAdminApi` は「ログインしている」ことしか見ないので、
 * **同意の無い電話・メモまで扱うこの口は役割で絞る**（Author・Contributor は不可）。
 * 役職（会長・会計など）では絞らない（計画 7 章: 役職は権限に使わない。実際に動く役員は少ない）。
 */
const DESK_ROLES = ['Owner', 'Administrator', 'Super Editor', 'Editor'];

/**
 * 役割を確かめる middleware（custom-routes から staff の口に挟む）。
 * ログインしていない・役割が足りないときは 403。確かめられないときは 500（通さない）。
 */
async function requireDeskRole(req, res, next) {
    try {
        if (!req.user?.id) {
            throw new errors.NoPermissionError({message: 'Authorization failed'});
        }
        const user = await models.User.findOne({id: req.user.id}, {withRelated: ['roles']});
        const roles = user ? user.related('roles').map(role => role.get('name')) : [];
        if (!roles.some(name => DESK_ROLES.includes(name))) {
            throw new errors.NoPermissionError({message: 'Authorization failed'});
        }
        next();
    } catch (error) {
        next(error);
    }
}

/** 会員セッション（無ければ null）。未ログインは普通の状態なので 400 も飲む。 */
async function memberOf(req, res) {
    try {
        const member = await membersService.ssr.getMemberDataFromSession(req, res);
        return member?.id ? member : null;
    } catch (error) {
        if (error?.statusCode >= 500) {
            logging.error(error);
        }
        return null;
    }
}

/** 読者面の一覧。未ログインは役職・名前だけ、会員は同意の行だけ電話つき。 */
async function publicList(req, res) {
    try {
        const member = await memberOf(req, res);
        const officers = await models.JichitaiOfficer.listForReader({withTel: Boolean(member)});
        res.json({officers});
    } catch (error) {
        logging.error(error);
        res.status(500).json({errors: [{message: 'Failed to read jichitai officers.'}]});
    }
}

/** 机の一覧（staff）。 */
async function deskList(req, res) {
    try {
        const rows = await models.JichitaiOfficer.listForDesk();
        res.json({officers: rows.map(normalizeDeskRow)});
    } catch (error) {
        sendError(res, error, 'Failed to read jichitai officers.');
    }
}

/** 名簿に足す（staff）。 */
async function add(req, res) {
    const input = validateInput(req.body);
    if (!input.ok) {
        return res.status(400).json({errors: [{message: '入力を確かめてください。', details: input.errors}]});
    }
    try {
        const now = new Date();
        const officer = await models.JichitaiOfficer.add({
            ...input.value,
            created_at: now,
            updated_at: now
        });
        res.status(201).json({officer: normalizeDeskRow(jsonOf(officer))});
    } catch (error) {
        sendError(res, error, 'Failed to add jichitai officer.');
    }
}

/** 名簿の 1 行を変える（staff）。 */
async function edit(req, res) {
    const id = String(req.params.id || '');
    if (!OBJECT_ID_RE.test(id)) {
        return res.status(404).json({errors: [{message: 'Officer not found.'}]});
    }
    const input = validateInput(req.body);
    if (!input.ok) {
        return res.status(400).json({errors: [{message: '入力を確かめてください。', details: input.errors}]});
    }
    try {
        // 事前の findOne はしない（その間に行が消される競合を作らない）。無ければ model の edit が 404 を投げる。
        const officer = await models.JichitaiOfficer.edit({
            ...input.value,
            updated_at: new Date()
        }, {id});
        res.json({officer: normalizeDeskRow(jsonOf(officer))});
    } catch (error) {
        if (error?.statusCode === 404 || error?.errorType === 'NotFoundError') {
            return res.status(404).json({errors: [{message: 'Officer not found.'}]});
        }
        sendError(res, error, 'Failed to edit jichitai officer.');
    }
}

/** 名簿から消す（staff）。 */
async function destroy(req, res) {
    const id = String(req.params.id || '');
    if (!OBJECT_ID_RE.test(id)) {
        return res.status(404).json({errors: [{message: 'Officer not found.'}]});
    }
    try {
        const existing = await models.JichitaiOfficer.findOne({id}, {require: false});
        if (!existing) {
            return res.status(404).json({errors: [{message: 'Officer not found.'}]});
        }
        await models.JichitaiOfficer.destroy({id});
        res.status(204).send();
    } catch (error) {
        sendError(res, error, 'Failed to delete jichitai officer.');
    }
}

module.exports = {publicList, deskList, add, edit, destroy, validateInput, requireDeskRole};
