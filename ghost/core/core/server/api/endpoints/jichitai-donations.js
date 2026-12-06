// 自治会の花代（寄付）の口（計画 15.3）。
//
// - 机（staff＋requireDeskRole）: 一覧・追加・変更・削除。寄付者名・メモ・公開の印も扱う
// - 公開（members app・未ログイン可）: `GET /members/api/jichitai/donations` は
//   **is_public が真の行だけ**、金額・種類・行事・品物・**寄付者の名前**（2026-12-06 の決定。
//   名前を出すかは行ごとの公開の印で自治会が決める。班・メモ・日付は返さない）
// - 金額は「現金」の円。品物は kind: 'item' と item の名前（金額は 0 でよい）
// - 班（band_name）は自由入力（「1班」など。空は NULL）。**公開の口は返さない**
//   写真（photo_asset_id）は**自分が上げた画像の asset だけ**。送ったときだけ変える。
//   名前も公開するか（publish_donor_name）は公開の行だけ true（is_public を false に戻すと名前の印も false。
//   もう一度公開するときは、画面が名前の印も送り直す）
//   中身の SHA-256（photo_sha256・64 桁）も持てる。照合は**画面（Host）**が一覧のハッシュと比べる
//   （スタッフが送る値。改ざんしても二重登録の知らせがずれるだけで、写真の権限は asset の所有で見る）。
//   写真を変える・外すときはハッシュも消す（古いハッシュで別の写真を同じと誤認しない）
//   変更（PUT）の約束: band_name を**送らなければ登録済みの班はそのまま**、
//   null か空文字を送れば消す（古い画面・部分更新で班が消えないように）
const logging = require('@tryghost/logging');
const models = require('../../models');

const KINDS = ['cash', 'item'];
const MAX_AMOUNT = 1000000000;

const asText = value => (typeof value === 'string' ? value.trim() : '');

/**
 * 班の表記をそろえる（「１班」→「1班」・「1  班」→「1 班」）。
 * 全角の英数字だけ半角にし、空白の続きを 1 つにする。空なら null。
 */
const normalizeBand = value => asText(value)
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\s+/g, ' ')
    .trim() || null;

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

const PHOTO_ID_RE = /^[0-9a-f]{24}$/i;
const PHOTO_SHA_RE = /^[0-9a-f]{64}$/i;

/**
 * 写真（photo_asset_id）を確かめる。本文に無ければ触らない（present: false）。
 * 空（null・''）は「写真を外す」。あるときは、**自分が上げた画像**の asset だけ許す
 * （他の人・グループの asset を指させない。tenant のテンプレートと同じ考え）。
 * **すでに保存されている id と同じなら、上げた人でなくても通す**
 * （机は複数の人で使う。行を丸ごと送り返す画面で、班や金額を直すだけの人が 400 にならないように）。
 * project までは確かめない（自分の画像なら、どの project のものでもよい。写真の置き場所は Host が決める）。
 */
async function resolvePhotoAsset(body, userId, {current = null} = {}) {
    if (!body || !Object.prototype.hasOwnProperty.call(body, 'photo_asset_id')) {
        return {present: false};
    }
    const raw = body.photo_asset_id;
    if (raw === null || raw === '') {
        return {present: true, value: null};
    }
    const id = asText(raw);
    if (!PHOTO_ID_RE.test(id)) {
        return {present: true, error: '写真の id の形が違います。'};
    }
    if (!userId) {
        return {present: true, error: 'ログインし直してください。'};
    }
    if (current && id === String(current)) {
        return {present: true, value: id};
    }
    const asset = await models.Base.knex('social_media_assets')
        .where({id})
        .first('user_id', 'asset_type');
    if (!asset) {
        return {present: true, error: '写真が見つかりません。'};
    }
    if (String(asset.asset_type || '') !== 'image') {
        return {present: true, error: '写真（画像）ではありません。'};
    }
    if (String(asset.user_id || '') !== String(userId || '')) {
        return {present: true, error: '自分が上げた写真だけを使えます。'};
    }
    return {present: true, value: id};
}

/**
 * 写真の中身の SHA-256（同じ写真を二重に登録しないための照合）。
 * 本文に無ければ触らない。空は外す。形（64 桁の 16 進）だけ確かめる（所有の話は無い）。
 */
function resolvePhotoHash(body) {
    if (!body || !Object.prototype.hasOwnProperty.call(body, 'photo_sha256')) {
        return {present: false};
    }
    const raw = body.photo_sha256;
    if (raw === null || raw === '') {
        return {present: true, value: null};
    }
    const hash = asText(raw).toLowerCase();
    if (!PHOTO_SHA_RE.test(hash)) {
        return {present: true, error: '写真のハッシュの形が違います。'};
    }
    return {present: true, value: hash};
}

function sendError(res, error, message) {
    const status = error?.statusCode || 500;
    if (status >= 500) {
        logging.error(error);
        return res.status(500).json({errors: [{message}]});
    }
    res.status(status).json({errors: [{message: error?.message || message}]});
}

function validateDonation(body) {
    const details = {};
    const event = asText(body?.event);
    const donorName = asText(body?.donor_name);
    const kind = asText(body?.kind) || 'cash';
    const item = asText(body?.item);
    const note = asText(body?.note);
    const bandName = normalizeBand(body?.band_name) || '';
    const publishDonorName = body?.publish_donor_name === true;
    if (event.length > 191) {
        details.event = '行事は 191 文字までです。';
    }
    if (bandName.length > 191) {
        details.band_name = '班は 191 文字までです。';
    }
    if (!donorName) {
        details.donor_name = '寄付者の名前を入れてください。';
    } else if (donorName.length > 191) {
        details.donor_name = '名前は 191 文字までです。';
    }
    if (!KINDS.includes(kind)) {
        details.kind = '現金か品物を選んでください。';
    }
    const amount = Number.isInteger(body?.amount) && body.amount >= 0 && body.amount <= MAX_AMOUNT ? body.amount : null;
    if (kind === 'cash' && (amount === null || amount === 0)) {
        details.amount = '金額は 1 以上の整数（円）です。';
    }
    if (kind === 'item' && !item) {
        details.item = '品物の名前を入れてください。';
    }
    if (item.length > 191) {
        details.item = '品物は 191 文字までです。';
    }
    if (note.length > 1000) {
        details.note = 'メモは 1000 文字までです。';
    }
    if (body?.is_public !== undefined && typeof body.is_public !== 'boolean') {
        details.is_public = '公開は true / false で送ってください。';
    }
    if (body?.publish_donor_name !== undefined && typeof body.publish_donor_name !== 'boolean') {
        details.publish_donor_name = '名前の公開は true / false で送ってください。';
    }
    let receivedOn = null;
    if (body?.received_on !== undefined && body?.received_on !== null && asText(body.received_on) !== '') {
        receivedOn = dateOnly(body.received_on);
        if (!receivedOn) {
            details.received_on = '日付は 2026-11-28 の形で入れてください。';
        }
    }
    return {
        ok: Object.keys(details).length === 0,
        details,
        value: {
            event,
            donor_name: donorName,
            amount: kind === 'item' ? 0 : amount ?? 0,
            kind,
            item: item || null,
            note,
            band_name: bandName || null,
            is_public: body?.is_public === true,
            // 名前も公開するかは公開の行だけ意味がある（公開していない行は読者面に出ない）
            publish_donor_name: body?.is_public === true && publishDonorName,
            received_on: receivedOn
        }
    };
}

async function list(req, res) {
    try {
        res.json({donations: await models.JichitaiDonation.list()});
    } catch (error) {
        sendError(res, error, 'Failed to read jichitai donations.');
    }
}

async function add(req, res) {
    const input = validateDonation(req.body);
    if (!input.ok) {
        return res.status(400).json({errors: [{message: '入力を確かめてください。', details: input.details}]});
    }
    try {
        const userId = req.user?.id;
        // 形の確認は DB を引く前に済ませる（形が違うだけの 400 で問い合わせない）
        const hash = resolvePhotoHash(req.body);
        if (hash.error) {
            return res.status(400).json({errors: [{message: '入力を確かめてください。', details: {photo_sha256: hash.error}}]});
        }
        const photo = await resolvePhotoAsset(req.body, userId);
        if (photo.error) {
            return res.status(400).json({errors: [{message: '入力を確かめてください。', details: {photo_asset_id: photo.error}}]});
        }
        // ハッシュは写真と一緒にだけ持てる（写真の無い行にハッシュだけ残さない）
        if (hash.present && hash.value && !photo.value) {
            return res.status(400).json({errors: [{message: '入力を確かめてください。', details: {photo_sha256: '写真（photo_asset_id）と一緒に送ってください。'}}]});
        }
        const value = {...input.value};
        if (photo.present) {
            value.photo_asset_id = photo.value;
        }
        if (hash.present) {
            value.photo_sha256 = hash.value;
        }
        const now = new Date();
        const donation = await models.JichitaiDonation.add({...value, created_at: now, updated_at: now}, {context: {user: userId}});
        res.status(201).json({donation: donation.toJSON ? donation.toJSON() : donation});
    } catch (error) {
        sendError(res, error, 'Failed to add jichitai donation.');
    }
}

async function edit(req, res) {
    const id = asText(req.params.id);
    if (!/^[0-9a-f]{24}$/i.test(id)) {
        return res.status(404).json({errors: [{message: 'Donation not found.'}]});
    }
    const input = validateDonation(req.body);
    if (!input.ok) {
        return res.status(400).json({errors: [{message: '入力を確かめてください。', details: input.details}]});
    }
    try {
        const userId = req.user?.id;
        const hash = resolvePhotoHash(req.body);
        if (hash.error) {
            return res.status(400).json({errors: [{message: '入力を確かめてください。', details: {photo_sha256: hash.error}}]});
        }
        const hasPhotoKey = Boolean(req.body && Object.prototype.hasOwnProperty.call(req.body, 'photo_asset_id'));
        const hasHashKey = Boolean(req.body && Object.prototype.hasOwnProperty.call(req.body, 'photo_sha256'));
        // 送り返された写真が、いま保存されているものと同じなら所有者の確認を飛ばす（別の人が直せる）。
        // ハッシュだけ送る変更でも「いま写真があるか」が要るので、どちらかのキーがあれば読む
        let storedPhoto = null;
        if (hasPhotoKey || hasHashKey) {
            const current = await models.JichitaiDonation.findOne({id}, {require: false});
            const storedValue = current && typeof current.get === 'function'
                ? current.get('photo_asset_id')
                : current?.photo_asset_id;
            storedPhoto = storedValue ? String(storedValue) : null;
        }
        const photo = await resolvePhotoAsset(req.body, userId, {current: storedPhoto});
        if (photo.error) {
            return res.status(400).json({errors: [{message: '入力を確かめてください。', details: {photo_asset_id: photo.error}}]});
        }
        const value = {...input.value, updated_at: new Date()};
        // 班を送らない変更では、登録済みの班を消さない（古い画面・部分更新のため）
        if (!req.body || !Object.prototype.hasOwnProperty.call(req.body, 'band_name')) {
            delete value.band_name;
        }
        // 写真も、送ったときだけ変える（送らなければそのまま）
        if (photo.present) {
            value.photo_asset_id = photo.value;
        }
        if (photo.present && photo.value === null && hash.present && hash.value) {
            return res.status(400).json({errors: [{message: '入力を確かめてください。', details: {photo_sha256: '写真を外すときはハッシュも外してください。'}}]});
        }
        // 写真の無い行に、ハッシュだけ付けない（add と同じ決まり）
        if (hash.present && hash.value && !storedPhoto && !photo.value) {
            return res.status(400).json({errors: [{message: '入力を確かめてください。', details: {photo_sha256: '写真（photo_asset_id）と一緒に送ってください。'}}]});
        }
        if (hash.present) {
            value.photo_sha256 = hash.value;
        } else if (hasPhotoKey && String(photo.value ?? '') !== String(storedPhoto ?? '')) {
            // **写真が変わった（外した）ときだけ**古いハッシュを消す。
            // 同じ id を送り返す画面（班や金額だけ直す）ではハッシュを残す
            value.photo_sha256 = null;
        }
        const donation = await models.JichitaiDonation.edit(value, {id});
        res.json({donation: donation.toJSON ? donation.toJSON() : donation});
    } catch (error) {
        if (error?.statusCode === 404 || error?.errorType === 'NotFoundError') {
            return res.status(404).json({errors: [{message: 'Donation not found.'}]});
        }
        sendError(res, error, 'Failed to edit jichitai donation.');
    }
}

async function destroy(req, res) {
    const id = asText(req.params.id);
    if (!/^[0-9a-f]{24}$/i.test(id)) {
        return res.status(404).json({errors: [{message: 'Donation not found.'}]});
    }
    try {
        const existing = await models.JichitaiDonation.findOne({id}, {require: false});
        if (!existing) {
            return res.status(404).json({errors: [{message: 'Donation not found.'}]});
        }
        await models.JichitaiDonation.destroy({id});
        res.status(204).send();
    } catch (error) {
        sendError(res, error, 'Failed to delete jichitai donation.');
    }
}

async function publicList(req, res) {
    try {
        res.json({donations: await models.JichitaiDonation.listPublic()});
    } catch (error) {
        logging.error(error);
        res.status(500).json({errors: [{message: 'Failed to read jichitai donations.'}]});
    }
}

module.exports = {list, add, edit, destroy, publicList, validateDonation};
