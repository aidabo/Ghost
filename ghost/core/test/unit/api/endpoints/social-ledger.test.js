const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');

const endpointPath = require.resolve('../../../../core/server/api/endpoints/social-ledger');
// 中身は共通の factory にある。factory からの require も同じ stub に当てる。
const factoryPath = require.resolve('../../../../core/server/api/endpoints/utils/ledger-controller');

const USER = 'aaaaaaaaaaaaaaaaaaaaaaa1';
const NO_EDIT = 'aaaaaaaaaaaaaaaaaaaaaaa3';
const RECEIPT_CONFIRMED = 'eeeeeeeeeeeeeeeeeeeeeee1';
const RECEIPT_DRAFT = 'eeeeeeeeeeeeeeeeeeeeeee2';
const RECEIPT_INCOME = 'eeeeeeeeeeeeeeeeeeeeeee3';
const ACCOUNT_2026 = 'bbbbbbbbbbbbbbbbbbbbbbb1';
const MISSING_ACCOUNT = 'dddddddddddddddddddddddd';

const staff = (user, data = {}, options = {}) => ({data, options: {...options, context: {user}}});

const rejects = (promise, expected) => assert.rejects(promise, error => (typeof expected === 'function'
    ? expected(error)
    : Object.entries(expected).every(([key, value]) => error[key] === value)) || assert.fail(`${error.errorType}/${error.code}: ${error.message}`));

describe('Social ledger endpoint', function () {
    let database;
    let models;
    let api;

    const load = () => {
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && parent.filename === factoryPath) {
                if (request === '../../../models') {
                    return models;
                }
                if (request === './staff-scope') {
                    return {isEditorOrAbove: async id => id !== NO_EDIT};
                }
            }
            return originalLoad.call(this, request, parent, isMain);
        });
        try {
            delete require.cache[endpointPath];
            delete require.cache[factoryPath];
            return require(endpointPath);
        } finally {
            stub.restore();
            delete require.cache[endpointPath];
            delete require.cache[factoryPath];
        }
    };

    const handOff = (payload, user = USER) => api.add.query(staff(user, {socialledger: [payload]}));

    before(async function () {
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const table of ['users', 'social_receipts', 'social_ledger_accounts', 'social_ledger_fiscal_years', 'social_ledger_entries']) {
            await commands.createTable(table, database, schema[table]);
        }
        models = {Base: {knex: database}};
        api = load();
    });

    beforeEach(async function () {
        for (const table of ['social_ledger_entries', 'social_ledger_fiscal_years', 'social_ledger_accounts', 'social_receipts']) {
            await database(table).del();
        }

        const now = '2026-12-03 00:00:00';
        await database('social_receipts').insert([
            {
                id: RECEIPT_CONFIRMED,
                direction: 'expense',
                status: 'confirmed',
                amount: 1200,
                doc_date: '2026-05-10',
                source: 'ai',
                created_by_user_id: USER,
                created_at: now,
                updated_at: now
            },
            {
                id: RECEIPT_INCOME,
                status: 'confirmed',
                direction: 'income',
                amount: 4500,
                doc_date: '2026-07-01',
                source: 'ai',
                created_by_user_id: USER,
                created_at: now,
                updated_at: now
            },
            {
                id: RECEIPT_DRAFT,
                direction: 'expense',
                status: 'draft',
                amount: 800,
                doc_date: '2026-05-11',
                source: 'ai',
                created_by_user_id: USER,
                created_at: now,
                updated_at: now
            }
        ]);
        await database('social_ledger_fiscal_years').insert([
            {id: 'fffffffffffffffffffffff1', fiscal_year: 2026, start_month: 4, opening_balance: 0, created_at: now, updated_at: now},
            {id: 'fffffffffffffffffffffff2', fiscal_year: 2025, start_month: 4, opening_balance: 0, created_at: now, updated_at: now}
        ]);
        await database('social_ledger_accounts').insert([
            {id: ACCOUNT_2026, name: '会費収入', fiscal_year: 2026, sort_order: 1, created_at: now, updated_at: now}
        ]);
    });

    after(async function () {
        await database.destroy();
    });

    it('add: 入金の領収書（入金伝票）は income で渡る', async function () {
        const entry = await handOff({account_id: ACCOUNT_2026, receipt_id: RECEIPT_INCOME});
        assert.equal(entry.kind, 'income');
        assert.equal(entry.amount, 4500);
        await database('social_ledger_entries').where({receipt_id: RECEIPT_INCOME}).del();
    });

    it('add: 確定した領収書を渡すと、金額は領収書の確定額になる', async function () {
        const entry = await handOff({account_id: ACCOUNT_2026, receipt_id: RECEIPT_CONFIRMED, event: '夏祭り'});
        assert.equal(entry.created, true);
        assert.equal(entry.amount, 1200);
        assert.equal(entry.kind, 'expense');
        assert.equal(entry.source, 'receipt');
        assert.equal(entry.entry_date, '2026-05-10');
        assert.equal(entry.fiscal_year, 2026);
        assert.equal(entry.account_id, ACCOUNT_2026);
        assert.equal(entry.event, '夏祭り');
        assert.equal(entry.receipt_id, RECEIPT_CONFIRMED);
        assert.equal(entry.created_by, USER);
        assert.equal((await database('social_ledger_entries')).length, 1);
    });

    it('add: 同じ領収書の 2 回目は同じ行（増えない）', async function () {
        const first = await handOff({account_id: ACCOUNT_2026, receipt_id: RECEIPT_CONFIRMED});
        const again = await handOff({account_id: ACCOUNT_2026, receipt_id: RECEIPT_CONFIRMED});
        assert.equal(again.id, first.id);
        assert.equal(again.created, false);
        assert.equal((await database('social_ledger_entries')).length, 1);
    });

    it('add: Editor 未満は断る', async function () {
        await rejects(
            handOff({account_id: ACCOUNT_2026, receipt_id: RECEIPT_CONFIRMED}, NO_EDIT),
            {errorType: 'NoPermissionError'}
        );
        assert.equal((await database('social_ledger_entries')).length, 0);
    });

    it('add: 無い科目は断る', async function () {
        await rejects(
            handOff({account_id: MISSING_ACCOUNT, receipt_id: RECEIPT_CONFIRMED}),
            {errorType: 'ValidationError'}
        );
        assert.equal((await database('social_ledger_entries')).length, 0);
    });

    it('科目を作る: 同じ名前・年度は 1 行', async function () {
        const created = await api.addAccount.query(staff(USER, {socialledger: [{name: '雑費', fiscal_year: 2026}]}));
        assert.equal(created.created, true);
        assert.equal(created.fiscal_year, 2026);
        const again = await api.addAccount.query(staff(USER, {socialledger: [{name: '雑費', fiscal_year: 2026}]}));
        assert.equal(again.id, created.id);
        assert.equal(again.created, false);
        assert.equal((await database('social_ledger_accounts').where({name: '雑費'})).length, 1);
    });

    it('年度: 作成・渡した欄だけの更新・権限', async function () {
        const list = await api.years.query(staff(USER));
        assert.equal(list.data.length, 2);
        const created = await api.addYear.query(staff(USER, {socialledger: [{fiscal_year: 2027, start_month: 4, opening_balance: 5000}]}));
        assert.equal(created.created, true);
        assert.equal(created.opening_balance, 5000);
        // 開始月だけ更新しても、開始残高は戻らない
        const monthOnly = await api.addYear.query(staff(USER, {socialledger: [{fiscal_year: 2027, start_month: 1}]}));
        assert.equal(monthOnly.start_month, 1);
        assert.equal(monthOnly.opening_balance, 5000);
        // 開始残高だけ更新しても、開始月は戻らない
        const again = await api.addYear.query(staff(USER, {socialledger: [{fiscal_year: 2027, opening_balance: 6000}]}));
        assert.equal(again.id, created.id);
        assert.equal(again.created, false);
        assert.equal(again.opening_balance, 6000);
        assert.equal(again.start_month, 1);
        await rejects(api.addYear.query(staff(NO_EDIT, {socialledger: [{fiscal_year: 2028}]})), {errorType: 'NoPermissionError'});
        await rejects(api.addYear.query(staff(USER, {socialledger: [{fiscal_year: 2027, start_month: 13}]})), {errorType: 'ValidationError'});
    });

    it('browse/accounts/read: 年度の行・科目・1 行を返す', async function () {
        const entry = await handOff({account_id: ACCOUNT_2026, receipt_id: RECEIPT_CONFIRMED});

        const list = await api.browse.query(staff(USER, {}, {fiscal_year: '2026'}));
        assert.equal(list.meta.count, 1);
        assert.equal(list.data[0].id, entry.id);

        const accounts = await api.accounts.query(staff(USER, {}, {fiscal_year: '2026'}));
        assert.deepEqual(accounts.data.map(account => account.id), [ACCOUNT_2026]);

        const one = await api.read.query(staff(USER, {}, {id: entry.id}));
        assert.equal(one.id, entry.id);
        await rejects(api.read.query(staff(USER, {}, {id: MISSING_ACCOUNT})), {errorType: 'NotFoundError'});
    });

    it('browse: offset で次のページを読める（500 件を超える年度のため）', async function () {
        const first = await handOff({account_id: ACCOUNT_2026, entry_date: '2026-05-01', amount: 100, kind: 'expense'});
        const second = await handOff({account_id: ACCOUNT_2026, entry_date: '2026-06-01', amount: 200, kind: 'expense'});
        const page1 = await api.browse.query(staff(USER, {}, {fiscal_year: '2026', limit: '1', offset: '0'}));
        const page2 = await api.browse.query(staff(USER, {}, {fiscal_year: '2026', limit: '1', offset: '1'}));
        assert.equal(page1.data.length, 1);
        assert.equal(page2.data.length, 1);
        assert.notEqual(page1.data[0].id, page2.data[0].id);
        assert.deepEqual([page1.data[0].id, page2.data[0].id].sort(), [first.id, second.id].sort());
        assert.equal(page1.meta.total, 2);
        assert.equal(page1.meta.limit, 1);
        assert.equal(page2.meta.offset, 1);
    });

    it('browse: 同じ日付・同じ秒の行でも、ページで重複・欠落しない', async function () {
        const a = await handOff({account_id: ACCOUNT_2026, entry_date: '2026-05-01', amount: 100, kind: 'expense'});
        const b = await handOff({account_id: ACCOUNT_2026, entry_date: '2026-05-01', amount: 200, kind: 'expense'});
        const p1 = await api.browse.query(staff(USER, {}, {fiscal_year: '2026', limit: '1', offset: '0'}));
        const p2 = await api.browse.query(staff(USER, {}, {fiscal_year: '2026', limit: '1', offset: '1'}));
        assert.deepEqual([p1.data[0].id, p2.data[0].id].sort(), [a.id, b.id].sort());
    });

    it('add: 手で入れる収入の行は kind と金額を受け取る', async function () {
        const entry = await handOff({
            account_id: ACCOUNT_2026,
            entry_date: '2026-06-01',
            kind: 'income',
            amount: 500,
            memo: '会費'
        });
        assert.equal(entry.created, true);
        assert.equal(entry.kind, 'income');
        assert.equal(entry.amount, 500);
        assert.equal(entry.source, 'manual');
        assert.equal(entry.fiscal_year, 2026);
        assert.equal(entry.receipt_id, null);
    });
});
