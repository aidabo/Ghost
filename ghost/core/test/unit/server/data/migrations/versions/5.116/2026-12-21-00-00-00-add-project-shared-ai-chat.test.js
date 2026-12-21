const assert = require('assert/strict');
const knex = require('knex');
const migration = require('../../../../../../../core/server/data/migrations/versions/5.116/2026-12-21-00-00-00-add-project-shared-ai-chat');

describe('migration: project-shared AI chat', function () {
    let db;

    beforeEach(async function () {
        db = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        await db.raw('PRAGMA foreign_keys = ON');
        await db.schema.createTable('users', table => table.string('id').primary());
        await db.schema.createTable('social_ai_projects', table => table.string('id').primary());
        await db.schema.createTable('social_ai_conversations', (table) => {
            table.string('id').primary();
            table.string('user_id').notNullable().references('users.id').onDelete('CASCADE');
            table.string('group_id');
            table.string('title');
            table.dateTime('created_at');
            table.dateTime('updated_at');
        });
        await db.schema.createTable('social_ai_messages', (table) => {
            table.string('id').primary();
            table.string('conversation_id').notNullable().references('social_ai_conversations.id').onDelete('CASCADE');
            table.string('user_id').notNullable().references('users.id').onDelete('CASCADE');
            table.string('role');
            table.text('content');
            table.dateTime('created_at');
        });
    });

    afterEach(async function () {
        await db.destroy();
    });

    it('adds project scope, ordering and idempotency columns while preserving legacy rows', async function () {
        await db('users').insert({id: 'user-1'});
        await db('social_ai_conversations').insert({id: 'legacy-chat', user_id: 'user-1'});
        await migration.up({connection: db});
        await migration.up({connection: db});

        const conversationColumns = await db('social_ai_conversations').columnInfo();
        const messageColumns = await db('social_ai_messages').columnInfo();
        assert.ok(conversationColumns.project_id);
        assert.ok(conversationColumns.message_sequence);
        assert.ok(messageColumns.client_message_id);
        assert.ok(messageColumns.sequence);
        assert.equal((await db('social_ai_conversations').where({id: 'legacy-chat'}).first()).project_id, null);
        const conversationIndexes = await db.raw('PRAGMA index_list("social_ai_conversations")');
        assert.ok(conversationIndexes.some(index => index.name === 'social_ai_conversations_project_id_index'));
        assert.ok(conversationIndexes.some(index => index.name === 'social_ai_conversations_project_updated_index'));
        const conversationForeignKeys = await db.raw('PRAGMA foreign_key_list("social_ai_conversations")');
        assert.ok(conversationForeignKeys.some(key => key.from === 'user_id' && key.on_delete === 'SET NULL'));
        assert.ok(conversationForeignKeys.some(key => key.from === 'project_id' && key.on_delete === 'CASCADE'));

        await db('social_ai_projects').insert({id: 'project-1'});
        await db('social_ai_conversations').insert({id: 'project-chat', project_id: 'project-1'});
        await db('social_ai_projects').where({id: 'project-1'}).del();
        assert.equal(await db('social_ai_conversations').where({id: 'project-chat'}).first(), undefined);
    });
});
