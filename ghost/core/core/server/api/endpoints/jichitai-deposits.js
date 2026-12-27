// 会費の入金（銀行への入金。計画 5.3）の口（机: staff＋requireDeskRole）。
//
// - 一覧は回（round_id）で絞る。入金日の新しい順
// - 金額は円（1 以上）。手数料は 0 以上（集金の合計から引いて突き合わせる）
// - 差額の理由は memo に残す（「振込手数料」「未集金 1 件」など）
const logging = require('@tryghost/logging');
const models = require('../../models');
/** Ghost の base が id・created_by・日時を作るための context（呼んだ人）。 */
const contextOf = req => ({context: {user: req.user?.id}});

const MAX_AMOUNT = 1000000000;
const ID_RE = /^[0-9a-f]{24}$/i;

const asText = value => (typeof value === 'string' ? value.trim() : '');

function dateOnly(value) {
    const text = asText(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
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

/** 入力を確かめる（round_id の実在は add/edit で見る）。 */
function validateDeposit(body) {
    const details = {};
    const roundId = asText(body?.round_id);
    const memo = asText(body?.memo);
    if (!ID_RE.test(roundId)) {
        details.round_id = '回（round_id）を選んでください。';
    }
    const receivedOn = dateOnly(body?.received_on);
    if (!receivedOn) {
        details.received_on = '入金日は 2026-11-28 の形で入れてください。';
    }
    const amount = Number.isInteger(body?.amount) && body.amount > 0 && body.amount <= MAX_AMOUNT ? body.amount : null;
    if (amount === null) {
        details.amount = '金額は 1 以上の整数（円）です。';
    }
    const fee = body?.fee === undefined || body?.fee === null || body?.fee === ''
        ? 0
        : (Number.isInteger(body.fee) && body.fee >= 0 && body.fee <= MAX_AMOUNT ? body.fee : null);
    if (fee === null) {
        details.fee = '手数料は 0 以上の整数（円）です。';
    }
    if (memo.length > 1000) {
        details.memo = 'メモは 1000 文字までです。';
    }
    return {
        ok: Object.keys(details).length === 0,
        details,
        value: {
            round_id: roundId,
            received_on: receivedOn,
            amount: amount ?? 0,
            fee: fee ?? 0,
            memo
        }
    };
}

const roundExists = async roundId => Boolean(await models.JichitaiFeeRound.findOne({id: roundId}, {require: false}));

async function deskList(req, res) {
    const roundId = asText(req.query?.round_id);
    if (!ID_RE.test(roundId)) {
        return res.status(400).json({errors: [{message: '回（round_id）を指定してください。'}]});
    }
    try {
        res.json({deposits: await models.JichitaiDeposit.list(roundId)});
    } catch (error) {
        sendError(res, error, 'Failed to read jichitai deposits.');
    }
}

async function add(req, res) {
    const input = validateDeposit(req.body);
    if (!input.ok) {
        return res.status(400).json({errors: [{message: '入力を確かめてください。', details: input.details}]});
    }
    try {
        if (!(await roundExists(input.value.round_id))) {
            return res.status(400).json({errors: [{message: '入力を確かめてください。', details: {round_id: '回が見つかりません。'}}]});
        }
        const deposit = await models.JichitaiDeposit.add(input.value, contextOf(req));
        res.status(201).json({deposit: deposit.toJSON ? deposit.toJSON() : deposit});
    } catch (error) {
        sendError(res, error, 'Failed to add jichitai deposit.');
    }
}

async function edit(req, res) {
    const id = asText(req.params.id);
    if (!ID_RE.test(id)) {
        return res.status(404).json({errors: [{message: 'Deposit not found.'}]});
    }
    const input = validateDeposit(req.body);
    if (!input.ok) {
        return res.status(400).json({errors: [{message: '入力を確かめてください。', details: input.details}]});
    }
    try {
        if (!(await roundExists(input.value.round_id))) {
            return res.status(400).json({errors: [{message: '入力を確かめてください。', details: {round_id: '回が見つかりません。'}}]});
        }
        const deposit = await models.JichitaiDeposit.edit(input.value, {id, ...contextOf(req)});
        res.json({deposit: deposit.toJSON ? deposit.toJSON() : deposit});
    } catch (error) {
        if (error?.statusCode === 404 || error?.errorType === 'NotFoundError') {
            return res.status(404).json({errors: [{message: 'Deposit not found.'}]});
        }
        sendError(res, error, 'Failed to edit jichitai deposit.');
    }
}

async function destroy(req, res) {
    const id = asText(req.params.id);
    if (!ID_RE.test(id)) {
        return res.status(404).json({errors: [{message: 'Deposit not found.'}]});
    }
    try {
        const existing = await models.JichitaiDeposit.findOne({id}, {require: false});
        if (!existing) {
            return res.status(404).json({errors: [{message: 'Deposit not found.'}]});
        }
        await models.JichitaiDeposit.destroy({id});
        res.status(204).send();
    } catch (error) {
        sendError(res, error, 'Failed to delete jichitai deposit.');
    }
}

module.exports = {deskList, add, edit, destroy, validateDeposit};
