// AI で読んだ写真の枚数（費用の歯止め。計画 15 章の未決 7・11。机: staff＋requireDeskRole）。
//
// - 1 か月（JST の YYYY-MM）ごとの合計を 1 行で持つ。領収書と花代で同じ数
// - 上限の数（AI_PHOTO_MONTHLY_LIMIT）は Host の環境変数。Host は読み取りの**前に**
//   枚数を予約する（`POST {month, count, limit}`）。上限を超える予約は 429 で断る
// - **limit 0（無制限）は受けない**（無制限のとき Host はここを呼ばない）。
//   1〜100000 の整数だけ受ける（誰かが 0 を送って上限を外せないように）
// - count は **負**も受ける（読まなかった枚の払い戻し。-1〜-50。used は 0 未満にしない）
// - 予約は 1 つの UPDATE（used + count <= limit のときだけ足す）で行う。
//   同時に読まれても、上限を大きく超えない（1 文で判定と加算をする）
// - GET ?month= はその月の合計（表示用）
const logging = require('@tryghost/logging');
const models = require('../../models');

const MAX_RESERVE = 50;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const asText = value => (typeof value === 'string' ? value.trim() : '');

function sendError(res, error, message) {
    const status = error?.statusCode || 500;
    if (status >= 500) {
        logging.error(error);
        return res.status(500).json({errors: [{message}]});
    }
    res.status(status).json({errors: [{message: error?.message || message}]});
}

const table = () => models.Base.knex('jichitai_ai_photo_months');

const monthRow = async month => table().where({month}).first();

async function deskGet(req, res) {
    const month = asText(req.query?.month);
    if (!MONTH_RE.test(month)) {
        return res.status(400).json({errors: [{message: 'month は 2026-12 の形で指定してください。'}]});
    }
    try {
        const row = await monthRow(month);
        res.json({month, used: Number(row?.used ?? 0)});
    } catch (error) {
        sendError(res, error, 'Failed to read AI photo reads.');
    }
}

async function reserve(req, res) {
    const month = asText(req.body?.month);
    const count = Number(req.body?.count ?? 1);
    const limit = Number(req.body?.limit ?? 0);
    const details = {};
    if (!MONTH_RE.test(month)) {
        details.month = 'month は 2026-12 の形で送ってください。';
    }
    if (!Number.isInteger(count) || count === 0 || Math.abs(count) > MAX_RESERVE) {
        details.count = `count は ±1〜${MAX_RESERVE} の整数です（負は払い戻し）。`;
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 100000) {
        details.limit = 'limit は 1〜100000 の整数です（無制限のときは呼びません）。';
    }
    if (Object.keys(details).length > 0) {
        return res.status(422).json({errors: [{message: '入力を確かめてください。', details}]});
    }

    const now = new Date();
    try {
        // 月の行が無ければ 0 で作る（同時でも 1 行）
        await table().insert({month, used: 0, updated_at: now}).onConflict('month').ignore();

        // 判定と加算を 1 文で行う。払い戻し（負）は used が 0 を下回らないときだけ
        const query = table().where({month});
        if (count > 0) {
            query.andWhereRaw('used + ? <= ?', [count, limit]);
        } else {
            query.andWhereRaw('used + ? >= 0', [count]);
        }
        const affected = await query.increment({used: count});
        if (affected) {
            await table().where({month}).update({updated_at: now});
        }

        const row = await monthRow(month);
        const used = Number(row?.used ?? 0);
        if (!affected) {
            if (count < 0) {
                return res.status(409).json({
                    errors: [{message: '戻す数が今月の合計より多いです。'}],
                    month,
                    used,
                    remaining: Math.max(0, limit - used)
                });
            }
            return res.status(429).json({
                errors: [{message: '今月 AI で読める写真の上限に達しました。'}],
                month,
                used,
                remaining: 0
            });
        }
        res.status(201).json({
            month,
            used,
            remaining: Math.max(0, limit - used),
            reserved: count
        });
    } catch (error) {
        sendError(res, error, 'Failed to reserve AI photo reads.');
    }
}

module.exports = {
    deskGet,
    reserve
};
