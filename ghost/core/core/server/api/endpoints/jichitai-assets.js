// 自治会の主要財産・主要備品の口（監査資料の「財産報告」）。
//
// - 机だけ（staff＋requireDeskRole）: `GET /jichitai/assets?kind=`、`POST`、`PUT/DELETE /jichitai/assets/:id`、
//   `POST /jichitai/assets/import`（Excel から一度に。その種類が空のときだけ）
// - **公開しない**（役員だけ）
//
// 本文と応答の例:
// - 追加 `POST /jichitai/assets` body `{kind: 'equipment', sort_order: 1, acquired: 'H 4年 7月', name: '物置',
//   quantity: '1戸', note: 'プレハブ造り', disposed_on: null}` → 201 `{asset: {...}}`
// - 一度に `POST /jichitai/assets/import` body `{kind: 'property', items: [{sort_order, acquired, name, quantity, note}, ...]}`
//   → 200 `{imported: 24}`（その種類に行があれば 409）。本文の上限は 2mb（500 行 × 備考 1000 文字が入る大きさ）
// - 一覧は**処分した行も返す**（机で直せるように）。年度末の一覧から除くのは front
const logging = require('@tryghost/logging');
const models = require('../../models');

const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const KINDS = ['property', 'equipment'];
const MAX_IMPORT = 500;

const asText = value => (typeof value === 'string' ? value.trim() : (typeof value === 'number' && Number.isFinite(value) ? String(value) : ''));
const isId = value => OBJECT_ID_RE.test(String(value || '').trim());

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
const notFound = res => res.status(404).json({errors: [{message: 'Asset not found.'}]});

/** 1 行を確かめる。prefix は一度に入れるときの「3 行目: 」など。 */
function validateAsset(body, {requireKind = true} = {}) {
    const details = {};
    const kind = asText(body?.kind);
    const sortOrder = body?.sort_order === undefined || body?.sort_order === null || body?.sort_order === '' ? 0 : Number(body.sort_order);
    const acquired = asText(body?.acquired);
    const name = asText(body?.name);
    const quantity = asText(body?.quantity);
    const note = asText(body?.note);
    const disposedRaw = body?.disposed_on;
    const disposedOn = disposedRaw === undefined || disposedRaw === null || disposedRaw === '' ? null : asText(disposedRaw);

    if (requireKind && !KINDS.includes(kind)) {
        details.kind = '主要財産（property）か主要備品（equipment）かを選んでください。';
    }
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) {
        details.sort_order = 'No. は 0 以上の整数にしてください。';
    }
    if (!name) {
        details.name = '名称を入れてください。';
    } else if (name.length > 191) {
        details.name = '名称は 191 文字までです。';
    }
    if (acquired.length > 64) {
        details.acquired = '取得年月日は 64 文字までです。';
    }
    if (quantity.length > 64) {
        details.quantity = '数量は 64 文字までです。';
    }
    if (note.length > 1000) {
        details.note = '備考は 1000 文字までです。';
    }
    if (disposedOn !== null && !isDate(disposedOn)) {
        details.disposed_on = '処分した日は YYYY-MM-DD で入れてください。';
    }
    return {
        ok: Object.keys(details).length === 0,
        details,
        value: {kind, sort_order: sortOrder, acquired, name, quantity, note, disposed_on: disposedOn}
    };
}

async function list(req, res) {
    const kind = asText(req.query.kind);
    if (kind && !KINDS.includes(kind)) {
        return invalid(res, {kind: 'property か equipment を指定してください。'});
    }
    try {
        res.json({assets: await models.JichitaiAsset.list(kind || null)});
    } catch (error) {
        sendError(res, error, 'Failed to read jichitai assets.');
    }
}

async function add(req, res) {
    const input = validateAsset(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        const now = new Date();
        const asset = await models.JichitaiAsset.add(
            {...input.value, created_by: req.user?.id || null, created_at: now, updated_at: now},
            {context: {user: req.user?.id}}
        );
        res.status(201).json({asset: asset.toJSON ? asset.toJSON() : asset});
    } catch (error) {
        sendError(res, error, 'Failed to add a jichitai asset.');
    }
}

async function edit(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res);
    }
    const input = validateAsset(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        const asset = await models.JichitaiAsset.edit({...input.value, updated_at: new Date()}, {id});
        res.json({asset: asset.toJSON ? asset.toJSON() : asset});
    } catch (error) {
        if (error?.statusCode === 404 || error?.errorType === 'NotFoundError') {
            return notFound(res);
        }
        sendError(res, error, 'Failed to edit a jichitai asset.');
    }
}

async function destroy(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return notFound(res);
    }
    try {
        const existing = await models.JichitaiAsset.findOne({id}, {require: false});
        if (!existing) {
            return notFound(res);
        }
        await models.JichitaiAsset.destroy({id});
        res.status(204).send();
    } catch (error) {
        sendError(res, error, 'Failed to delete a jichitai asset.');
    }
}

/** Excel から一度に入れる（その種類が空のときだけ。1 行でも直すところがあれば何も入れない）。 */
async function importAssets(req, res) {
    const kind = asText(req.body?.kind);
    const items = req.body?.items;
    if (!KINDS.includes(kind)) {
        return invalid(res, {kind: '主要財産（property）か主要備品（equipment）かを選んでください。'});
    }
    if (!Array.isArray(items) || items.length === 0 || items.length > MAX_IMPORT) {
        return invalid(res, {items: `行を 1〜${MAX_IMPORT} 行入れてください。`});
    }
    const rows = [];
    const details = {};
    items.forEach((item, index) => {
        const input = validateAsset(item, {requireKind: false});
        if (!input.ok) {
            details[`items.${index}`] = Object.values(input.details).join(' ');
        } else if (input.value.disposed_on !== null) {
            details[`items.${index}`] = '一度に入れる行に処分した日は入れられません。';
        } else {
            const {sort_order: sortOrder, acquired, name, quantity, note} = input.value;
            rows.push({sort_order: sortOrder, acquired, name, quantity, note});
        }
    });
    if (Object.keys(details).length > 0) {
        return invalid(res, details);
    }
    try {
        const imported = await models.JichitaiAsset.importRows(kind, rows, req.user?.id || null);
        res.json({imported: Number(imported) || 0});
    } catch (error) {
        if (error?.statusCode === 409 || error?.errorType === 'ConflictError') {
            return res.status(409).json({errors: [{message: error.message}]});
        }
        sendError(res, error, 'Failed to import jichitai assets.');
    }
}

module.exports = {list, add, edit, destroy, importAssets, validateAsset, isDate};
