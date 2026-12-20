const errors = require('@tryghost/errors');
const logging = require('@tryghost/logging');
const ObjectId = require('bson-objectid').default;
const models = require('../../models');
const staffScope = require('./utils/staff-scope');
const albumJobs = require('./utils/photo-album-jobs');

// 思い出アルバムの印刷の依頼（郵送）の口。plan: front docs/planning/memory-album-plan.md §8・§11 の 2・9（PR 5）。
// - staff のセッション（context.user）だけ。
// - 頼む（add）: アルバムを作った人だけ（2026-12-13 ユーザーの決め）。PDF ができている（ready）アルバムだけ。
//   PDF の写真の元の Post が見られなくなっていたら頼めない（アルバムの /pdf の口と同じ確かめ。stale にする）。
//   依頼の行は、そのときの PDF の key（pdf_key）とアルバムの題名を写して持つ。
//   PDF は作り直すと worker が前の PDF を消すので、終わっていない依頼の PDF は残すよう
//   worker の口（social-ai-album-jobs.js の complete・claim）が keep_pdf_keys で知らせる（utils/photo-album-jobs.js）。
// - 読む: 管理者（Owner / Administrator）はすべて、ほかの人は自分が頼んだ依頼だけ（ほかの人のは 404）。
//   お届け先（名前・郵便番号・住所・電話）は個人の情報。見られるのは頼んだ人と管理者だけ（この口はほかの人に行を返さない）。
// - 状態を変える（edit）・PDF を開く前の確かめ（pdf）: 管理者だけ。
// - 値段・支払い・誰が印刷するかは未決（§11 の 2）。お金は取らない。受け付けて事務所から連絡する。
// - お届け先は、依頼が終わって（sent / cancelled）から 90 日で消す（§11 の 9）。決まった時刻に動く仕組みは
//   使わず、この口を呼んだとき（一覧・読む・頼む）に、期限の過ぎた行の欄を空にする。
// - 受け付けたら、管理者に「依頼が来ました」、頼んだ人に「受け付けました」のメールを送る（失敗しても依頼は受け付ける）。
//   メールに住所・電話は書かない（メールの中は 90 日で消せないため。住所は管理の画面で見る）。

const TABLE = 'social_album_print_orders';
const STATUSES = ['received', 'printing', 'sent', 'cancelled'];
const FINISHED = new Set(['sent', 'cancelled']);
const OPEN_STATUSES = ['received', 'printing'];
const MAX_COPIES = 20;
const ADDRESS_KEEP_DAYS = 90;
const LOCALES = new Set(['ja', 'en', 'zh']);
const ADDRESS_FIELDS = ['recipient_name', 'postal_code', 'address', 'phone'];

const message = {
    userRequired: 'No login user authentication.',
    notFound: 'Print order not found.',
    albumNotFound: 'Album not found.',
    ownerOnly: 'Only the person who made the album can ask for printing.',
    pdfNotReady: 'Make the PDF of the album first.',
    pdfStale: 'Some photos can no longer be used. Make the PDF again.',
    adminOnly: 'Only administrators can do this.',
    statusInvalid: `status must be one of ${STATUSES.join(', ')}.`,
    copiesInvalid: `copies must be an integer from 1 to ${MAX_COPIES}.`
};

const nowSql = albumJobs.nowSql;
const isId = albumJobs.isId;
const currentUserId = frame => frame.options?.context?.user || null;

const requireUser = (frame) => {
    const userId = currentUserId(frame);
    if (!userId) {
        throw new errors.NoPermissionError({message: message.userRequired});
    }
    return userId;
};

const getPayload = (frame) => {
    const wrapped = frame.data?.socialalbumprintorders?.[0];
    return wrapped && typeof wrapped === 'object' ? wrapped : (frame.data || {});
};

const daysAgoSql = days => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');

/** 終わってから 90 日を過ぎた依頼のお届け先を消す（§11 の 9）。消した数を返す。 */
const purgeOldAddresses = async (knex, now = nowSql()) => {
    const cleared = Object.fromEntries(ADDRESS_FIELDS.map(field => [field, null]));
    return knex(TABLE)
        .whereIn('status', [...FINISHED])
        .whereNotNull('finished_at')
        .where('finished_at', '<', daysAgoSql(ADDRESS_KEEP_DAYS))
        .whereNull('address_deleted_at')
        .update({...cleared, address_deleted_at: now, updated_at: now});
};

const formatOrder = row => ({
    id: row.id,
    album_id: row.album_id,
    album_title: row.album_title,
    requester_id: row.requester_id,
    recipient_name: row.recipient_name || null,
    postal_code: row.postal_code || null,
    address: row.address || null,
    phone: row.phone || null,
    copies: Number(row.copies) || 1,
    status: row.status,
    has_pdf: Boolean(row.pdf_key),
    finished_at: row.finished_at || null,
    address_deleted_at: row.address_deleted_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at
});

/** 管理者の一覧に、頼んだ人の名前を足す（人には名前を見せる）。 */
const withRequesterNames = async (knex, rows) => {
    const ids = [...new Set(rows.map(row => row.requester_id).filter(Boolean))];
    const users = ids.length ? await knex('users').whereIn('id', ids).select('id', 'name') : [];
    const names = new Map(users.map(user => [String(user.id), user.name]));
    return rows.map(row => ({...formatOrder(row), requester_name: names.get(String(row.requester_id)) || null}));
};

const findOrder = async (knex, id) => (isId(id) ? knex(TABLE).where({id}).first() : null);

/** 読める行（管理者か頼んだ人）。ほかの人には 404。 */
const loadReadable = async (frame) => {
    const userId = requireUser(frame);
    const knex = models.Base.knex;
    await purgeOldAddresses(knex);
    const row = await findOrder(knex, frame.options?.id || frame.data?.id);
    if (!row) {
        throw new errors.NotFoundError({message: message.notFound});
    }
    const admin = await staffScope.isOwnerOrAdmin(userId);
    if (!admin && String(row.requester_id) !== String(userId)) {
        throw new errors.NotFoundError({message: message.notFound});
    }
    return {row, admin, knex};
};

const requiredText = (value, max, field) => {
    const text = String(value ?? '').trim();
    if (!text) {
        throw new errors.ValidationError({message: `${field} is required.`});
    }
    if (text.length > max) {
        throw new errors.ValidationError({message: `${field} is too long.`});
    }
    return text;
};

const postalCodeOf = (value) => {
    const text = requiredText(value, 16, 'postal_code').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).replace(/[−ー－]/g, '-');
    if (!/^[0-9A-Za-z -]{3,16}$/.test(text)) {
        throw new errors.ValidationError({message: 'postal_code is not valid.'});
    }
    return text;
};

const phoneOf = (value) => {
    const text = requiredText(value, 32, 'phone').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).replace(/[−ー－]/g, '-');
    if (!/^\+?[0-9() -]{6,32}$/.test(text)) {
        throw new errors.ValidationError({message: 'phone is not valid.'});
    }
    return text;
};

const copiesOf = (value) => {
    const copies = value === undefined || value === null || value === '' ? 1 : Number(value);
    if (!Number.isInteger(copies) || copies < 1 || copies > MAX_COPIES) {
        throw new errors.ValidationError({message: message.copiesInvalid});
    }
    return copies;
};

/** アルバムの今の PDF が渡せるか（social-photo-albums.js の pdf と同じ確かめ）。渡せなければ stale にする。 */
const currentPdfKey = async (trx, album) => {
    if (album.status !== 'ready' || !album.pdf_key) {
        return {key: null, reason: album.status === 'stale' ? 'stale' : 'not_ready'};
    }
    const made = await trx(albumJobs.JOBS_TABLE).where({album_id: album.id, pdf_key: album.pdf_key}).first();
    // 写真の元（Post の id とプロジェクトのギャラリーの画像 gallery:<id>）
    const sourceIds = made ? albumJobs.parseSourceIds(made.post_ids) : albumJobs.photosOfContent(album.content).sourceIds;
    const viewable = await albumJobs.viewableSourceIds(trx, album, sourceIds);
    if (sourceIds.every(id => viewable.has(id))) {
        return {key: album.pdf_key, reason: null};
    }
    await trx(albumJobs.ALBUMS_TABLE).where({id: album.id, status: 'ready'}).update({status: 'stale', updated_at: nowSql()});
    return {key: null, reason: 'stale'};
};

const escapeHtml = value => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// 頼んだ人へのメール（画面の言葉）。値段・日数は未決なので書かない（§11 の 2）。
const REQUESTER_MAIL = {
    ja: {
        subject: title => `印刷の依頼を受け付けました（${title}）`,
        body: (title, copies) => `<p>アルバム「${escapeHtml(title)}」の印刷の依頼（${copies} 部）を受け付けました。</p><p>事務所で確認して、ご連絡します。お金はまだかかりません。</p>`
    },
    en: {
        subject: title => `We received your print request (${title})`,
        body: (title, copies) => `<p>We received your request to print the album “${escapeHtml(title)}” (${copies} ${copies === 1 ? 'copy' : 'copies'}).</p><p>The office will check it and contact you. There is no charge yet.</p>`
    },
    zh: {
        subject: title => `已收到印刷申请（${title}）`,
        body: (title, copies) => `<p>已收到相册“${escapeHtml(title)}”的印刷申请（${copies} 份）。</p><p>办公室确认后会与您联系。目前不收取费用。</p>`
    }
};

const activeAdminEmails = async (knex) => {
    const rows = await knex('users as u')
        .join('roles_users as ru', 'ru.user_id', 'u.id')
        .join('roles as r', 'r.id', 'ru.role_id')
        .whereIn('r.name', ['Owner', 'Administrator'])
        .whereNotIn('u.status', ['inactive', 'locked'])
        .whereNotNull('u.email')
        .distinct('u.email');
    return rows.map(row => row.email).filter(Boolean);
};

/** 依頼のメール（管理者と頼んだ人）。送れなくても依頼は受け付ける（例外を投げない）。 */
const sendOrderMails = async ({knex, order, requester, locale, mailer}) => {
    const result = {admins: false, requester: false};
    let sender = mailer;
    try {
        if (!sender) {
            const {GhostMailer} = require('../../services/mail');
            sender = new GhostMailer();
        }
    } catch (err) {
        logging.error(err);
        return result;
    }
    try {
        const admins = await activeAdminEmails(knex);
        if (admins.length) {
            await sender.send({
                to: admins.join(', '),
                subject: `【印刷の依頼】${order.album_title}`,
                html: `<p>思い出アルバムの印刷の依頼が来ました。</p>
<p><strong>アルバム:</strong> ${escapeHtml(order.album_title)}<br/>
<strong>頼んだ人:</strong> ${escapeHtml(requester?.name || '')}<br/>
<strong>部数:</strong> ${order.copies}</p>
<p>お届け先と PDF は、サイトの設定の「印刷の依頼」で見てください（住所・電話はメールに書きません）。</p>`
            });
            result.admins = true;
        }
    } catch (err) {
        logging.error(err);
    }
    try {
        if (requester?.email) {
            const text = REQUESTER_MAIL[LOCALES.has(locale) ? locale : 'ja'];
            await sender.send({
                to: requester.email,
                subject: text.subject(order.album_title),
                html: text.body(order.album_title, order.copies)
            });
            result.requester = true;
        }
    } catch (err) {
        logging.error(err);
    }
    return result;
};

const controller = {
    docName: 'socialalbumprintorders',

    browse: {
        headers: {cacheInvalidate: false},
        options: ['status', 'limit'],
        permissions: false,
        async query(frame) {
            const userId = requireUser(frame);
            const knex = models.Base.knex;
            await purgeOldAddresses(knex);
            const admin = await staffScope.isOwnerOrAdmin(userId);
            const query = knex(TABLE).orderBy('created_at', 'desc').orderBy('id', 'desc');
            if (!admin) {
                query.where({requester_id: userId});
            }
            const status = String(frame.options?.status || '').trim();
            if (status === 'open') {
                query.whereIn('status', OPEN_STATUSES);
            } else if (status) {
                if (!STATUSES.includes(status)) {
                    throw new errors.ValidationError({message: message.statusInvalid});
                }
                query.where({status});
            }
            const limit = Math.min(Math.max(Number(frame.options?.limit) || 200, 1), 500);
            const rows = await query.limit(limit);
            const data = await withRequesterNames(knex, rows);
            return {data, meta: {count: data.length, can_manage: admin}};
        }
    },

    read: {
        headers: {cacheInvalidate: false},
        options: ['id'],
        permissions: false,
        async query(frame) {
            const {row, knex} = await loadReadable(frame);
            return (await withRequesterNames(knex, [row]))[0];
        }
    },

    add: {
        headers: {cacheInvalidate: false},
        options: [],
        permissions: false,
        async query(frame) {
            const userId = requireUser(frame);
            const knex = models.Base.knex;
            await purgeOldAddresses(knex);
            const payload = getPayload(frame);
            const fields = {
                recipient_name: requiredText(payload.recipient_name, 191, 'recipient_name'),
                postal_code: postalCodeOf(payload.postal_code),
                address: requiredText(payload.address, 500, 'address'),
                phone: phoneOf(payload.phone),
                copies: copiesOf(payload.copies)
            };
            const lang = String(payload.locale || '').trim().toLowerCase().split(/[-_]/)[0];
            const locale = LOCALES.has(lang) ? lang : null;
            const albumId = String(payload.album_id || '');
            const id = ObjectId().toHexString();
            const now = nowSql();

            // アルバムの行を押さえて読む（PDF のジョブの complete と順番にする。complete の後に worker へ渡す
            // keep_pdf_keys に、この依頼の pdf_key が必ず入るように）
            let refusal = null;
            await knex.transaction(async (trx) => {
                const album = isId(albumId)
                    ? await trx(albumJobs.ALBUMS_TABLE).where({id: albumId}).forUpdate().first()
                    : null;
                if (!album || String(album.owner_id) !== String(userId)) {
                    // 作った人でなければ、あることも知らせない
                    refusal = new errors.NotFoundError({message: message.albumNotFound});
                    return;
                }
                const pdf = await currentPdfKey(trx, album);
                if (!pdf.key) {
                    // stale にした更新は残す（transaction は commit する）
                    refusal = new errors.ValidationError({
                        message: pdf.reason === 'stale' ? message.pdfStale : message.pdfNotReady,
                        context: pdf.reason
                    });
                    return;
                }
                await trx(TABLE).insert({
                    id,
                    album_id: album.id,
                    album_title: String(album.title || '').slice(0, 191),
                    requester_id: userId,
                    pdf_key: pdf.key,
                    ...fields,
                    status: 'received',
                    locale,
                    created_at: now,
                    updated_at: now
                });
            });
            if (refusal) {
                throw refusal;
            }
            const row = await knex(TABLE).where({id}).first();
            const requester = await knex('users').where({id: userId}).first('id', 'name', 'email');
            const mails = await sendOrderMails({knex, order: formatOrder(row), requester, locale, mailer: controller._mailer});
            return {...formatOrder(row), requester_name: requester?.name || null, mail_sent: mails};
        }
    },

    edit: {
        headers: {cacheInvalidate: false},
        options: ['id'],
        permissions: false,
        async query(frame) {
            const userId = requireUser(frame);
            if (!(await staffScope.isOwnerOrAdmin(userId))) {
                // 頼んだ人も状態は変えられない。依頼があることは知っているので 403
                const own = await findOrder(models.Base.knex, frame.options?.id);
                if (own && String(own.requester_id) === String(userId)) {
                    throw new errors.NoPermissionError({message: message.adminOnly});
                }
                throw new errors.NotFoundError({message: message.notFound});
            }
            const {row, knex} = await loadReadable(frame);
            const payload = getPayload(frame);
            const status = String(payload.status || '');
            if (!STATUSES.includes(status)) {
                throw new errors.ValidationError({message: message.statusInvalid});
            }
            const now = nowSql();
            const changes = {status, updated_at: now};
            if (FINISHED.has(status) && !FINISHED.has(row.status)) {
                changes.finished_at = now;
            } else if (!FINISHED.has(status)) {
                // 戻したら 90 日の数えは止める
                changes.finished_at = null;
            }
            await knex(TABLE).where({id: row.id}).update(changes);
            return (await withRequesterNames(knex, [await knex(TABLE).where({id: row.id}).first()]))[0];
        }
    },

    pdf: {
        headers: {cacheInvalidate: false},
        options: ['id'],
        permissions: false,
        async query(frame) {
            const userId = requireUser(frame);
            if (!(await staffScope.isOwnerOrAdmin(userId))) {
                throw new errors.NotFoundError({message: message.notFound});
            }
            const {row} = await loadReadable(frame);
            return {
                order_id: row.id,
                album_id: row.album_id,
                title: row.album_title,
                pdf_key: row.pdf_key || null
            };
        }
    }
};

// 試験でメールを差し替える（本番は GhostMailer）。api の pipeline が口と見なさないよう、数えない欄にする
Object.defineProperty(controller, '_mailer', {value: null, writable: true, enumerable: false});
Object.defineProperty(controller, '_purgeOldAddresses', {value: purgeOldAddresses, enumerable: false});

module.exports = controller;
