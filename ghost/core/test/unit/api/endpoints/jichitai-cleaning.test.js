const should = require('should');
const sinon = require('sinon');
const models = require('../../../../core/server/models');
const logging = require('@tryghost/logging');
const cleaning = require('../../../../core/server/api/endpoints/jichitai-cleaning');
const {shiftDutyDateYear, planCopyRows} = require('../../../../core/server/models/jichitai-cleaning-duty');

// 自治会の清掃の当番。日付 × 班 で 1 行
// （docs/planning/jichitai-budget-cleaning-plan.md §2）。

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
const fakeModel = data => ({id: data.id || ID, toJSON: () => data});

describe('Unit: jichitai-cleaning', function () {
    before(function () {
        models.init();
    });

    beforeEach(function () {
        sinon.stub(models.JichitaiCleaningDuty, 'list').resolves([]);
        sinon.stub(models.JichitaiCleaningDuty, 'findByKey').resolves(null);
        sinon.stub(models.JichitaiCleaningDuty, 'add').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiCleaningDuty, 'edit').resolves(fakeModel({id: ID}));
        sinon.stub(models.JichitaiCleaningDuty, 'findOne').resolves({id: ID});
        sinon.stub(models.JichitaiCleaningDuty, 'destroy').resolves();
        sinon.stub(models.JichitaiCleaningDuty, 'copyFromYear').resolves({copied: 4, skipped: 1});
        sinon.stub(logging, 'error');
    });

    afterEach(function () {
        sinon.restore();
    });

    describe('validateDuty', function () {
        it('年度・日・班は必須。日は実在する日', function () {
            let result = cleaning.validateDuty({});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.year), true);
            should.equal(Boolean(result.details.date), true);
            should.equal(Boolean(result.details.band_name), true);

            result = cleaning.validateDuty({year: 2026, date: '2026-02-30', band_name: '8班'});
            should.equal(result.ok, false);
            should.equal(Boolean(result.details.date), true);

            result = cleaning.validateDuty({year: 2026, date: 'abc', band_name: '8班'});
            should.equal(result.ok, false);

            result = cleaning.validateDuty({year: 1999, date: '2026-05-10', band_name: '8班'});
            should.equal(result.ok, false);
        });

        it('正しい入力は通る。前後の空白は落とす。メモは 1000 文字まで', function () {
            const result = cleaning.validateDuty({year: 2026, date: '2026-05-10', band_name: ' 8班 ', note: '9時集合'});
            should.equal(result.ok, true);
            should.equal(result.value.band_name, '8班');
            should.equal(result.value.date, '2026-05-10');
            should.equal(result.value.fiscal_year, 2026);

            const long = cleaning.validateDuty({year: 2026, date: '2026-05-10', band_name: '8班', note: 'x'.repeat(1001)});
            should.equal(long.ok, false);
            should.equal(Boolean(long.details.note), true);
        });
    });

    describe('isDate', function () {
        it('実在する日だけ通す（うるう年も）', function () {
            should.equal(cleaning.isDate('2026-05-10'), true);
            should.equal(cleaning.isDate('2028-02-29'), true);
            should.equal(cleaning.isDate('2026-02-29'), false);
            should.equal(cleaning.isDate('2026-13-01'), false);
            should.equal(cleaning.isDate(''), false);
        });
    });

    describe('list', function () {
        it('年度が無ければ 400', async function () {
            const res = fakeRes();
            await cleaning.list({query: {}}, res);
            should.equal(res.statusCode, 400);
        });

        it('年度の当番を返す', async function () {
            models.JichitaiCleaningDuty.list.resolves([{id: ID, fiscal_year: 2026, date: '2026-05-10', band_name: '8班'}]);
            const res = fakeRes();
            await cleaning.list({query: {year: '2026'}}, res);
            should.equal(res.statusCode, 200);
            should.equal(res.body.year, 2026);
            should.equal(res.body.duties.length, 1);
        });
    });

    describe('add', function () {
        it('同じ日・同じ班があれば 409', async function () {
            models.JichitaiCleaningDuty.findByKey.resolves({id: ID});
            const res = fakeRes();
            await cleaning.add({body: {year: 2026, date: '2026-05-10', band_name: '8班'}, user: {id: 'u1'}}, res);
            should.equal(res.statusCode, 409);
            should.equal(models.JichitaiCleaningDuty.add.called, false);
        });

        it('追加すると 201 で行を返す', async function () {
            const res = fakeRes();
            await cleaning.add({body: {year: 2026, date: '2026-05-10', band_name: '8班', note: '9時'}, user: {id: 'u1'}}, res);
            should.equal(res.statusCode, 201);
            should.equal(Boolean(res.body.duty), true);
            should.equal(models.JichitaiCleaningDuty.add.calledOnce, true);
            should.equal(models.JichitaiCleaningDuty.add.firstCall.args[0].date, '2026-05-10');
            should.equal(models.JichitaiCleaningDuty.add.firstCall.args[0].band_name, '8班');
        });
    });

    describe('edit / destroy', function () {
        it('id の形が違えば 404', async function () {
            const res = fakeRes();
            await cleaning.edit({params: {id: 'x'}, body: {}}, res);
            should.equal(res.statusCode, 404);

            const res2 = fakeRes();
            await cleaning.destroy({params: {id: 'x'}}, res2);
            should.equal(res2.statusCode, 404);
        });

        it('同じ日・同じ班があれば 409（編集中の行を除く）', async function () {
            models.JichitaiCleaningDuty.findByKey.resolves({id: 'b'.repeat(24)});
            const res = fakeRes();
            await cleaning.edit({params: {id: ID}, body: {year: 2026, date: '2026-05-10', band_name: '8班'}}, res);
            should.equal(res.statusCode, 409);
            should.equal(models.JichitaiCleaningDuty.findByKey.firstCall.args[2], ID);
        });

        it('変更すると行を返す。無い行は 404', async function () {
            const res = fakeRes();
            await cleaning.edit({params: {id: ID}, body: {year: 2026, date: '2026-05-10', band_name: '9班'}}, res);
            should.equal(res.statusCode, 200);
            should.equal(Boolean(res.body.duty), true);

            const missing = new Error('not found');
            missing.statusCode = 404;
            missing.errorType = 'NotFoundError';
            models.JichitaiCleaningDuty.edit.rejects(missing);
            const res2 = fakeRes();
            await cleaning.edit({params: {id: ID}, body: {year: 2026, date: '2026-05-10', band_name: '9班'}}, res2);
            should.equal(res2.statusCode, 404);
        });

        it('削除は 204。無い行は 404', async function () {
            const res = fakeRes();
            await cleaning.destroy({params: {id: ID}}, res);
            should.equal(res.statusCode, 204);
            should.equal(res.sent, true);

            models.JichitaiCleaningDuty.findOne.resolves(null);
            const res2 = fakeRes();
            await cleaning.destroy({params: {id: ID}}, res2);
            should.equal(res2.statusCode, 404);
        });
    });

    describe('copy', function () {
        it('年度が無い・同じ・逆なら 400', async function () {
            let res = fakeRes();
            await cleaning.copy({body: {}}, res);
            should.equal(res.statusCode, 400);

            res = fakeRes();
            await cleaning.copy({body: {from_year: 2026, to_year: 2026}}, res);
            should.equal(res.statusCode, 400);

            res = fakeRes();
            await cleaning.copy({body: {from_year: 2027, to_year: 2026}}, res);
            should.equal(res.statusCode, 400);
        });

        it('前年度から写すと写した数と写さなかった数を返す。写す先に行があれば 409', async function () {
            const res = fakeRes();
            await cleaning.copy({body: {from_year: 2025, to_year: 2026}}, res);
            should.equal(res.statusCode, 200);
            should.equal(res.body.copied, 4);
            should.equal(res.body.skipped, 1);
            should.equal(models.JichitaiCleaningDuty.copyFromYear.firstCall.args[0], 2025);
            should.equal(models.JichitaiCleaningDuty.copyFromYear.firstCall.args[1], 2026);

            const conflict = new Error('already');
            conflict.statusCode = 409;
            conflict.errorType = 'ConflictError';
            models.JichitaiCleaningDuty.copyFromYear.rejects(conflict);
            const res2 = fakeRes();
            await cleaning.copy({body: {from_year: 2025, to_year: 2026}}, res2);
            should.equal(res2.statusCode, 409);
        });
    });

    describe('shiftDutyDateYear', function () {
        it('月日はそのままで年だけ足す。形が違う・範囲外は null', function () {
            should.equal(shiftDutyDateYear('2025-05-10', 1), '2026-05-10');
            should.equal(shiftDutyDateYear('2025-01-15', 1), '2026-01-15');
            should.equal(shiftDutyDateYear('2025-05-10', 2), '2027-05-10');
            should.equal(shiftDutyDateYear('abc', 1), null);
            should.equal(shiftDutyDateYear('2025-05-10', 100), null);
        });

        it('うるう日をうるう年でない年に写すときは 2/28 に寄せる（実在しない日を保存しない）', function () {
            should.equal(shiftDutyDateYear('2024-02-29', 1), '2025-02-28');
            should.equal(shiftDutyDateYear('2024-02-29', 4), '2028-02-29');
        });
    });

    describe('planCopyRows', function () {
        it('月日はそのまま・年だけ足す。並びは元のまま', function () {
            const {rows, skipped} = planCopyRows([
                {date: '2025-05-10', band_name: '8班', note: 'a'},
                {date: '2026-01-15', band_name: '9班', note: 'b'}
            ], 1);
            should.equal(skipped, 0);
            should.deepEqual(rows, [
                {date: '2026-05-10', band_name: '8班', note: 'a'},
                {date: '2027-01-15', band_name: '9班', note: 'b'}
            ]);
        });

        it('うるう年の 2/28 と 2/29 が同じ班なら、先（2/28）の 1 行だけ写す（UNIQUE で止まらない）', function () {
            const {rows, skipped} = planCopyRows([
                {date: '2024-02-28', band_name: '8班', note: '2/28 のメモ'},
                {date: '2024-02-29', band_name: '8班', note: '2/29 のメモ'}
            ], 1);
            should.deepEqual(rows, [{date: '2025-02-28', band_name: '8班', note: '2/28 のメモ'}]);
            should.equal(skipped, 1);
        });

        it('班が違えば同じ日でも写す。実在しない日は写さない', function () {
            const {rows, skipped} = planCopyRows([
                {date: '2024-02-28', band_name: '8班', note: ''},
                {date: '2024-02-29', band_name: '9班', note: ''},
                {date: 'bad', band_name: '8班', note: ''}
            ], 1);
            should.equal(rows.length, 2);
            should.equal(skipped, 1);
        });
    });

    describe('重複（同時に書き込まれたとき）', function () {
        it('db の UNIQUE に当たったら 500 ではなく 409', async function () {
            const duplicate = new Error('duplicate');
            duplicate.code = 'ER_DUP_ENTRY';
            models.JichitaiCleaningDuty.add.rejects(duplicate);
            const res = fakeRes();
            await cleaning.add({body: {year: 2026, date: '2026-05-10', band_name: '8班'}, user: {id: 'u1'}}, res);
            should.equal(res.statusCode, 409);

            const duplicate2 = new Error('duplicate');
            duplicate2.code = 'SQLITE_CONSTRAINT';
            models.JichitaiCleaningDuty.edit.rejects(duplicate2);
            const res2 = fakeRes();
            await cleaning.edit({params: {id: ID}, body: {year: 2026, date: '2026-05-10', band_name: '9班'}}, res2);
            should.equal(res2.statusCode, 409);
        });
    });
});
