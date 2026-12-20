const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');

const dispatchPath = require.resolve('../../../../core/server/api/endpoints/social-ai-reminder-dispatch');

// リマインダーの dispatch（GET /social/ai/reminders/dispatch）は、時刻の来た active のリマインダーのうち、
// まだ push の event が無いものを返す。2026-03-10 に作ってから query が一度も動いておらず、
// knex に無い andWhereNull で 500（cannot list socialaireminderdispatch）になっていた。
// 本物の knex（sqlite のメモリ）で query を流し、返る行と、呼べる人（integration・管理者だけ）を確かめる。
describe('social-ai-reminder-dispatch browse', function () {
    let database;
    let dispatch;
    let adminUserIds;

    const NOW = '2026-12-01T03:00:00.000Z';

    const load = () => {
        const models = {
            Base: {knex: database},
            User: {
                findOne: async ({id}) => ({
                    related: () => ({models: [{get: () => (adminUserIds.has(id) ? 'Administrator' : 'Editor')}]})
                })
            }
        };
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && parent.filename === dispatchPath && request === '../../models') {
                return models;
            }
            return originalLoad.call(this, request, parent, isMain);
        });
        try {
            delete require.cache[dispatchPath];
            return require(dispatchPath);
        } finally {
            stub.restore();
            delete require.cache[dispatchPath];
        }
    };

    const browse = context => dispatch.browse.query({options: {now: NOW, context}});

    beforeEach(async function () {
        adminUserIds = new Set(['admin-1']);
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        await database.schema.createTable('social_ai_reminders', (table) => {
            table.string('id').primary();
            ['user_id', 'group_id', 'title', 'note', 'remind_at', 'timezone', 'status', 'recurrence_type',
                'cancelled_at', 'created_at', 'updated_at'].forEach(column => table.string(column));
            table.integer('recurrence_interval');
        });
        await database.schema.createTable('social_ai_reminder_events', (table) => {
            table.string('id').primary();
            ['reminder_id', 'channel', 'prompted_at'].forEach(column => table.string(column));
        });

        const reminder = (id, fields) => ({id, user_id: 'u1', title: id, status: 'active', remind_at: '2026-12-01 02:00:00', ...fields});
        await database('social_ai_reminders').insert([
            reminder('due'),
            reminder('due-earlier', {remind_at: '2026-12-01 01:00:00'}),
            reminder('future', {remind_at: '2026-12-01 04:00:00'}),
            reminder('cancelled', {cancelled_at: '2026-12-01 01:30:00'}),
            reminder('done', {status: 'done'}),
            reminder('pushed'),
            reminder('pushed-before-remind-at'),
            reminder('other-channel')
        ]);
        await database('social_ai_reminder_events').insert([
            {id: 'e1', reminder_id: 'pushed', channel: 'push', prompted_at: '2026-12-01 02:05:00'},
            // 繰り返しで remind_at が進んだあとの前回の push は、今回の分としては数えない
            {id: 'e2', reminder_id: 'pushed-before-remind-at', channel: 'push', prompted_at: '2026-11-30 02:00:00'},
            {id: 'e3', reminder_id: 'other-channel', channel: 'sms', prompted_at: '2026-12-01 02:05:00'}
        ]);
        dispatch = load();
    });

    afterEach(async function () {
        await database.destroy();
    });

    it('integration の鍵では、時刻の来た・まだ push していない active のものを古い順に返す', async function () {
        const result = await browse({integration: {id: 'integration-1'}});
        // due-earlier だけ 01:00、ほかは同じ 02:00（同じ時刻どうしの順は決めない）
        assert.equal(result.data[0].id, 'due-earlier');
        assert.deepEqual(result.data.map(row => row.id).sort(), ['due', 'due-earlier', 'other-channel', 'pushed-before-remind-at']);
        assert.equal(result.meta.count, 4);
        assert.equal(result.data[0].recurrence_type, 'none');
        assert.equal(result.data[0].recurrence_interval, 1);
    });

    it('limit で数を絞る', async function () {
        const result = await dispatch.browse.query({options: {now: NOW, limit: '1', context: {integration: {id: 'integration-1'}}}});
        assert.deepEqual(result.data.map(row => row.id), ['due-earlier']);
    });

    it('Staff Access Token（integration の id が null）は管理者なら通り、それ以外は 403', async function () {
        const asAdmin = await browse({user: 'admin-1', integration: {id: null}});
        assert.equal(asAdmin.meta.count, 4);

        await assert.rejects(browse({user: 'editor-1', integration: {id: null}}), {errorType: 'NoPermissionError'});
        await assert.rejects(browse({}), {errorType: 'NoPermissionError'});
    });
});
