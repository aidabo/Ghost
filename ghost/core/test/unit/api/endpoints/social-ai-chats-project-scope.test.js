const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');

const endpointPath = require.resolve('../../../../core/server/api/endpoints/social-ai-chats');

describe('social-ai-chats project scope', function () {
    let db;
    let endpoint;
    let groupAllowed;

    const loadEndpoint = () => {
        const models = {Base: {knex: db}, User: {findOne: async () => null}, SocialGroup: {findOne: async () => ({id: 'group-1'}), canAccessGroup: async () => groupAllowed}};
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent?.filename === endpointPath) {
                if (request === '../../models') return models;
                if (request === './utils/staff-scope') return {getStaffScope: async () => ({isSystemAdmin: false}), getNewsroomReadScope: async () => null, canReadRowAsNoGroupReader: () => false, canReadPublishedProject: () => false};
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

    const integrationFrame = options => ({options: {context: {integration: {id: 'test-integration'}}, ...options}, data: {}});

    beforeEach(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        await db.schema.createTable('social_ai_projects', table => {
            table.string('id').primary(); table.string('user_id'); table.string('group_id'); table.string('status');
        });
        await db.schema.createTable('social_ai_conversations', table => {
            table.string('id').primary(); table.string('user_id'); table.string('group_id'); table.string('project_id');
            table.string('title'); table.string('provider'); table.string('model'); table.string('response_mode');
            table.string('visibility'); table.boolean('is_pinned'); table.boolean('is_marked');
            table.integer('message_sequence').defaultTo(0); table.dateTime('created_at'); table.dateTime('updated_at');
        });
        await db.schema.createTable('social_ai_messages', table => {
            table.string('id').primary(); table.string('conversation_id'); table.string('user_id');
            table.string('client_message_id'); table.integer('sequence'); table.string('role'); table.text('content'); table.dateTime('created_at');
            table.unique(['conversation_id', 'client_message_id']);
        });
        await db.schema.createTable('social_ai_usages', table => {
            table.string('id').primary(); table.string('conversation_id'); table.string('user_id'); table.string('group_id');
            table.string('provider'); table.string('model'); table.integer('prompt_tokens'); table.integer('completion_tokens');
            table.integer('total_tokens'); table.integer('cost_usd_micros'); table.string('currency'); table.string('usage_source'); table.dateTime('created_at');
        });
        await db('social_ai_projects').insert([{id: 'project-a', user_id: 'owner-a'}, {id: 'project-b', user_id: 'owner-b'}]);
        await db('social_ai_conversations').insert([
            {id: 'chat-a', user_id: 'owner-a', project_id: 'project-a', title: 'A', created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00'},
            {id: 'chat-b', user_id: 'owner-b', project_id: 'project-b', title: 'B', created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00'},
            {id: 'chat-private', user_id: 'owner-a', project_id: null, title: 'private', created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00'}
        ]);
        endpoint = loadEndpoint();
        groupAllowed = false;
    });

    afterEach(async function () {
        await db.destroy();
    });

    it('lists only the requested project conversations and hides cross-project ids', async function () {
        const frame = integrationFrame({project_id: 'project-a', user_id: 'owner-a'});
        const result = await endpoint.browse.query(frame);
        assert.deepEqual(result.data.map(row => row.id), ['chat-a']);
        await assert.rejects(endpoint.read.query({...frame, data: {id: 'chat-b'}}), {name: 'NotFoundError'});
    });

    it('deduplicates repeated client_message_id submissions and gives turns stable sequence order', async function () {
        const frame = integrationFrame({});
        frame.data = {socialaichats: [{conversation_id: 'chat-a', user_id: 'owner-a', project_id: 'project-a', user_message: 'hello', assistant_message: 'world', client_message_id: 'client-1'}]};
        await endpoint.add.query(frame);
        await endpoint.add.query(frame);
        const rows = await db('social_ai_messages').where({conversation_id: 'chat-a'});
        assert.equal(rows.length, 1);
        assert.equal(rows[0].sequence, 1);
    });

    it('uses group membership for project access without consulting project member rows', async function () {
        await db('social_ai_projects').insert({id: 'group-project', user_id: 'owner-c', group_id: 'group-1'});
        const frame = {options: {project_id: 'group-project', context: {user: 'group-member'}}, data: {}};
        await assert.rejects(endpoint.browse.query(frame), {name: 'NoPermissionError'});
        groupAllowed = true;
        const result = await endpoint.browse.query(frame);
        assert.deepEqual(result.data, []);
        await db('social_ai_conversations').insert({id: 'group-chat', user_id: 'other-member', group_id: 'group-1', project_id: 'group-project', title: 'Shared', visibility: 'group_shared', created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00'});
        const conversation = await endpoint.read.query({...frame, data: {id: 'group-chat'}});
        assert.equal(conversation.id, 'group-chat');
        await assert.rejects(endpoint.edit.query({...frame, data: {id: 'group-chat', title: 'Hijacked'}}), {name: 'NoPermissionError'});
        await assert.rejects(endpoint.destroy.query({...frame, data: {id: 'group-chat'}}), {name: 'NoPermissionError'});
        await db('social_ai_messages').insert({id: 'old-turn', conversation_id: 'group-chat', user_id: 'other-member', role: 'turn', content: JSON.stringify({user: 'old', assistant: 'old answer'}), created_at: '2025-12-31 23:59:00'});
        frame.data = {socialaichats: [{conversation_id: 'group-chat', project_id: 'group-project', user_message: 'member turn', assistant_message: 'reply', title: 'Hijacked', manual_title: true, visibility: 'private'}]};
        await endpoint.add.query(frame);
        const [{count}] = await db('social_ai_messages').where({conversation_id: 'group-chat'}).count({count: '*'});
        assert.equal(Number(count), 2);
        const afterAdd = await db('social_ai_conversations').where({id: 'group-chat'}).first();
        assert.equal(afterAdd.title, 'Shared');
        assert.equal(afterAdd.visibility, 'group_shared');
        const updated = await endpoint.read.query({...frame, data: {id: 'group-chat'}});
        assert.deepEqual(updated.messages.map(message => message.content), ['old', 'old answer', 'member turn', 'reply']);
    });

    it('keeps concurrent project turns and assigns a stable per-conversation sequence', async function () {
        await db('social_ai_projects').insert({id: 'group-project', user_id: 'owner-c', group_id: 'group-1'});
        groupAllowed = true;
        await db('social_ai_conversations').insert({id: 'group-chat', user_id: 'member-a', group_id: 'group-1', project_id: 'group-project', title: 'Shared', created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00'});
        const makeFrame = (id, message) => ({
            options: {context: {user: id}},
            data: {socialaichats: [{conversation_id: 'group-chat', project_id: 'group-project', user_message: message, assistant_message: `${message} answer`, client_message_id: id}]}
        });
        await Promise.all([
            endpoint.add.query(makeFrame('member-a', 'first')),
            endpoint.add.query(makeFrame('member-b', 'second'))
        ]);
        const rows = await db('social_ai_messages').where({conversation_id: 'group-chat'}).orderBy('sequence', 'asc');
        assert.equal(rows.length, 2);
        assert.deepEqual(rows.map(row => row.sequence), [1, 2]);
    });

    it('deduplicates concurrent retries with the same client message id', async function () {
        await db('social_ai_projects').insert({id: 'group-project', user_id: 'owner-c', group_id: 'group-1'});
        groupAllowed = true;
        await db('social_ai_conversations').insert({id: 'group-chat', user_id: 'member-a', group_id: 'group-1', project_id: 'group-project', title: 'Shared', created_at: '2026-01-01 00:00:00', updated_at: '2026-01-01 00:00:00'});
        const frame = {
            options: {context: {user: 'member-a'}},
            data: {socialaichats: [{conversation_id: 'group-chat', project_id: 'group-project', user_message: 'once', assistant_message: 'once answer', client_message_id: 'retry-key'}]}
        };
        await Promise.all([endpoint.add.query(frame), endpoint.add.query(frame)]);
        const rows = await db('social_ai_messages').where({conversation_id: 'group-chat'});
        assert.equal(rows.length, 1);
        assert.equal(rows[0].client_message_id, 'retry-key');
    });

    it('requires user_id on integration writes for usage attribution', async function () {
        const frame = integrationFrame({});
        frame.data = {socialaichats: [{conversation_id: 'new-chat', project_id: 'project-a', user_message: 'hi', assistant_message: 'hello'}]};
        await assert.rejects(endpoint.add.query(frame), {name: 'ValidationError'});
    });

    it('allows concurrent first turns to create one shared conversation', async function () {
        await db('social_ai_projects').insert({id: 'group-project', user_id: 'owner-c', group_id: 'group-1'});
        groupAllowed = true;
        const makeFrame = (userId, clientId) => ({
            options: {context: {user: userId}},
            data: {socialaichats: [{conversation_id: 'new-group-chat', project_id: 'group-project', user_message: userId, assistant_message: 'reply', client_message_id: clientId}]}
        });
        await Promise.all([makeFrame('member-a', 'turn-a'), makeFrame('member-b', 'turn-b')].map(frame => endpoint.add.query(frame)));
        assert.equal(await db('social_ai_conversations').where({id: 'new-group-chat'}).count({count: '*'}).first().then(row => Number(row.count)), 1);
        const rows = await db('social_ai_messages').where({conversation_id: 'new-group-chat'}).orderBy('sequence', 'asc');
        assert.equal(rows.length, 2);
        assert.deepEqual(rows.map(row => row.sequence), [1, 2]);
    });
});
