const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');

const endpointPath = require.resolve('../../../../core/server/api/endpoints/social-receipt-template');

const OWNER = 'aaaaaaaaaaaaaaaaaaaaaaa1';
const ADMIN = 'aaaaaaaaaaaaaaaaaaaaaaa2';
const EDITOR = 'aaaaaaaaaaaaaaaaaaaaaaa3';
const SUPER_EDITOR = 'aaaaaaaaaaaaaaaaaaaaaaa4';
const ASSET = 'ddddddddddddddddddddddd1';
const ASSET_2 = 'ddddddddddddddddddddddd2';
const NOT_XLSX = 'ddddddddddddddddddddddd3';
const ASSET_SUPER = 'ddddddddddddddddddddddd4';

const staff = (user, data = {}, options = {}) => ({data, options: {...options, context: {user}}});

const rejects = (promise, expected) => assert.rejects(promise, error => (typeof expected === 'function'
    ? expected(error)
    : Object.entries(expected).every(([key, value]) => error[key] === value)) || assert.fail(`${error.errorType}/${error.code}: ${error.message}`));

const FORMAT = JSON.stringify({sheet: '領収書', header_row: 1, start_row: 2, columns: [{field: 'payee', header: '支払先'}]});

describe('Social receipt template endpoint', function () {
    let database;
    let models;
    let api;

    const load = () => {
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && parent.filename === endpointPath) {
                if (request === '../../models') {
                    return models;
                }
                if (request === './utils/staff-scope') {
                    return {
                        isEditorOrAbove: async id => [OWNER, ADMIN, EDITOR, SUPER_EDITOR].includes(id),
                        // ひな型を変えられるのは Owner / Administrator / Super Editor（2026-12-05）
                        isReceiptTemplateAdmin: async id => [OWNER, ADMIN, SUPER_EDITOR].includes(id)
                    };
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

    const templateRows = () => database('social_receipt_templates').orderBy('created_at');

    before(async function () {
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const table of ['social_media_assets', 'social_receipt_templates']) {
            await commands.createTable(table, database, schema[table]);
        }
        models = {Base: {knex: database}};
        api = load();
    });

    beforeEach(async function () {
        await database('social_receipt_templates').del();
        await database('social_media_assets').del();
        const asset = (id, filename, owner = OWNER) => ({
            id,
            user_id: owner,
            group_id: null,
            owner_scope: 'user',
            storage_key: `gallery/${id}.xlsx`,
            storage_url: `https://cdn.example.test/${id}.xlsx`,
            original_filename: filename,
            asset_type: 'file',
            created_at: '2026-01-01 00:00:00'
        });
        await database('social_media_assets').insert([
            asset(ASSET, 'template.xlsx', OWNER),
            asset(ASSET_2, 'template-2.xlsx', ADMIN),
            asset(NOT_XLSX, 'receipt.pdf', ADMIN),
            asset(ASSET_SUPER, 'super.xlsx', SUPER_EDITOR)
        ]);
    });

    after(async function () {
        await database.destroy();
    });

    it('まだ無ければ null（Editor 以上は読める）', async function () {
        assert.equal(await api.read.query(staff(EDITOR)), null);
    });

    it('変えられるのは Owner / Administrator / Super Editor（Editor は 403）', async function () {
        await rejects(api.edit.query(staff(EDITOR, {socialreceipttemplates: [{format_json: FORMAT, template_asset_id: ASSET}]})), {errorType: 'NoPermissionError'});
        await rejects(api.destroy.query(staff(EDITOR)), {errorType: 'NoPermissionError'});
        await rejects(api.edit.query(staff(null, {socialreceipttemplates: [{format_json: FORMAT, template_asset_id: ASSET}]})), {errorType: 'NoPermissionError'});

        // Super Editor は変えられる（2026-12-05）
        const saved = await api.edit.query(staff(SUPER_EDITOR, {socialreceipttemplates: [{format_json: FORMAT, template_asset_id: ASSET_SUPER}]}));
        assert.equal(saved.template_asset_id, ASSET_SUPER);
        assert.equal(saved.updated_by_user_id, SUPER_EDITOR);
        assert.equal(saved.format_json, FORMAT);
        // Super Editor でも、他の人が上げた asset は指せない（持ち主の確かめは緩めていない）
        await rejects(api.edit.query(staff(SUPER_EDITOR, {socialreceipttemplates: [{format_json: FORMAT, template_asset_id: ASSET}]})), {errorType: 'NoPermissionError'});
        // Super Editor は戻す（DELETE）こともできる
        await api.destroy.query(staff(SUPER_EDITOR));
        assert.equal((await templateRows()).length, 0);
    });

    it('Owner が上げると 1 行でき、Administrator の上げ直しは同じ 1 行を更新する', async function () {
        const first = await api.edit.query(staff(OWNER, {socialreceipttemplates: [{format_json: FORMAT, template_asset_id: ASSET}]}));
        assert.equal(first.template_asset_id, ASSET);
        assert.equal(first.asset_filename, 'template.xlsx');
        assert.equal(first.updated_by_user_id, OWNER);
        assert.equal((await templateRows()).length, 1);

        const second = await api.edit.query(staff(ADMIN, {socialreceipttemplates: [{format_json: FORMAT.replace('支払先', '宛名'), template_asset_id: ASSET_2}]}));
        assert.equal(second.template_asset_id, ASSET_2);
        assert.equal(second.asset_filename, 'template-2.xlsx');
        assert.equal(second.updated_by_user_id, ADMIN);
        assert.match(second.format_json, /宛名/);
        assert.equal((await templateRows()).length, 1);
        assert.equal((await api.read.query(staff(EDITOR))).template_asset_id, ASSET_2);
    });

    it('対応表の形・asset の種類・持ち主を確かめる（JSON・columns・xlsx・自分が上げたもの）', async function () {
        await rejects(api.edit.query(staff(ADMIN, {socialreceipttemplates: [{format_json: 'not json', template_asset_id: ASSET_2}]})), {errorType: 'ValidationError'});
        await rejects(api.edit.query(staff(ADMIN, {socialreceipttemplates: [{format_json: JSON.stringify({columns: []}), template_asset_id: ASSET_2}]})), {errorType: 'ValidationError'});
        await rejects(api.edit.query(staff(ADMIN, {socialreceipttemplates: [{format_json: FORMAT, template_asset_id: 'bad'}]})), {errorType: 'ValidationError'});
        await rejects(api.edit.query(staff(ADMIN, {socialreceipttemplates: [{format_json: FORMAT, template_asset_id: 'e'.repeat(24)}]})), {errorType: 'NotFoundError'});
        await rejects(api.edit.query(staff(ADMIN, {socialreceipttemplates: [{format_json: FORMAT, template_asset_id: NOT_XLSX}]})), {errorType: 'ValidationError'});
        // 他の人が上げた asset は指せない
        await rejects(api.edit.query(staff(ADMIN, {socialreceipttemplates: [{format_json: FORMAT, template_asset_id: ASSET}]})), {errorType: 'NoPermissionError'});
        assert.equal((await templateRows()).length, 0);
    });

    it('戻す（DELETE）は行を消すだけで、asset は消さない', async function () {
        await api.edit.query(staff(ADMIN, {socialreceipttemplates: [{format_json: FORMAT, template_asset_id: ASSET_2}]}));
        await api.destroy.query(staff(OWNER));
        assert.equal((await templateRows()).length, 0);
        assert.equal(await api.read.query(staff(EDITOR)), null);
        assert.ok(await database('social_media_assets').where({id: ASSET_2}).first());
    });

    it('ルートは /:id より前に登録されている（template を id として拾わない）', function () {
        const source = fs.readFileSync(path.resolve(__dirname, '../../../../core/server/web/api/endpoints/admin/custom-routes.js'), 'utf8');
        const templateAt = source.search(/router\.get\('\/social\/receipts\/template'/);
        const idAt = source.search(/router\.get\('\/social\/receipts\/:id'/);
        assert.ok(templateAt > 0 && idAt > 0);
        assert.ok(templateAt < idAt, 'the fixed /template routes must come before /:id');
    });
});
