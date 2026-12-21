const {createNonTransactionalMigration} = require('../../utils');
const DatabaseInfo = require('@tryghost/database-info');
const {addColumn} = require('../../../schema/commands');

const hasIndex = async (knex, tableName, indexName) => {
    if (DatabaseInfo.isMySQL(knex)) {
        const [rows] = await knex.raw(
            'SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ? LIMIT 1',
            [tableName, indexName]
        );
        return rows.length > 0;
    }
    // PRAGMA index_list is used for SQLite; table names here are fixed by this migration.
    const indexes = await knex.raw(`PRAGMA index_list("${tableName}")`);
    return indexes.some(index => String(index.name) === indexName);
};

module.exports = createNonTransactionalMigration(async (knex) => {
    // Keep legacy personal/group conversations' delete behavior in the user
    // model; project history only detaches its author when that user is removed.
    for (const tableName of ['social_ai_conversations', 'social_ai_messages']) {
        const userColumn = await knex(tableName).columnInfo('user_id');
        if (userColumn.nullable === false) {
            await knex.schema.alterTable(tableName, (table) => {
                table.dropForeign(['user_id']);
                table.string('user_id', 24).nullable().alter();
                table.foreign('user_id').references('users.id').onDelete('SET NULL');
            });
        }
    }
    if (!(await knex.schema.hasColumn('social_ai_conversations', 'project_id'))) {
        await addColumn('social_ai_conversations', 'project_id', knex, {
            type: 'string', maxlength: 24, nullable: true, index: true, references: 'social_ai_projects.id', cascadeDelete: true
        });
    }
    if (!(await knex.schema.hasColumn('social_ai_conversations', 'message_sequence'))) {
        await addColumn('social_ai_conversations', 'message_sequence', knex, {type: 'integer', nullable: false, defaultTo: 0});
    }
    if (!(await knex.schema.hasColumn('social_ai_messages', 'client_message_id'))) {
        await addColumn('social_ai_messages', 'client_message_id', knex, {type: 'string', maxlength: 191, nullable: true});
    }
    if (!(await knex.schema.hasColumn('social_ai_messages', 'sequence'))) {
        await addColumn('social_ai_messages', 'sequence', knex, {type: 'integer', nullable: true});
    }
    if (!(await hasIndex(knex, 'social_ai_conversations', 'social_ai_conversations_project_updated_index'))) {
        await knex.schema.table('social_ai_conversations', table => table.index(['project_id', 'updated_at'], 'social_ai_conversations_project_updated_index'));
    }
    if (!(await hasIndex(knex, 'social_ai_messages', 'social_ai_messages_conversation_client_id_unique'))) {
        await knex.schema.table('social_ai_messages', table => table.unique(['conversation_id', 'client_message_id'], 'social_ai_messages_conversation_client_id_unique'));
    }
    if (!(await hasIndex(knex, 'social_ai_messages', 'social_ai_messages_conversation_sequence_index'))) {
        await knex.schema.table('social_ai_messages', table => table.index(['conversation_id', 'sequence'], 'social_ai_messages_conversation_sequence_index'));
    }
}, async () => {
    throw new Error('Project-shared AI chat migration is irreversible.');
});
