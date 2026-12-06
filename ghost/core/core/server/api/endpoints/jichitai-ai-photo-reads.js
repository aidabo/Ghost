// AI で読んだ写真の回数（費用の歯止め。計画 15 章の未決 7・11。机: staff＋requireDeskRole）。
//
// - 1 行 = 1 枚。領収書・花代の読み取りの前に「今月あと何枚読めるか」を Host が見る
// - 上限の数（AI_PHOTO_MONTHLY_LIMIT）は Host の環境変数。ここは数えるだけ
// - GET ?from=<ISO>&to=<ISO>: その間の枚数（Host が JST の月初・翌月初を渡す）
// - POST {kind, count}: 読んだ枚数を足す（1〜50）
const logging = require('@tryghost/logging');
const models = require('../../models');

const MAX_ADD = 50;
const KINDS = new Set(['receipt', 'donation', 'photo']);

const asText = value => (typeof value === 'string' ? value.trim() : '');

function parseDate(value) {
    const text = asText(value);
    if (!text) {
        return null;
    }
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date;
}

function sendError(res, error, message) {
    const status = error?.statusCode || 500;
    if (status >= 500) {
        logging.error(error);
        return res.status(500).json({errors: [{message}]});
    }
    res.status(status).json({errors: [{message: error?.message || message}]});
}

const table = () => models.Base.knex('jichitai_ai_photo_reads');

async function deskCount(req, res) {
    const from = parseDate(req.query?.from);
    const to = parseDate(req.query?.to);
    if (!from || !to || from >= to) {
        return res.status(400).json({errors: [{message: 'from と to（ISO の日時）を指定してください。'}]});
    }
    try {
        const rows = await table()
            .where('created_at', '>=', from)
            .andWhere('created_at', '<', to)
            .count({count: '*'});
        const first = Array.isArray(rows) ? rows[0] : rows;
        const count = Number(first?.count ?? 0) || 0;
        res.json({count});
    } catch (error) {
        sendError(res, error, 'Failed to count AI photo reads.');
    }
}

async function add(req, res) {
    const kind = asText(req.body?.kind) || 'photo';
    if (!KINDS.has(kind)) {
        return res.status(422).json({errors: [{message: 'kind は receipt・donation・photo のどれかです。'}]});
    }
    const count = Number(req.body?.count ?? 1);
    if (!Number.isInteger(count) || count < 1 || count > MAX_ADD) {
        return res.status(422).json({errors: [{message: `count は 1〜${MAX_ADD} の整数です。`}]});
    }
    const now = new Date();
    const userId = req.user?.id ? String(req.user.id) : null;
    try {
        // id は 24 桁の hex（ほかの表と同じ形）
        const ObjectId = require('bson-objectid').default;
        const payload = Array.from({length: count}, () => ({
            id: ObjectId().toHexString(),
            kind,
            created_by: userId,
            created_at: now
        }));
        await table().insert(payload);
        res.status(201).json({added: payload.length});
    } catch (error) {
        sendError(res, error, 'Failed to add AI photo reads.');
    }
}

module.exports = {
    deskCount,
    add
};
