const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');
const realModels = require('../../../../core/server/models');
const ghostBookshelf = require('../../../../core/server/models/base');

const endpointPath = require.resolve('../../../../core/server/api/endpoints/social-receipts');

const USER = 'aaaaaaaaaaaaaaaaaaaaaaa1';
const OTHER = 'aaaaaaaaaaaaaaaaaaaaaaa2';
const NO_EDIT = 'aaaaaaaaaaaaaaaaaaaaaaa3';
const OWN_ASSET = 'ddddddddddddddddddddddd1';
const OTHER_ASSET = 'ddddddddddddddddddddddd2';
const GROUP_ASSET = 'ddddddddddddddddddddddd3';
const GROUP_PROJECT_ASSET = 'ddddddddddddddddddddddd4';
const GROUP_PROJECT_ASSET_NO_GROUP = 'ddddddddddddddddddddddd5';
const GROUP = 'bbbbbbbbbbbbbbbbbbbbbbb1';
const RECEIPTS_PROJECT = 'ccccccccccccccccccccccc1';
const GROUP_PROJECT = 'ccccccccccccccccccccccc2';

// api-framework の frame を最小限で作る。PUT/POST は本文があるので、URL の :id は
// options に入る（frame.data は本文だけ）。この形で edit/confirm を呼ぶのが回帰の核。
const staff = (user, data = {}, options = {}) => ({data, options: {...options, context: {user}}});

const rejects = (promise, expected) => assert.rejects(promise, error => (typeof expected === 'function'
    ? expected(error)
    : Object.entries(expected).every(([key, value]) => error[key] === value)) || assert.fail(`${error.errorType}/${error.code}: ${error.message}`));

describe('Social receipts endpoint', function () {
    let database;
    let models;
    let api;
    let receiptId;

    const load = () => {
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && parent.filename === endpointPath) {
                if (request === '../../models') {
                    return models;
                }
                if (request === './utils/staff-scope') {
                    return {isEditorOrAbove: async id => id !== NO_EDIT};
                }
            }
            return originalLoad.call(this, request, parent, isMain);
        });
        try {
            delete require.cache[endpointPath];
            return require(endpointPath);
        } finally {
            stub.restore();
            delete require.cache[endpointPath];
        }
    };

    before(async function () {
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const table of ['users', 'social_media_assets', 'social_ai_projects', 'social_receipts']) {
            await commands.createTable(table, database, schema[table]);
        }
        // 行は本物のモデル（Ghost の base が id・日時を作る）で足す。knex は試験の sqlite にする
        realModels.init();
        sinon.stub(ghostBookshelf, 'knex').value(database);
        models = {Base: {knex: database}, SocialReceipt: realModels.SocialReceipt};
        api = load();
    });

    beforeEach(async function () {
        for (const table of ['social_receipts', 'social_ai_projects', 'social_media_assets']) {
            await database(table).del();
        }
        const asset = (id, userId, extra = {}) => ({
            id,
            user_id: userId,
            group_id: null,
            owner_scope: 'user',
            storage_key: `gallery/${id}.jpg`,
            storage_url: `https://cdn.example.test/${id}.jpg`,
            original_filename: `${id}.jpg`,
            asset_type: 'image',
            created_at: '2026-01-01 00:00:00',
            ...extra
        });
        await database('social_media_assets').insert([
            asset(OWN_ASSET, USER),
            asset(OTHER_ASSET, OTHER),
            asset(GROUP_ASSET, USER, {group_id: GROUP, owner_scope: 'group'}),
            asset(GROUP_PROJECT_ASSET, USER, {project_id: GROUP_PROJECT}),
            asset(GROUP_PROJECT_ASSET_NO_GROUP, USER, {project_id: RECEIPTS_PROJECT})
        ]);
        await database('social_ai_projects').insert([
            {id: RECEIPTS_PROJECT, name: '領収書', group_id: null, created_by: USER, updated_by: USER, created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00'},
            {id: GROUP_PROJECT, name: '家族のプロジェクト', group_id: GROUP, created_by: USER, updated_by: USER, created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00'}
        ]);
        const added = await api.add.query(staff(USER, {socialreceipts: [{asset_id: OWN_ASSET}]}));
        receiptId = added.id;
        assert.ok(receiptId);
        assert.equal(added.asset_url, `https://cdn.example.test/${OWN_ASSET}.jpg`);
        assert.equal(added.asset_filename, `${OWN_ASSET}.jpg`);
    });

    after(async function () {
        sinon.restore();
        await database.destroy();
    });

    it('add: 同じ asset_id の 2 回目は created=false で同じ行', async function () {
        const again = await api.add.query(staff(USER, {socialreceipts: [{asset_id: OWN_ASSET}]}));
        assert.equal(again.id, receiptId);
        assert.equal(again.asset_url, `https://cdn.example.test/${OWN_ASSET}.jpg`);
        assert.equal(again.created, false);
        assert.equal((await database('social_receipts')).length, 1);
    });

    it('add: 同じ写真の 2 件目からは item_index で別の行・同じ番号の再送は同じ行', async function () {
        const first = await api.add.query(staff(USER, {socialreceipts: [{asset_id: OWN_ASSET}]}));
        assert.equal(first.item_index, 0);
        const second = await api.add.query(staff(USER, {socialreceipts: [{asset_id: OWN_ASSET, item_index: 1}]}));
        assert.equal(second.created, true);
        assert.equal(second.item_index, 1);
        assert.notEqual(second.id, receiptId);
        assert.equal(second.asset_url, `https://cdn.example.test/${OWN_ASSET}.jpg`);
        // id・日時は Ghost の base が作る。作った人は context の人。
        // base の日時は UTC（core/server/overrides.js の moment.tz.setDefault('UTC')。本番の TZ=Asia/Tokyo でも同じ）。
        // 直す・確定の nowSql() も UTC なので、同じ表の中でずれない
        const stored = await database('social_receipts').where({id: second.id}).first();
        assert.match(stored.id, /^[0-9a-f]{24}$/);
        assert.equal(stored.created_by_user_id, USER);
        const utcNow = Date.now();
        const createdMs = Date.parse(String(stored.created_at).replace(' ', 'T') + 'Z');
        assert.ok(Math.abs(utcNow - createdMs) < 60 * 1000, `created_at は UTC: ${stored.created_at}`);
        assert.ok(stored.updated_at);
        const again = await api.add.query(staff(USER, {socialreceipts: [{asset_id: OWN_ASSET, item_index: 1}]}));
        assert.equal(again.created, false);
        assert.equal(again.id, second.id);
        assert.equal((await database('social_receipts').where({asset_id: OWN_ASSET})).length, 2);
        const listed = await api.browse.query(staff(USER, {}, {asset_id: OWN_ASSET}));
        assert.deepEqual(listed.data.map(row => row.item_index).sort(), [0, 1]);
    });

    it('add: item_index は 0〜49 の整数だけ・他人の写真は番号を付けても 403', async function () {
        for (const bad of [-1, 50, 1.5, 'x']) {
            await rejects(api.add.query(staff(USER, {socialreceipts: [{asset_id: OWN_ASSET, item_index: bad}]})), {errorType: 'ValidationError'});
        }
        await rejects(api.add.query(staff(USER, {socialreceipts: [{asset_id: OTHER_ASSET, item_index: 1}]})), {errorType: 'NoPermissionError'});
    });

    it('add: 他人の asset・group の asset・group project の asset は 403', async function () {
        for (const assetId of [OTHER_ASSET, GROUP_ASSET, GROUP_PROJECT_ASSET]) {
            await rejects(api.add.query(staff(USER, {socialreceipts: [{asset_id: assetId}]})), {errorType: 'NoPermissionError'});
        }
        // 自分の「領収書」project の行（group なし）は通る
        const ok = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP}]}));
        assert.equal(ok.created, true);
    });

    it('PUT で出金・入金（direction）を直せる。ほかの値は断る', async function () {
        const before = await api.edit.query(staff(USER, {socialreceipts: [{memo: 'd'}]}, {id: receiptId}));
        assert.equal(before.direction, 'expense');
        const edited = await api.edit.query(staff(USER, {socialreceipts: [{direction: 'income'}]}, {id: receiptId}));
        assert.equal(edited.direction, 'income');
        await rejects(api.edit.query(staff(USER, {socialreceipts: [{direction: 'in'}]}, {id: receiptId})), {errorType: 'ValidationError'});
        await api.edit.query(staff(USER, {socialreceipts: [{direction: 'expense'}]}, {id: receiptId}));
    });

    it('PUT（本文あり）は URL の id で行を直す', async function () {
        // 設定の回帰: 本文があると frame.data は本文に置き換わるので :id は options で受ける
        assert.ok(api.edit.options.includes('id'));
        assert.ok(api.confirm.options.includes('id'));
        const edited = await api.edit.query(staff(USER, {socialreceipts: [{amount: 1200, payee: '○○商店'}]}, {id: receiptId}));
        assert.equal(edited.amount, 1200);
        assert.equal(edited.payee, '○○商店');
        const row = await database('social_receipts').where({id: receiptId}).first();
        assert.equal(Number(row.amount), 1200);
    });

    it('confidence の空文字は null（0 にしない）', async function () {
        const edited = await api.edit.query(staff(USER, {socialreceipts: [{confidence: ''}]}, {id: receiptId}));
        assert.equal(edited.confidence, null);
    });

    it('確定済みの行は直せない', async function () {
        await database('social_receipts').where({id: receiptId}).update({amount: 100, status: 'draft'});
        await api.confirm.query(staff(USER, {}, {id: receiptId}));
        await rejects(api.edit.query(staff(USER, {socialreceipts: [{amount: 200}]}, {id: receiptId})), {errorType: 'ValidationError'});
    });

    it('confirm: 金額が無いと断る・金額があれば確定できる', async function () {
        await rejects(api.confirm.query(staff(USER, {}, {id: receiptId})), {errorType: 'ValidationError'});
        await database('social_receipts').where({id: receiptId}).update({amount: 500});
        const confirmed = await api.confirm.query(staff(USER, {}, {id: receiptId}));
        assert.equal(confirmed.status, 'confirmed');
        assert.equal(confirmed.confirmed_by_id, USER);
    });

    it('browse: total を返し、order=doc_date asc で古い順に並べる', async function () {
        const second = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP}]}));
        await database('social_receipts').where({id: receiptId}).update({doc_date: '2026-12-02'});
        await database('social_receipts').where({id: second.id}).update({doc_date: '2026-12-01'});

        const page = await api.browse.query(staff(USER, {}, {limit: '1', order: 'doc_date asc'}));
        assert.equal(page.meta.total, 2);
        assert.equal(page.data.length, 1);
        assert.equal(page.data[0].doc_date, '2026-12-01');

        const newest = await api.browse.query(staff(USER, {}, {limit: '1'}));
        assert.equal(newest.data[0].doc_date, '2026-12-02');
    });

    it('browse: date_from / date_to で期間を絞る（from / to は予約名なので使わない）', async function () {
        assert.ok(api.browse.options.includes('date_from'));
        assert.ok(api.browse.options.includes('date_to'));
        // 旧名も移行の間は受ける（全件を返して黙って誤表示しない）
        assert.ok(api.browse.options.includes('from'));
        assert.ok(api.browse.options.includes('to'));

        const second = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP}]}));
        await database('social_receipts').where({id: receiptId}).update({doc_date: '2026-12-02'});
        await database('social_receipts').where({id: second.id}).update({doc_date: '2026-12-01'});

        const fromDec2 = await api.browse.query(staff(USER, {}, {date_from: '2026-12-02'}));
        assert.equal(fromDec2.data.length, 1);
        assert.equal(fromDec2.data[0].doc_date, '2026-12-02');

        const toDec1 = await api.browse.query(staff(USER, {}, {date_to: '2026-12-01'}));
        assert.equal(toDec1.data.length, 1);
        assert.equal(toDec1.data[0].doc_date, '2026-12-01');

        const range = await api.browse.query(staff(USER, {}, {date_from: '2026-12-01', date_to: '2026-12-31'}));
        assert.equal(range.data.length, 2);

        // 旧名（from/to）でも同じように絞る
        const legacy = await api.browse.query(staff(USER, {}, {from: '2026-12-02', to: '2026-12-02'}));
        assert.equal(legacy.data.length, 1);
        assert.equal(legacy.data[0].doc_date, '2026-12-02');

        // 形が違う値は使わない（絞らない）
        const invalid = await api.browse.query(staff(USER, {}, {date_from: 'bad'}));
        assert.equal(invalid.data.length, 2);
    });

    it('捨てる（discarded）は直せる・捨てた後は直せない', async function () {
        const discarded = await api.edit.query(staff(USER, {socialreceipts: [{status: 'discarded'}]}, {id: receiptId}));
        assert.equal(discarded.status, 'discarded');
        await rejects(api.edit.query(staff(USER, {socialreceipts: [{memo: 'x'}]}, {id: receiptId})), {errorType: 'ValidationError'});
    });

    describe('写真のハッシュ（photo_sha256）', function () {
        const HASH = 'ab'.repeat(32);

        it('64 桁の 16 進だけ受ける（大文字は小文字にそろえる）', async function () {
            for (const bad of ['xyz', 'a'.repeat(63), 'g'.repeat(64)]) {
                await rejects(api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP, photo_sha256: bad}]})), {errorType: 'ValidationError'});
            }
            const added = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP, photo_sha256: HASH.toUpperCase()}]}));
            assert.equal(added.photo_sha256, HASH);
            assert.equal((await database('social_receipts').where({id: added.id}).first()).photo_sha256, HASH);
        });

        it('同じハッシュで別の asset は 409（最初の行の id と日時）', async function () {
            const first = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP, photo_sha256: HASH}]}));
            await rejects(api.add.query(staff(USER, {socialreceipts: [{asset_id: OWN_ASSET, item_index: 1, photo_sha256: HASH}]})), (error) => {
                assert.equal(error.errorType, 'ConflictError');
                assert.equal(error.statusCode, 409);
                assert.equal(error.message, '同じ写真はもう送っています。');
                assert.deepEqual(error.context, {receipt_id: first.id, created_at: first.created_at});
                return true;
            });
            assert.equal(await database('social_receipts').where({asset_id: OWN_ASSET, item_index: 1}).first(), undefined);
        });

        it('同じ asset なら今までどおり（同じ番号は同じ行・別の番号は新しい行）', async function () {
            const first = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP, photo_sha256: HASH}]}));
            const again = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP, photo_sha256: HASH}]}));
            assert.equal(again.id, first.id);
            assert.equal(again.created, false);
            const second = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP, item_index: 1, photo_sha256: HASH}]}));
            assert.equal(second.created, true);
        });

        it('asset を消した行（asset_id が NULL）も同じ写真として 409', async function () {
            const first = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP, photo_sha256: HASH}]}));
            await database('social_receipts').where({id: first.id}).update({asset_id: null});
            await rejects(api.add.query(staff(USER, {socialreceipts: [{asset_id: OWN_ASSET, item_index: 1, photo_sha256: HASH}]})), {errorType: 'ConflictError'});
        });

        it('ハッシュの無い既存の行は、同じ asset で送り直すと埋める', async function () {
            const first = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP}]}));
            assert.equal((await database('social_receipts').where({id: first.id}).first()).photo_sha256, null);
            const again = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP, photo_sha256: HASH}]}));
            assert.equal(again.id, first.id);
            assert.equal(again.photo_sha256, HASH);
            assert.equal((await database('social_receipts').where({id: first.id}).first()).photo_sha256, HASH);
            await rejects(api.add.query(staff(USER, {socialreceipts: [{asset_id: OWN_ASSET, item_index: 1, photo_sha256: HASH}]})), {errorType: 'ConflictError'});
        });

        it('埋めるときは updated_at も変える', async function () {
            const first = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP}]}));
            await database('social_receipts').where({id: first.id}).update({updated_at: '2020-01-01 00:00:00'});
            await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP, photo_sha256: HASH}]}));
            const row = await database('social_receipts').where({id: first.id}).first();
            assert.equal(row.photo_sha256, HASH);
            assert.notEqual(String(row.updated_at), '2020-01-01 00:00:00');
        });

        it('同じ写真の別の行がもうあれば、ハッシュの無い行には埋めない（同じハッシュを 2 行にしない）', async function () {
            const withoutHash = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP}]}));
            const withHash = await api.add.query(staff(USER, {socialreceipts: [{asset_id: OWN_ASSET, item_index: 1, photo_sha256: HASH}]}));
            const again = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP, photo_sha256: HASH}]}));
            assert.equal(again.id, withoutHash.id);
            assert.equal(again.created, false);
            assert.equal((await database('social_receipts').where({id: withoutHash.id}).first()).photo_sha256, null);
            const rows = await database('social_receipts').where({photo_sha256: HASH});
            assert.deepEqual(rows.map(row => row.id), [withHash.id]);
        });

        it('同じ asset の別の明細に同じハッシュがあっても、ハッシュの無い明細には埋める', async function () {
            const item0 = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP}]}));
            await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP, item_index: 1, photo_sha256: HASH}]}));
            const again = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP, photo_sha256: HASH}]}));
            assert.equal(again.id, item0.id);
            assert.equal(again.photo_sha256, HASH);
            assert.equal((await database('social_receipts').where({id: item0.id}).first()).photo_sha256, HASH);
        });

        it('browse: photo_sha256 で絞る・形が違えば断る', async function () {
            const added = await api.add.query(staff(USER, {socialreceipts: [{asset_id: GROUP_PROJECT_ASSET_NO_GROUP, photo_sha256: HASH}]}));
            const found = await api.browse.query(staff(USER, {}, {photo_sha256: HASH}));
            assert.deepEqual(found.data.map(row => row.id), [added.id]);
            const none = await api.browse.query(staff(USER, {}, {photo_sha256: 'cd'.repeat(32)}));
            assert.equal(none.data.length, 0);
            await rejects(api.browse.query(staff(USER, {}, {photo_sha256: 'nothex'})), {errorType: 'ValidationError'});
        });
    });

    it('Editor 未満は 403', async function () {
        await rejects(api.read.query(staff(NO_EDIT, {}, {id: receiptId})), {errorType: 'NoPermissionError'});
        await rejects(api.add.query(staff(NO_EDIT, {socialreceipts: [{asset_id: OWN_ASSET}]})), {errorType: 'NoPermissionError'});
    });
});
