const logging = require('@tryghost/logging');
const errors = require('@tryghost/errors');
const {createNonTransactionalMigration} = require('../../utils');

// 自治会の出納帳（jichitai_*）の行を、全テナント共通の出納帳（social_*）へ写す。
// 段階 5d-1。旧表は今までどおり残す（口も残す）。
//
// 写す順は 科目 → 年度 → 行。行（entries）は科目を参照するので、科目を先に写す。
// id はそのまま使う（画面・領収書の category が id で指しているため）。
//
// **DB の INSERT IGNORE は使わない**（MySQL は主キー衝突や外部キー違反も黙って飛ばすため）。
// 写す先に既にある id を先に調べて除き、残りを普通に insert する（小さな表なので JS で足りる）。
// それ以外の失敗は投げて migration を止める。
// migration では for / while を使わない決まり（eslint）なので、再帰で順に進める。
const TABLES = [
    ['jichitai_ledger_accounts', 'social_ledger_accounts'],
    ['jichitai_fiscal_years', 'social_ledger_fiscal_years'],
    ['jichitai_ledger_entries', 'social_ledger_entries']
];
const CHUNK = 200;

// 1 回の SQL に載せる行数を抑える（SQLite のプレースホルダ上限への備え）。
const insertFrom = async (connection, target, rows, start) => {
    if (start >= rows.length) {
        return;
    }
    await connection(target).insert(rows.slice(start, start + CHUNK));
    return insertFrom(connection, target, rows, start + CHUNK);
};

const copyTable = async (connection, index) => {
    if (index >= TABLES.length) {
        return;
    }
    const [source, target] = TABLES[index];
    const hasSource = await connection.schema.hasTable(source);
    const hasTarget = await connection.schema.hasTable(target);
    if (!hasSource) {
        // 旧表が無い（新しい DB）: 写すものが無い
        return copyTable(connection, index + 1);
    }
    if (!hasTarget) {
        // 旧表はあるのに写す先が無い。このまま進むと drop でデータを失うので止める
        throw new errors.InternalServerError({message: `Cannot copy ${source}: ${target} does not exist.`});
    }
    const existing = await connection(target).select('id');
    const seen = new Set(existing.map(row => String(row.id)));
    const rows = (await connection(source).select('*')).filter(row => !seen.has(String(row.id)));
    if (rows.length) {
        logging.info(`Copying rows: ${source} -> ${target} (${rows.length})`);
        await insertFrom(connection, target, rows, 0);
    }
    return copyTable(connection, index + 1);
};

// drop（5d-3）からも呼ぶ: 消す前に、写っていない行が残っていないかをもう一度確かめる。
const copyJichitaiLedgerToSocial = connection => copyTable(connection, 0);

const migration = createNonTransactionalMigration(
    async function up(connection) {
        return copyJichitaiLedgerToSocial(connection);
    },
    async function down() {
        // 戻さない。複写のあとは **social_ledger_* が正**で、旧 jichitai_* は 5d-3 で削除する
        // （5d-3 のあとは旧表が無いので、この migration を戻してもデータは戻らない）。新表の行は消さない
    }
);
migration.copyJichitaiLedgerToSocial = copyJichitaiLedgerToSocial;
migration.TABLES = TABLES;
module.exports = migration;
