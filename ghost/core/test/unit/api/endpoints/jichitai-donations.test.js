const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const logging = require('@tryghost/logging');
const donations = require('../../../../core/server/api/endpoints/jichitai-donations');
const {JichitaiDonation, PUBLIC_COLUMNS} = require('../../../../core/server/models/jichitai-donation');

// 花代（寄付）。机は全部の列、公開の口は is_public の行だけ・寄付者名は返さない。

function fakeRes() {
    const res = {statusCode: 200, body: null, sent: false};
    res.status = (code) => {
        res.statusCode = code;
        return res;
    };
    res.json = (body) => {
        res.body = body;
        return res;
    };
    res.send = () => {
        res.sent = true;
        return res;
    };
    return res;
}

const ID = 'a'.repeat(24);
const USER_ID = 'u'.repeat(24);
const fakeModel = data => ({id: data.id, toJSON: () => data});

describe('Unit: jichitai-donations', function () {
    before(function () {
        models.init();
    });

    beforeEach(function () {
        sinon.stub(models.JichitaiDonation, 'list').resolves([]);
        sinon.stub(models.JichitaiDonation, 'listPublic').resolves([]);
        sinon.stub(models.JichitaiDonation, 'add').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiDonation, 'edit').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiDonation, 'findOne').resolves({id: ID});
        sinon.stub(models.JichitaiDonation, 'destroy').resolves();
        sinon.stub(logging, 'error');
    });

    afterEach(function () {
        sinon.restore();
    });

    describe('validateDonation', function () {
        it('名前は必須・現金は金額が必要・品物は品物の名前が必要', function () {
            let result = donations.validateDonation({donor_name: '  ', amount: 3000});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.donor_name), true);

            result = donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 0});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.amount), true);

            result = donations.validateDonation({donor_name: '山田', kind: 'item'});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.item), true);
        });

        it('品物は金額 0 でよい（金額は 0 にそろえる）', function () {
            const result = donations.validateDonation({donor_name: '山田', kind: 'item', item: '一升瓶', amount: 5000});
            should.equal(result.ok, true);
            should.equal(result.value.amount, 0);
        });

        it('公開は true / false だけ', function () {
            const result = donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 3000, is_public: 'true'});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.is_public), true);
        });

        it('名前の公開は公開の行だけ true。true/false 以外は断る', function () {
            should.equal(donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 3000, is_public: true, publish_donor_name: true}).value.publish_donor_name, true);
            should.equal(donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 3000, is_public: false, publish_donor_name: true}).value.publish_donor_name, false);
            const bad = donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 3000, is_public: true, publish_donor_name: 'yes'});
            should.equal(bad.ok, false);
            should.equal(Boolean(bad.details.publish_donor_name), true);
        });

        it('班は前後の空白を落とし、空なら null。191 文字を超えたら断る', function () {
            const trimmed = donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 3000, band_name: '  1班  '});
            should.equal(trimmed.ok, true);
            should.equal(trimmed.value.band_name, '1班');

            const empty = donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 3000, band_name: '   '});
            should.equal(empty.ok, true);
            should.equal(empty.value.band_name, null);

            const long = donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 3000, band_name: '班'.repeat(192)});
            should.equal(long.ok, false);
            should.equal(Boolean(long.details.band_name), true);
        });

        it('班の表記をそろえる（全角の数字は半角・空白は 1 つ）', function () {
            should.equal(donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 3000, band_name: '１班'}).value.band_name, '1班');
            should.equal(donations.validateDonation({donor_name: '山田', kind: 'cash', amount: 3000, band_name: '1  班'}).value.band_name, '1 班');
        });
    });

    describe('机の口', function () {
        it('追加は created_by を context で渡す', async function () {
            const res = fakeRes();
            await donations.add({body: {donor_name: '山田', event: '夏祭り', kind: 'cash', amount: 3000}, user: {id: USER_ID}}, res);
            should.equal(res.statusCode, 201);
            const [data, options] = models.JichitaiDonation.add.args[0];
            should.equal(data.donor_name, '山田');
            should.equal(options.context.user, USER_ID);
        });

        it('班も一緒に保存する（写真を送らなければ触らない）', async function () {
            const res = fakeRes();
            await donations.add({body: {donor_name: '山田', event: '夏祭り', kind: 'cash', amount: 3000, band_name: '1班'}, user: {id: USER_ID}}, res);
            should.equal(res.statusCode, 201);
            const [data] = models.JichitaiDonation.add.args[0];
            should.equal(data.band_name, '1班');
            should.equal('photo_asset_id' in data, false);
        });

        it('写真: 自分が上げた画像だけを保存し、送らなければ触らない', async function () {
            const originalKnex = models.Base.knex;
            const asset = {user_id: USER_ID, asset_type: 'image'};
            const whereArgs = [];
            const fakeKnex = () => {
                const query = {where: (args) => {
                    whereArgs.push(args);
                    return query;
                }, first: async () => asset};
                return query;
            };
            models.Base.knex = fakeKnex;
            try {
                let res = fakeRes();
                await donations.add({body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_asset_id: ID}, user: {id: USER_ID}}, res);
                should.equal(res.statusCode, 201);
                should.equal(models.JichitaiDonation.add.lastCall.args[0].photo_asset_id, ID);
                should.deepEqual(whereArgs[0], {id: ID});

                // 形が違う id・無い asset は断る
                res = fakeRes();
                await donations.add({body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_asset_id: 'bad'}, user: {id: USER_ID}}, res);
                should.equal(res.statusCode, 400);
                const realKnex = models.Base.knex;
                models.Base.knex = () => {
                    const query = {where: () => query, first: async () => null};
                    return query;
                };
                res = fakeRes();
                await donations.add({body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_asset_id: ID}, user: {id: USER_ID}}, res);
                should.equal(res.statusCode, 400);
                models.Base.knex = realKnex;

                // 他の人の画像・画像でない asset は断る
                asset.user_id = 'x'.repeat(24);
                res = fakeRes();
                await donations.add({body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_asset_id: ID}, user: {id: USER_ID}}, res);
                should.equal(res.statusCode, 400);
                should.equal(Boolean(res.body.errors[0].details.photo_asset_id), true);

                asset.user_id = USER_ID;
                asset.asset_type = 'file';
                res = fakeRes();
                await donations.add({body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_asset_id: ID}, user: {id: USER_ID}}, res);
                should.equal(res.statusCode, 400);

                // 変更で送らなければ触らない・null で外す
                res = fakeRes();
                await donations.edit({params: {id: ID}, body: {donor_name: '山田', kind: 'cash', amount: 3000}, user: {id: USER_ID}}, res);
                should.equal('photo_asset_id' in models.JichitaiDonation.edit.lastCall.args[0], false);

                asset.asset_type = 'image';
                res = fakeRes();
                await donations.edit({params: {id: ID}, body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_asset_id: null}, user: {id: USER_ID}}, res);
                should.equal(models.JichitaiDonation.edit.lastCall.args[0].photo_asset_id, null);
            } finally {
                models.Base.knex = originalKnex;
            }
        });

        it('写真のハッシュ: 64 桁だけ受け、送らなければ触らない', async function () {
            const hash = 'f'.repeat(64);
            const originalKnex = models.Base.knex;
            models.Base.knex = () => {
                const query = {where: () => query, first: async () => ({user_id: USER_ID, asset_type: 'image'})};
                return query;
            };
            try {
                let res = fakeRes();
                await donations.add({body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_asset_id: ID, photo_sha256: hash.toUpperCase()}, user: {id: USER_ID}}, res);
                should.equal(res.statusCode, 201);
                should.equal(models.JichitaiDonation.add.lastCall.args[0].photo_sha256, hash);

                res = fakeRes();
                await donations.add({body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_asset_id: ID, photo_sha256: 'abc'}, user: {id: USER_ID}}, res);
                should.equal(res.statusCode, 400);
                should.equal(Boolean(res.body.errors[0].details.photo_sha256), true);

                res = fakeRes();
                await donations.edit({params: {id: ID}, body: {donor_name: '山田', kind: 'cash', amount: 3000}, user: {id: USER_ID}}, res);
                should.equal('photo_sha256' in models.JichitaiDonation.edit.lastCall.args[0], false);

                // 前後の空白・大小はそろえる
                res = fakeRes();
                await donations.add({body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_asset_id: ID, photo_sha256: `  ${hash.toUpperCase()}  `}, user: {id: USER_ID}}, res);
                should.equal(models.JichitaiDonation.add.lastCall.args[0].photo_sha256, hash);

                // 写真の無いハッシュは断る
                res = fakeRes();
                await donations.add({body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_sha256: hash}, user: {id: USER_ID}}, res);
                should.equal(res.statusCode, 400);
                should.equal(Boolean(res.body.errors[0].details.photo_sha256), true);

                // 写真を外す・変えるのにハッシュを送らなければ、古いハッシュを消す
                res = fakeRes();
                await donations.edit({params: {id: ID}, body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_asset_id: null}, user: {id: USER_ID}}, res);
                should.equal(models.JichitaiDonation.edit.lastCall.args[0].photo_sha256, null);

                // 写真を外してハッシュを送るのは断る
                res = fakeRes();
                await donations.edit({params: {id: ID}, body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_asset_id: null, photo_sha256: hash}, user: {id: USER_ID}}, res);
                should.equal(res.statusCode, 400);

                // 保存済みと同じ写真の id を送り返すだけなら、ハッシュを消さない（班や金額だけ直す画面）
                models.JichitaiDonation.findOne.resolves({photo_asset_id: ID});
                res = fakeRes();
                await donations.edit({params: {id: ID}, body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_asset_id: ID}, user: {id: USER_ID}}, res);
                should.equal(res.statusCode, 200);
                should.equal('photo_sha256' in models.JichitaiDonation.edit.lastCall.args[0], false);

                // 別の写真に変えてハッシュを送らなければ消す
                res = fakeRes();
                await donations.edit({params: {id: ID}, body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_asset_id: 'b'.repeat(24)}, user: {id: USER_ID}}, res);
                should.equal(models.JichitaiDonation.edit.lastCall.args[0].photo_sha256, null);

                // ハッシュだけ送る: 写真のある行なら入る・無い行は断る
                res = fakeRes();
                await donations.edit({params: {id: ID}, body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_sha256: hash}, user: {id: USER_ID}}, res);
                should.equal(models.JichitaiDonation.edit.lastCall.args[0].photo_sha256, hash);

                models.JichitaiDonation.findOne.resolves({id: ID});
                res = fakeRes();
                await donations.edit({params: {id: ID}, body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_sha256: hash}, user: {id: USER_ID}}, res);
                should.equal(res.statusCode, 400);
            } finally {
                models.JichitaiDonation.findOne.resolves({id: ID});
                models.Base.knex = originalKnex;
            }
        });

        it('変更で保存済みと同じ写真の id を送れば、別の人でも通す（行を丸ごと送り返す画面）', async function () {
            const originalKnex = models.Base.knex;
            let lookups = 0;
            models.Base.knex = () => {
                lookups += 1;
                const query = {where: () => query, first: async () => ({user_id: 'other', asset_type: 'image'})};
                return query;
            };
            models.JichitaiDonation.findOne.resolves({photo_asset_id: ID});
            try {
                const res = fakeRes();
                await donations.edit({params: {id: ID}, body: {donor_name: '山田', kind: 'cash', amount: 3000, photo_asset_id: ID}, user: {id: USER_ID}}, res);
                should.equal(res.statusCode, 200);
                should.equal(models.JichitaiDonation.edit.lastCall.args[0].photo_asset_id, ID);
                should.equal(lookups, 0);
            } finally {
                models.Base.knex = originalKnex;
                models.JichitaiDonation.findOne.resolves({id: ID});
            }
        });

        it('変更で班を送らなければ、登録済みの班を消さない', async function () {
            let res = fakeRes();
            await donations.edit({params: {id: ID}, body: {donor_name: '山田', kind: 'cash', amount: 3000}}, res);
            should.equal(res.statusCode, 200);
            let [data] = models.JichitaiDonation.edit.args[0];
            should.equal('band_name' in data, false);

            res = fakeRes();
            await donations.edit({params: {id: ID}, body: {donor_name: '山田', kind: 'cash', amount: 3000, band_name: '2班'}}, res);
            should.equal(res.statusCode, 200);
            [data] = models.JichitaiDonation.edit.args[1];
            should.equal(data.band_name, '2班');

            // null か空文字を送れば消す（約束をテストで固める）
            for (const cleared of [null, '  ']) {
                res = fakeRes();
                await donations.edit({params: {id: ID}, body: {donor_name: '山田', kind: 'cash', amount: 3000, band_name: cleared}}, res);
                should.equal(res.statusCode, 200);
                const last = models.JichitaiDonation.edit.lastCall.args[0];
                should.equal(last.band_name, null);
            }
        });

        it('削除: 行が無ければ 404、あれば 204', async function () {
            let res = fakeRes();
            await donations.destroy({params: {id: ID}}, res);
            should.equal(res.statusCode, 204);

            models.JichitaiDonation.findOne.resolves(null);
            res = fakeRes();
            await donations.destroy({params: {id: ID}}, res);
            should.equal(res.statusCode, 404);
        });
    });

    describe('机の一覧の model（list）', function () {
        it('is_public と publish_donor_name は真偽値で返す（0/1 のままにしない）', async function () {
            const originalKnex = models.Base.knex;
            models.Base.knex = () => {
                const query = {
                    select: () => query,
                    orderBy: () => query,
                    then: resolve => Promise.resolve([
                        {id: ID, is_public: 1, publish_donor_name: 1},
                        {id: 'b'.repeat(24), is_public: 0, publish_donor_name: 0}
                    ]).then(resolve)
                };
                return query;
            };
            models.JichitaiDonation.list.restore();
            try {
                const rows = await JichitaiDonation.list();
                should.equal(rows[0].is_public, true);
                should.equal(rows[0].publish_donor_name, true);
                should.equal(rows[1].is_public, false);
                should.equal(rows[1].publish_donor_name, false);
            } finally {
                models.Base.knex = originalKnex;
            }
        });
    });

    describe('公開の model（listPublic）', function () {
        it('公開の行だけを PUBLIC_COLUMNS で引き、名前は publish_donor_name の行だけ返す', async function () {
            const originalKnex = models.Base.knex;
            const calls = {select: null, where: null};
            const rows = [
                {event: '夏祭り', donor_name: '山田', publish_donor_name: true, amount: 3000, kind: 'cash', item: null},
                {event: '夏祭り', donor_name: '佐藤', publish_donor_name: false, amount: 5000, kind: 'cash', item: null}
            ];
            models.Base.knex = () => {
                const query = {
                    select: (...columns) => {
                        calls.select = columns;
                        return query;
                    },
                    where: (...args) => {
                        calls.where = args;
                        return query;
                    },
                    orderBy: () => query,
                    then: resolve => Promise.resolve(rows).then(resolve)
                };
                return query;
            };
            // beforeEach の stub を外して、model の本物の listPublic を流す
            models.JichitaiDonation.listPublic.restore();
            try {
                const result = await JichitaiDonation.listPublic();
                should.deepEqual(calls.select, PUBLIC_COLUMNS);
                should.deepEqual(calls.where, ['is_public', true]);
                should.equal(result[0].donor_name, '山田');
                should.equal(result[1].donor_name, null);
                should.equal(result[0].publish_donor_name, true);
                should.equal(result[1].publish_donor_name, false);
                should.deepEqual(
                    Object.keys(result[0]).sort(),
                    ['amount', 'donor_name', 'event', 'item', 'kind', 'publish_donor_name']
                );
            } finally {
                models.Base.knex = originalKnex;
            }
        });
    });

    describe('公開の口', function () {
        it('model の公開の一覧をそのまま返す（名前は model が印で伏せる）', async function () {
            models.JichitaiDonation.listPublic.resolves([
                {event: '夏祭り', donor_name: '山田', amount: 3000, kind: 'cash', item: null},
                {event: '夏祭り', donor_name: null, amount: 5000, kind: 'cash', item: null}
            ]);
            const res = fakeRes();
            await donations.publicList({}, res);
            should.equal(res.statusCode, 200);
            should.deepEqual(res.body.donations[0], {event: '夏祭り', donor_name: '山田', amount: 3000, kind: 'cash', item: null});
            should.equal(res.body.donations[1].donor_name, null);
            should.equal('band_name' in res.body.donations[0], false);
            should.equal('memo' in res.body.donations[0], false);
        });

        it('model が落ちたら 500（中身を出さない）', async function () {
            models.JichitaiDonation.listPublic.rejects(new Error('table missing'));
            const res = fakeRes();
            await donations.publicList({}, res);
            should.equal(res.statusCode, 500);
            should.equal(JSON.stringify(res.body).includes('table missing'), false);
        });
    });
});
