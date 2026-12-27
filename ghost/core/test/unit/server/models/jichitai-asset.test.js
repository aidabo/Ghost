const should = require('should');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');
const models = require('../../../../core/server/models');
const ghostBookshelf = require('../../../../core/server/models/base');

// 主要財産・主要備品を実 DB（sqlite）で: 一度に入れる・2 回目は 409・並び順。
describe('Unit: JichitaiAsset（実 DB）', function () {
    let database;

    before(async function () {
        models.init();
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        await commands.createTable('jichitai_assets', database, schema.jichitai_assets);
        sinon.stub(ghostBookshelf, 'knex').value(database);
    });

    after(async function () {
        sinon.restore();
        await database.destroy();
    });

    it('種類が空なら一度に入れる。並びは種類（財産→備品）・No.', async function () {
        const imported = await models.JichitaiAsset.importRows('property', [
            {sort_order: 2, acquired: 'S23年', name: '山車小屋', quantity: '21.28㎡', note: '木造建て'},
            {sort_order: 1, acquired: 'S22年 7月', name: '大人神輿', quantity: '１基', note: ''}
        ], {context: {user: 'aaaaaaaaaaaaaaaaaaaaaaaa'}});
        should.equal(imported, 2);
        await models.JichitaiAsset.importRows('equipment', [{sort_order: 1, acquired: 'H 4年 7月', name: '物置', quantity: '1戸', note: ''}], {context: {user: 'aaaaaaaaaaaaaaaaaaaaaaaa'}});
        // id・created_by・日時は Ghost の base が作る（財産・備品の全部の行で確かめる）
        const stored = await database('jichitai_assets').select('id', 'created_by', 'created_at', 'updated_at');
        should.equal(stored.length, 3);
        stored.forEach((row) => {
            row.id.should.match(/^[0-9a-f]{24}$/);
            should.equal(row.created_by, 'aaaaaaaaaaaaaaaaaaaaaaaa');
            should.exist(row.created_at);
            should.exist(row.updated_at);
        });
        const rows = await models.JichitaiAsset.list();
        rows.map(row => [row.kind, row.sort_order, row.name]).should.eql([
            ['property', 1, '大人神輿'],
            ['property', 2, '山車小屋'],
            ['equipment', 1, '物置']
        ]);
        should.equal(rows[0].disposed_on, null);
        (await models.JichitaiAsset.list('equipment')).length.should.equal(1);
    });

    it('同時の取り込みがぶつかった（デッドロック）ときは 409', async function () {
        const deadlock = Object.assign(new Error('Deadlock found'), {code: 'ER_LOCK_DEADLOCK'});
        const transaction = sinon.stub(database, 'transaction').rejects(deadlock);
        await models.JichitaiAsset.importRows('equipment', [{sort_order: 1, acquired: '', name: '机', quantity: '', note: ''}])
            .should.be.rejectedWith({errorType: 'ConflictError'});
        transaction.restore();
    });

    it('その種類に 1 行でもあれば 409（倍にしない）', async function () {
        await models.JichitaiAsset.importRows('property', [{sort_order: 9, acquired: '', name: '太鼓', quantity: '', note: ''}])
            .should.be.rejectedWith({errorType: 'ConflictError'});
        (await models.JichitaiAsset.list('property')).length.should.equal(2);
    });
});
