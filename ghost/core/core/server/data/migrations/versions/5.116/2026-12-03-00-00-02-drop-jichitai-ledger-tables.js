const logging = require('@tryghost/logging');
const errors = require('@tryghost/errors');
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

const PAIRS = [
    ['jichitai_ledger_accounts', 'social_ledger_accounts'],
    ['jichitai_fiscal_years', 'social_ledger_fiscal_years'],
    ['jichitai_ledger_entries', 'social_ledger_entries']
];

// 消す前に、旧表の id がすべて新表にあることを確かめる（足りなければ止める）。
const verifyAt = async (connection, index) => {
    if (index >= PAIRS.length) {
        return;
    }
    const [source, target] = PAIRS[index];
    if (!(await connection.schema.hasTable(source))) {
        return verifyAt(connection, index + 1);
    }
    if (!(await connection.schema.hasTable(target))) {
        throw new errors.InternalServerError({message: `Cannot drop ${source}: ${target} does not exist.`});
    }
    const sourceIds = (await connection(source).select('id')).map(row => String(row.id));
    const targetIds = new Set((await connection(target).select('id')).map(row => String(row.id)));
    const missing = sourceIds.filter(id => !targetIds.has(id));
    if (missing.length > 0) {
        throw new errors.InternalServerError({message: `Cannot drop ${source}: ${missing.length} rows are not in ${target}.`});
    }
    return verifyAt(connection, index + 1);
};

module.exports = createIrreversibleMigration(async function up(connection) {
    await copyJichitaiLedgerToSocial(connection);
    await verifyAt(connection, 0);
    return dropAt(connection, 0);
});
