const logging = require('@tryghost/logging');
const {commands} = require('../../../schema');
const {createIrreversibleMigration} = require('../../utils');
const {copyJichitaiLedgerToSocial} = require('./2026-12-03-00-00-01-copy-jichitai-ledger-to-social');

// 出納帳を全テナント共通の social_ledger_* に移したあとの後片付け（5d-3）。
// **消す前に、旧表に残っている行が social_* に写っていることを確かめる**（もう一度複写する）。
// 新しい DB は schema.js から作られるので、この migration は既存の DB だけを片付ける。
// migration では for / while を使わない決まり（eslint）なので、再帰で順に進める。
const TABLES = ['jichitai_ledger_entries', 'jichitai_ledger_accounts', 'jichitai_fiscal_years'];

const dropAt = async (connection, index) => {
    if (index >= TABLES.length) {
        return;
    }
    const name = TABLES[index];
    const exists = await connection.schema.hasTable(name);
    if (!exists) {
        logging.warn(`Skipping dropping table: ${name} - table does not exist`);
    } else {
        logging.info(`Dropping table: ${name}`);
        await commands.deleteTable(name, connection);
    }
    return dropAt(connection, index + 1);
};

module.exports = createIrreversibleMigration(async function up(connection) {
    await copyJichitaiLedgerToSocial(connection);
    return dropAt(connection, 0);
});
