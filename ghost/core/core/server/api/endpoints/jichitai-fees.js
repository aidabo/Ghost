// 自治会の会費（世帯・回・支払い）の机の口（staff セッション。authAdminApi＋requireDeskRole）。
//
// お金の決まり（計画 5.3・5.4）:
// - 支払い: draft（下書き）→ submitted（提出）→ confirmed（確定）。差し戻しは submitted → draft
// - 会計が直接入れる行は draft → confirmed へ（提出を飛ばしてよい）
// - 確定した行は消さない・上書きしない。訂正は**金額が負の取り消しの行**（reversal_of が元の行。
//   元の行は confirmed のまま残り reversed_at が立つ）。合計は confirmed + reversal の和
// - 誰が作った・確定したかは行に残す（created_by_* / confirmed_by_*）
// - 班（band_name）は任意（NULL 可。計画 7 章）
// 設計: docs/planning/jichitai-tenant-plan.md 5.3・5.4・7 章。
const logging = require('@tryghost/logging');
const models = require('../../models');

const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_MONEY = 1000000000;
const MAX_MEMO = 1000;
const MAX_BAND = 191;
const METHODS = ['cash', 'transfer'];

const asText = value => (typeof value === 'string' ? value.trim() : '');
const isId = value => OBJECT_ID_RE.test(String(value || '').trim());

/** 'YYYY-MM-DD' を UTC の 0 時にする（形が違う・ありえない日付は null）。 */
function dateOnly(value) {
    const text = asText(value);
    if (!DATE_RE.test(text)) {
        return null;
    }
    const date = new Date(`${text}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) {
        return null;
    }
    // 2026-02-31 のような繰り上がりを弾く（入れた値と同じ日付か）
    return date.toISOString().slice(0, 10) === text ? date : null;
}

const money = value => (Number.isInteger(value) && value >= 0 && value <= MAX_MONEY ? value : null);

function sendError(res, error, message) {
    const status = error?.statusCode || 500;
    if (status >= 500) {
        logging.error(error);
        return res.status(500).json({errors: [{message}]});
    }
    res.status(status).json({errors: [{message: error?.message || message}]});
}

const invalid = (res, details) => res.status(400).json({errors: [{message: '入力を確かめてください。', details}]});

/** 回の入力（year・round・name は必須。amount・due_on は任意）。 */
function validateRoundInput(body) {
    const details = {};
    const year = body?.year;
    const round = body?.round;
    const name = asText(body?.name);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        details.year = '年度を入れてください（例: 2026）。';
    }
    if (!Number.isInteger(round) || round < 1 || round > 12) {
        details.round = '回は 1〜12 です。';
    }
    if (!name) {
        details.name = '名前を入れてください。';
    } else if (name.length > 191) {
        details.name = '名前は 191 文字までです。';
    }
    let amount = null;
    if (body?.amount !== undefined && body?.amount !== null) {
        amount = money(body.amount);
        if (amount === null) {
            details.amount = '金額は 0 以上の整数（円）です。';
        }
    }
    let dueOn = null;
    if (body?.due_on !== undefined && body?.due_on !== null && asText(body.due_on) !== '') {
        dueOn = dateOnly(body.due_on);
        if (!dueOn) {
            details.due_on = '期日は 2026-11-28 の形で入れてください。';
        }
    }
    return {ok: Object.keys(details).length === 0, details, value: {year, round, name, amount, due_on: dueOn}};
}

/**
 * 支払いの入力（金額は必須。method は既定 cash）。`withRefs` のとき回と世帯の id も確かめる。
 * **PUT は全体を置き換える**（省いた項目は既定値に戻る。変えるときは画面が全項目を送る）。
 */
function validatePaymentInput(body, {withRefs}) {
    const details = {};
    const value = {};
    if (withRefs) {
        value.round_id = asText(body?.round_id);
        value.household_id = asText(body?.household_id);
        if (!isId(value.round_id)) {
            details.round_id = '回を選んでください。';
        }
        if (!isId(value.household_id)) {
            details.household_id = '世帯を選んでください。';
        }
    }
    const amount = money(body?.amount);
    if (amount === null || amount === 0) {
        details.amount = '金額は 1 以上の整数（円）です。';
    } else {
        value.amount = amount;
    }
    const method = asText(body?.method) || 'cash';
    if (!METHODS.includes(method)) {
        details.method = '現金か振込を選んでください。';
    } else {
        value.method = method;
    }
    value.paid_on = null;
    if (body?.paid_on !== undefined && body?.paid_on !== null && asText(body.paid_on) !== '') {
        value.paid_on = dateOnly(body.paid_on);
        if (!value.paid_on) {
            details.paid_on = '日付は 2026-11-28 の形で入れてください。';
        }
    }
    const bandName = asText(body?.band_name);
    if (bandName.length > MAX_BAND) {
        details.band_name = `班は ${MAX_BAND} 文字までです。`;
    } else {
        value.band_name = bandName || null;
    }
    const memo = asText(body?.memo);
    if (memo.length > MAX_MEMO) {
        details.memo = `メモは ${MAX_MEMO} 文字までです。`;
    } else {
        value.memo = memo;
    }
    return {ok: Object.keys(details).length === 0, details, value};
}

// ---- 世帯 ----

async function householdsList(req, res) {
    try {
        const rows = await models.JichitaiHousehold.list();
        res.json({households: rows});
    } catch (error) {
        sendError(res, error, 'Failed to read jichitai households.');
    }
}

async function householdAdd(req, res) {
    const name = asText(req.body?.name);
    if (!name) {
        return invalid(res, {name: '世帯の名前を入れてください。'});
    }
    if (name.length > 191) {
        return invalid(res, {name: '世帯の名前は 191 文字までです。'});
    }
    try {
        const now = new Date();
        const household = await models.JichitaiHousehold.add({name, created_at: now, updated_at: now});
        res.status(201).json({household: household.toJSON ? household.toJSON() : household});
    } catch (error) {
        if (error?.code === 'ER_DUP_ENTRY' || String(error?.message || '').includes('UNIQUE constraint failed')) {
            return res.status(409).json({errors: [{message: '同じ名前の世帯があります。'}]});
        }
        sendError(res, error, 'Failed to add jichitai household.');
    }
}

async function householdEdit(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return res.status(404).json({errors: [{message: 'Household not found.'}]});
    }
    const name = asText(req.body?.name);
    if (!name) {
        return invalid(res, {name: '世帯の名前を入れてください。'});
    }
    if (name.length > 191) {
        return invalid(res, {name: '世帯の名前は 191 文字までです。'});
    }
    try {
        const household = await models.JichitaiHousehold.edit({name, updated_at: new Date()}, {id});
        res.json({household: household.toJSON ? household.toJSON() : household});
    } catch (error) {
        if (error?.statusCode === 404 || error?.errorType === 'NotFoundError') {
            return res.status(404).json({errors: [{message: 'Household not found.'}]});
        }
        sendError(res, error, 'Failed to edit jichitai household.');
    }
}

async function householdDestroy(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return res.status(404).json({errors: [{message: 'Household not found.'}]});
    }
    try {
        const existing = await models.JichitaiHousehold.findOne({id});
        if (!existing) {
            return res.status(404).json({errors: [{message: 'Household not found.'}]});
        }
        // 支払いの行がある世帯は消さない（お金の記録を勝手に消さない。名前を変えて使うか、行を消してから）
        const count = await models.JichitaiFeePayment.countForHousehold(id);
        if (count > 0) {
            return res.status(409).json({errors: [{message: '支払いの記録がある世帯は消せません（名前を変えて使ってください）。'}]});
        }
        // 会員が結ばれている世帯も消さない（結びが黙って外れないように。先に結びを外す）
        const linked = await models.JichitaiMemberHousehold.countForHousehold(id);
        if (linked > 0) {
            return res.status(409).json({errors: [{message: '会員が結ばれている世帯は消せません（先に結びを外してください）。'}]});
        }
        await models.JichitaiHousehold.destroy({id});
        res.status(204).send();
    } catch (error) {
        sendError(res, error, 'Failed to delete jichitai household.');
    }
}

// ---- 回 ----

async function roundsList(req, res) {
    try {
        const rows = await models.JichitaiFeeRound.list();
        res.json({rounds: rows});
    } catch (error) {
        sendError(res, error, 'Failed to read jichitai fee rounds.');
    }
}

// ---- 会員と世帯の結び（机） ----

async function memberHouseholdsList(req, res) {
    try {
        const result = await models.JichitaiMemberHousehold.listWithMembers();
        // 上限で切ったことが分かるように total も返す（画面で「上位 500 人 / 全 N 人」と出す）
        res.json({members: result.members, total: result.total, limit: result.limit});
    } catch (error) {
        sendError(res, error, 'Failed to read jichitai member households.');
    }
}

/** 会員を世帯に結ぶ（1 人 1 世帯。上書きする）。 */
async function memberHouseholdSet(req, res) {
    const memberId = asText(req.params.member_id);
    const householdId = asText(req.body?.household_id);
    if (!isId(memberId)) {
        return res.status(404).json({errors: [{message: 'Member not found.'}]});
    }
    if (!isId(householdId)) {
        return invalid(res, {household_id: '世帯を選んでください。'});
    }
    try {
        const [member, household] = await Promise.all([
            models.Member.findOne({id: memberId}, {require: false}),
            models.JichitaiHousehold.findOne({id: householdId}, {require: false})
        ]);
        if (!member) {
            return res.status(404).json({errors: [{message: 'Member not found.'}]});
        }
        if (!household) {
            return res.status(404).json({errors: [{message: '世帯が見つかりません。'}]});
        }
        const link = await models.JichitaiMemberHousehold.setForMember(memberId, householdId);
        res.json({member_household: link});
    } catch (error) {
        sendError(res, error, 'Failed to link jichitai member household.');
    }
}

async function memberHouseholdDelete(req, res) {
    const memberId = asText(req.params.member_id);
    if (!isId(memberId)) {
        return res.status(404).json({errors: [{message: 'Member not found.'}]});
    }
    try {
        await models.JichitaiMemberHousehold.removeForMember(memberId);
        res.status(204).send();
    } catch (error) {
        sendError(res, error, 'Failed to unlink jichitai member household.');
    }
}

async function roundAdd(req, res) {
    const input = validateRoundInput(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        const now = new Date();
        // `created_by` はベースモデル（events プラグイン）が options.context.user から入れる。
        // **context を渡さないと、この列は行の id になってしまう**（contextUser が this.get('id') に落ちるため。
        // 2026-12-01 に手元の Ghost で確認）。データ側で created_by を指定しても上書きされる。
        const round = await models.JichitaiFeeRound.add({
            ...input.value,
            created_at: now,
            updated_at: now
        }, {context: {user: req.user?.id}});
        res.status(201).json({round: round.toJSON ? round.toJSON() : round});
    } catch (error) {
        if (error?.code === 'ER_DUP_ENTRY' || String(error?.message || '').includes('UNIQUE constraint failed')) {
            return res.status(409).json({errors: [{message: '同じ年度・回があります。'}]});
        }
        sendError(res, error, 'Failed to add jichitai fee round.');
    }
}

async function roundEdit(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return res.status(404).json({errors: [{message: 'Fee round not found.'}]});
    }
    const input = validateRoundInput(req.body);
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        const round = await models.JichitaiFeeRound.edit({...input.value, updated_at: new Date()}, {id});
        res.json({round: round.toJSON ? round.toJSON() : round});
    } catch (error) {
        if (error?.statusCode === 404 || error?.errorType === 'NotFoundError') {
            return res.status(404).json({errors: [{message: 'Fee round not found.'}]});
        }
        if (error?.code === 'ER_DUP_ENTRY' || String(error?.message || '').includes('UNIQUE constraint failed')) {
            return res.status(409).json({errors: [{message: '同じ年度・回があります。'}]});
        }
        sendError(res, error, 'Failed to edit jichitai fee round.');
    }
}

// ---- 支払い ----

async function paymentsList(req, res) {
    try {
        const rows = await models.JichitaiFeePayment.listAll();
        res.json({payments: rows});
    } catch (error) {
        sendError(res, error, 'Failed to read jichitai fee payments.');
    }
}

async function paymentAdd(req, res) {
    const input = validatePaymentInput(req.body, {withRefs: true});
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        const [round, household] = await Promise.all([
            models.JichitaiFeeRound.findOne({id: input.value.round_id}, {require: false}),
            models.JichitaiHousehold.findOne({id: input.value.household_id}, {require: false})
        ]);
        if (!round) {
            return res.status(404).json({errors: [{message: '回が見つかりません。'}]});
        }
        if (!household) {
            return res.status(404).json({errors: [{message: '世帯が見つかりません。'}]});
        }
        const now = new Date();
        const payment = await models.JichitaiFeePayment.add({
            ...input.value,
            status: 'draft',
            created_by_kind: 'staff',
            created_by_id: req.user?.id || null,
            created_at: now,
            updated_at: now
        });
        res.status(201).json({payment: payment.toJSON ? payment.toJSON() : payment});
    } catch (error) {
        sendError(res, error, 'Failed to add jichitai fee payment.');
    }
}

async function paymentEdit(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return res.status(404).json({errors: [{message: 'Fee payment not found.'}]});
    }
    const input = validatePaymentInput(req.body, {withRefs: false});
    if (!input.ok) {
        return invalid(res, input.details);
    }
    try {
        // **条件付き更新**（確かめてから書くまでの間に、別の人が提出・確定しても上書きしない。計画 5.4）。
        // 出した行・確定した行・取り消しの行は直せない（差し戻すか、取り消しの行を足す）。
        const payment = await models.JichitaiFeePayment.updateIfStatus(id, ['draft'], {...input.value, updated_at: new Date()});
        if (!payment) {
            const existing = await models.JichitaiFeePayment.findById(id);
            if (!existing) {
                return res.status(404).json({errors: [{message: 'Fee payment not found.'}]});
            }
            return res.status(409).json({errors: [{message: '下書きだけ直せます（提出した行は差し戻してください）。'}]});
        }
        res.json({payment});
    } catch (error) {
        sendError(res, error, 'Failed to edit jichitai fee payment.');
    }
}

/** 状態を変える（条件付き更新。読んでから書くまでの競合で二重に変えない）。 */
async function transition(req, res, {from, to, fields = {}, message}) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return res.status(404).json({errors: [{message: 'Fee payment not found.'}]});
    }
    try {
        const row = await models.JichitaiFeePayment.findById(id);
        if (!row) {
            return res.status(404).json({errors: [{message: 'Fee payment not found.'}]});
        }
        const updated = await models.JichitaiFeePayment.updateIfStatus(id, from, {...fields, status: to, updated_at: new Date()});
        if (!updated) {
            return res.status(409).json({errors: [{message}]});
        }
        res.json({payment: updated});
    } catch (error) {
        sendError(res, error, 'Failed to update jichitai fee payment.');
    }
}

const paymentSubmit = (req, res) => transition(req, res, {
    from: ['draft'],
    to: 'submitted',
    message: '下書きだけ提出できます。'
});

const paymentReturn = (req, res) => transition(req, res, {
    from: ['submitted'],
    to: 'draft',
    message: '提出した行だけ差し戻せます。'
});

const paymentConfirm = (req, res) => transition(req, res, {
    from: ['draft', 'submitted'],
    to: 'confirmed',
    fields: {
        confirmed_by_kind: 'staff',
        confirmed_by_id: req.user?.id || null,
        confirmed_at: new Date()
    },
    message: '下書きか提出の行だけ確定できます。'
});

async function paymentReverse(req, res) {
    const id = asText(req.params.id);
    if (!isId(id)) {
        return res.status(404).json({errors: [{message: 'Fee payment not found.'}]});
    }
    try {
        const payment = await models.JichitaiFeePayment.reverse(id, {
            byKind: 'staff',
            byId: req.user?.id || null
        });
        res.status(201).json({payment});
    } catch (error) {
        if (error?.statusCode === 404 || error?.errorType === 'NotFoundError') {
            return res.status(404).json({errors: [{message: 'Fee payment not found.'}]});
        }
        if (error?.statusCode === 409 || error?.errorType === 'ConflictError') {
            return res.status(409).json({errors: [{message: error.message}]});
        }
        sendError(res, error, 'Failed to reverse jichitai fee payment.');
    }
}

module.exports = {
    householdsList, householdAdd, householdEdit, householdDestroy,
    roundsList, roundAdd, roundEdit,
    paymentsList, paymentAdd, paymentEdit,
    paymentSubmit, paymentReturn, paymentConfirm, paymentReverse,
    memberHouseholdsList, memberHouseholdSet, memberHouseholdDelete,
    validateRoundInput, validatePaymentInput
};
