const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');

const endpointPath = require.resolve('../../../../core/server/api/endpoints/social-album-print-orders');
const staffScopePath = require.resolve('../../../../core/server/api/endpoints/utils/staff-scope');

// 思い出アルバムの印刷の依頼（memory-album-plan §8・§11 の 2・9。PR 5）。
const OWNER = 'aaaaaaaaaaaaaaaaaaaaaaa1'; // アルバムを作った人（Author・家族）
const FAM_MEMBER = 'aaaaaaaaaaaaaaaaaaaaaaa2'; // 同じ家族の人（Contributor）
const ADMIN = 'aaaaaaaaaaaaaaaaaaaaaaa4'; // Administrator
const SUPER = 'aaaaaaaaaaaaaaaaaaaaaaa5'; // Super Editor（管理者ではない）
const ROLES = {[OWNER]: 'Author', [FAM_MEMBER]: 'Contributor', [ADMIN]: 'Administrator', [SUPER]: 'Super Editor'};

const FAMILY = 'bbbbbbbbbbbbbbbbbbbbbbb1';
const ALBUM = 'cccccccccccccccccccccc01';
const DRAFT_ALBUM = 'cccccccccccccccccccccc02';
const STALE_ALBUM = 'cccccccccccccccccccccc03';
const JOB = 'eeeeeeeeeeeeeeeeeeeeee01';
const POST_A = 'dddddddddddddddddddddd01';
const POST_HIDDEN = 'dddddddddddddddddddddd02';
const PDF = `albums/${ALBUM}/${JOB}.pdf`;

const staff = (user, data = {}, options = {}) => ({data, options: {...options, context: {user}}});
const body = order => ({socialalbumprintorders: [order]});
const rejects = (promise, errorType) => assert.rejects(promise, error => error.errorType === errorType || assert.fail(`${error.errorType}: ${error.message}`));

const form = (extra = {}) => ({album_id: ALBUM, recipient_name: '山田花子', postal_code: '１２３－４５６７', address: '東京都千代田区1-2-3', phone: '03-1234-5678', copies: 2, locale: 'ja', ...extra});

describe('Social album print orders endpoint', function () {
    let database;
    let api;
    let sent;

    const fakeUser = id => (ROLES[id] ? {related: () => ({models: [{get: () => ROLES[id]}]})} : null);

    const load = (models) => {
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && (parent.filename === endpointPath || parent.filename === staffScopePath)
                && (request === '../../models' || request === '../../../models')) {
                return models;
            }
            return originalLoad.call(this, request, parent, isMain);
        });
        try {
            delete require.cache[endpointPath];
            delete require.cache[staffScopePath];
            return require(endpointPath);
        } finally {
            stub.restore();
            delete require.cache[endpointPath];
            delete require.cache[staffScopePath];
        }
    };

    before(async function () {
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const table of ['users', 'roles', 'roles_users', 'posts', 'social_photo_albums', 'social_ai_album_jobs', 'social_album_print_orders']) {
            const columns = Object.fromEntries(Object.entries(schema[table])
                .map(([key, value]) => [key, value && value.references ? {...value, references: undefined, cascadeDelete: undefined} : value]));
            await commands.createTable(table, database, columns);
        }
        api = load({Base: {knex: database}, User: {findOne: async ({id}) => fakeUser(id)}});
    });

    after(async function () {
        await database.destroy();
    });

    beforeEach(async function () {
        for (const table of ['social_album_print_orders', 'social_ai_album_jobs', 'social_photo_albums', 'posts', 'roles_users', 'roles', 'users']) {
            await database(table).del();
        }
        sent = [];
        api._mailer = {send: async (mail) => {
            sent.push(mail);
        }};
        const now = '2026-12-13 00:00:00';
        const user = (id, n, email) => ({id, name: `人${n}`, slug: `u${n}`, password: 'x', email, status: 'active', created_at: now, created_by: id});
        await database('users').insert([user(OWNER, 1, 'owner@example.com'), user(FAM_MEMBER, 2, 'member@example.com'), user(ADMIN, 4, 'admin@example.com'), user(SUPER, 5, 'super@example.com')]);
        await database('roles').insert([
            {id: 'rrrrrrrrrrrrrrrrrrrrrrr1', name: 'Administrator', created_at: now, created_by: ADMIN},
            {id: 'rrrrrrrrrrrrrrrrrrrrrrr2', name: 'Super Editor', created_at: now, created_by: ADMIN}
        ]);
        await database('roles_users').insert([
            {id: 'sssssssssssssssssssssss1', role_id: 'rrrrrrrrrrrrrrrrrrrrrrr1', user_id: ADMIN},
            {id: 'sssssssssssssssssssssss2', role_id: 'rrrrrrrrrrrrrrrrrrrrrrr2', user_id: SUPER}
        ]);
        const album = (id, extra = {}) => ({id, owner_id: OWNER, group_id: FAMILY, title: `夏の旅行 ${id.slice(-2)}`, kind: 'book', template: 'classic', paper: 'a4-portrait', content: '{"pages":[]}', status: 'ready', pdf_key: `albums/${id}/${JOB}.pdf`, event_published: false, created_at: now, updated_at: now, ...extra});
        await database('social_photo_albums').insert([album(ALBUM), album(DRAFT_ALBUM, {status: 'draft', pdf_key: null}), album(STALE_ALBUM)]);
        const job = (id, albumId, postIds) => ({id, album_id: albumId, user_id: OWNER, action: 'render', status: 'completed', post_ids: JSON.stringify(postIds), progress: 100, attempts: 1, pdf_key: `albums/${albumId}/${JOB}.pdf`, created_at: now, updated_at: now});
        await database('social_ai_album_jobs').insert([job(JOB, ALBUM, [POST_A]), job('eeeeeeeeeeeeeeeeeeeeee03', STALE_ALBUM, [POST_A, POST_HIDDEN])]);
        const post = (id, status) => ({id, uuid: `00000000-0000-4000-8000-0000000000${id.slice(-2)}`, title: id, slug: id, status, visibility: 'members', type: 'post', group_id: FAMILY, created_at: now, created_by: OWNER, email_recipient_filter: 'all', show_title_and_feature_image: true});
        await database('posts').insert([post(POST_A, 'published'), post(POST_HIDDEN, 'draft')]);
    });

    const place = (user = OWNER, extra = {}) => api.add.query(staff(user, body(form(extra))));

    it('作った人が頼むと、PDF の key と題名を写して received で受け付け、メールを送る', async function () {
        const order = await place();
        assert.equal(order.status, 'received');
        assert.equal(order.copies, 2);
        assert.equal(order.album_title, '夏の旅行 01');
        assert.equal(order.postal_code, '123-4567');
        assert.equal(order.has_pdf, true);
        assert.equal(order.pdf_key, undefined, 'PDF の key は画面に返さない');
        const row = await database('social_album_print_orders').where({id: order.id}).first();
        assert.equal(row.pdf_key, PDF);
        assert.equal(row.requester_id, OWNER);
        assert.deepEqual(order.mail_sent, {admins: true, requester: true});
        const toAdmin = sent.find(mail => mail.to.includes('admin@example.com'));
        assert.ok(toAdmin);
        assert.ok(!toAdmin.to.includes('super@example.com'), 'Super Editor は管理者ではない');
        assert.ok(!toAdmin.html.includes('東京都'), 'メールに住所を書かない');
        const toOwner = sent.find(mail => mail.to === 'owner@example.com');
        assert.match(toOwner.html, /事務所で確認して、ご連絡します/);
    });

    it('メールが送れなくても依頼は受け付ける', async function () {
        api._mailer = {send: async () => {
            throw new Error('smtp down');
        }};
        const order = await place();
        assert.deepEqual(order.mail_sent, {admins: false, requester: false});
        assert.equal((await database('social_album_print_orders').count('id as n').first()).n, 1);
    });

    it('作った人でなければ頼めない（家族の人・管理者も 404）', async function () {
        await rejects(place(FAM_MEMBER), 'NotFoundError');
        await rejects(place(ADMIN), 'NotFoundError');
        await rejects(place(OWNER, {album_id: 'ffffffffffffffffffffffff'}), 'NotFoundError');
        await rejects(api.add.query({data: body(form()), options: {context: {}}}), 'NoPermissionError');
    });

    it('PDF ができていない・写真が見られなくなった PDF は頼めない（stale にする）', async function () {
        await rejects(place(OWNER, {album_id: DRAFT_ALBUM}), 'ValidationError');
        await rejects(place(OWNER, {album_id: STALE_ALBUM}), 'ValidationError');
        assert.equal((await database('social_photo_albums').where({id: STALE_ALBUM}).first()).status, 'stale');
        assert.equal((await database('social_album_print_orders').count('id as n').first()).n, 0);
    });

    it('お届け先と部数を確かめる', async function () {
        await rejects(place(OWNER, {recipient_name: ' '}), 'ValidationError');
        await rejects(place(OWNER, {address: ''}), 'ValidationError');
        await rejects(place(OWNER, {postal_code: 'abc!'}), 'ValidationError');
        await rejects(place(OWNER, {phone: 'call me'}), 'ValidationError');
        await rejects(place(OWNER, {copies: 0}), 'ValidationError');
        await rejects(place(OWNER, {copies: 21}), 'ValidationError');
        await rejects(place(OWNER, {copies: 1.5}), 'ValidationError');
        const order = await place(OWNER, {copies: undefined});
        assert.equal(order.copies, 1);
    });

    it('一覧: 管理者はすべて（頼んだ人の名前つき）、頼んだ人は自分の依頼だけ、ほかの人は 0 件', async function () {
        await place();
        const admin = await api.browse.query(staff(ADMIN));
        assert.equal(admin.data.length, 1);
        assert.equal(admin.data[0].requester_name, '人1');
        assert.equal(admin.data[0].address, '東京都千代田区1-2-3');
        assert.equal(admin.meta.can_manage, true);

        const own = await api.browse.query(staff(OWNER));
        assert.equal(own.data.length, 1);
        assert.equal(own.meta.can_manage, false);

        for (const user of [FAM_MEMBER, SUPER]) {
            const other = await api.browse.query(staff(user));
            assert.equal(other.data.length, 0, `${ROLES[user]} は住所を見られない`);
        }
        await rejects(api.browse.query(staff(ADMIN, {}, {status: 'bogus'})), 'ValidationError');
        assert.equal((await api.browse.query(staff(ADMIN, {}, {status: 'open'}))).data.length, 1);
        assert.equal((await api.browse.query(staff(ADMIN, {}, {status: 'sent'}))).data.length, 0);
    });

    it('読む: 管理者と頼んだ人だけ（ほかの人は 404）', async function () {
        const order = await place();
        assert.equal((await api.read.query(staff(ADMIN, {}, {id: order.id}))).address, '東京都千代田区1-2-3');
        assert.equal((await api.read.query(staff(OWNER, {}, {id: order.id}))).phone, '03-1234-5678');
        await rejects(api.read.query(staff(FAM_MEMBER, {}, {id: order.id})), 'NotFoundError');
        await rejects(api.read.query(staff(SUPER, {}, {id: order.id})), 'NotFoundError');
    });

    it('状態を変えるのは管理者だけ。終わったら finished_at、戻すと消す', async function () {
        const order = await place();
        const edit = (user, status) => api.edit.query(staff(user, body({status}), {id: order.id}));
        await rejects(edit(OWNER, 'cancelled'), 'NoPermissionError');
        await rejects(edit(FAM_MEMBER, 'cancelled'), 'NotFoundError');
        await rejects(edit(SUPER, 'printing'), 'NotFoundError');
        await rejects(edit(ADMIN, 'paid'), 'ValidationError');

        assert.equal((await edit(ADMIN, 'printing')).status, 'printing');
        const sentOrder = await edit(ADMIN, 'sent');
        assert.equal(sentOrder.status, 'sent');
        assert.ok(sentOrder.finished_at);
        const back = await edit(ADMIN, 'printing');
        assert.equal(back.finished_at, null);
    });

    it('PDF の確かめは管理者だけ（依頼のときの key を返す）', async function () {
        const order = await place();
        const pdf = await api.pdf.query(staff(ADMIN, {}, {id: order.id}));
        assert.deepEqual(pdf, {order_id: order.id, album_id: ALBUM, title: '夏の旅行 01', pdf_key: PDF});
        await rejects(api.pdf.query(staff(OWNER, {}, {id: order.id})), 'NotFoundError');
        await rejects(api.pdf.query(staff(SUPER, {}, {id: order.id})), 'NotFoundError');
    });

    it('終わってから 90 日を過ぎた依頼のお届け先を消す（呼んだときに）', async function () {
        const old = await place();
        const recent = await place();
        const open = await place();
        const daysAgo = days => new Date(Date.now() - days * 86400000).toISOString().slice(0, 19).replace('T', ' ');
        await database('social_album_print_orders').where({id: old.id}).update({status: 'sent', finished_at: daysAgo(91)});
        await database('social_album_print_orders').where({id: recent.id}).update({status: 'cancelled', finished_at: daysAgo(30)});
        await database('social_album_print_orders').where({id: open.id}).update({status: 'printing', created_at: daysAgo(200)});

        const list = (await api.browse.query(staff(ADMIN))).data;
        const byId = new Map(list.map(order => [order.id, order]));
        const purged = byId.get(old.id);
        assert.equal(purged.address, null);
        assert.equal(purged.recipient_name, null);
        assert.equal(purged.phone, null);
        assert.equal(purged.postal_code, null);
        assert.ok(purged.address_deleted_at);
        assert.equal(purged.album_title, '夏の旅行 01', '依頼の記録は残す');
        assert.equal(byId.get(recent.id).address, '東京都千代田区1-2-3');
        assert.equal(byId.get(open.id).address, '東京都千代田区1-2-3');
    });

    it('api の口として数えるのは 5 つだけ（試験用の欄は数えない）', function () {
        assert.deepEqual(Object.keys(api).filter(key => key !== 'docName').sort(), ['add', 'browse', 'edit', 'pdf', 'read']);
    });
});
