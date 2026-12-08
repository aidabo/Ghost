// 自治会の清掃の当番のモデル（docs/planning/jichitai-budget-cleaning-plan.md §2）。
//
// - 日付 × 班 で 1 行（同じ日に同じ班を 2 回入れない）
// - 年間予定（jichitai_schedule_entries）とは別に持つ（予定は住民向け、当番は役員の割り当て）
// - 氏名・連絡先は持たない（班の名前だけ）。公開しない
// - 前年度から写す: 月日はそのまま・年だけ足す（写す先に 1 行でもあれば 409。2 回押して倍になるのを防ぐ）
//   うるう日（2/29）は、写す先がうるう年でなければ 2/28 に寄せる（同じ班の 2/28 がすでにあれば 2/29 は写さない）
const errors = require('@tryghost/errors');
const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

const withId = () => ({id: ObjectId().toHexString()});

/**
 * 'YYYY-MM-DD' の年だけ足す（月日はそのまま）。清掃の当番を前年度から写すのに使う（純粋関数）。
 * 形が違う・年が範囲外・実在しない日になるなら null（写さない）。
 * うるう日（2/29）をうるう年でない年に写すときだけ月末（2/28）に寄せる
 * （実在しない日を保存すると、あとで直そうとしたとき 400 になるため）。
 * @param {string} date
 * @param {number} offset 足す年（前年度から今年度なら 1）
 */
function shiftDutyDateYear(date, offset) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
    if (!match) {
        return null;
    }
    const year = Number(match[1]) + offset;
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!Number.isInteger(year) || year < 2000 || year > 2100 || month < 1 || month > 12) {
        return null;
    }
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (day < 1 || day > daysInMonth) {
        return month === 2 && day === 29 ? `${year}-02-28` : null;
    }
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** 一意（db の UNIQUE）に当たったかを、ドライバの違いを吸収して見る（口とモデルで同じ判定を使う）。 */
const isDuplicateKey = (error) => {
    const code = String(error?.code || error?.original?.code || '');
    return code === 'ER_DUP_ENTRY' || code.startsWith('SQLITE_CONSTRAINT');
};

/**
 * 写す行を作る（純粋関数）。月日はそのまま・年だけ足す（shiftDutyDateYear）。
 * 同じ (日付, 班) が 2 行になるとき（うるう年の 2/28 と 2/29 を同じ班で持っていて、
 * 2/29 が 2/28 に寄るときなど）は**先に来た行だけ**を写す。写す行の中での UNIQUE 違反で
 * 写し全体が止まるのを防ぐ。
 * @returns {{rows: Array<{date: string, band_name: string, note: string}>, skipped: number}}
 */
function planCopyRows(rows, offset) {
    const seen = new Set();
    const planned = [];
    let skipped = 0;
    for (const row of rows) {
        const date = shiftDutyDateYear(row.date, offset);
        if (!date) {
            skipped += 1;
            continue;
        }
        const key = `${date}\u0000${row.band_name}`;
        if (seen.has(key)) {
            skipped += 1;
            continue;
        }
        seen.add(key);
        planned.push({date, band_name: row.band_name, note: row.note});
    }
    return {rows: planned, skipped};
}

const JichitaiCleaningDuty = ghostBookshelf.Model.extend({
    tableName: 'jichitai_cleaning_duties',
    defaults() {
        return {...withId(), note: ''};
    }
}, {
    permittedAttributes: [
        'id', 'fiscal_year', 'date', 'band_name', 'note', 'created_by', 'created_at', 'updated_at'
    ],

    /** 机の一覧（年度の行を日付・班の順で）。 */
    async list(fiscalYear) {
        return await ghostBookshelf.knex('jichitai_cleaning_duties')
            .select('id', 'fiscal_year', 'date', 'band_name', 'note')
            .where('fiscal_year', fiscalYear)
            .orderBy([{column: 'date', order: 'asc'}, {column: 'band_name', order: 'asc'}]);
    },

    /** 同じ日・同じ班の行（重複の確認）。exceptId は編集中の行。 */
    async findByKey(date, bandName, exceptId = null) {
        const query = ghostBookshelf.knex('jichitai_cleaning_duties')
            .where({date, band_name: bandName})
            .first();
        if (exceptId) {
            query.whereNot('id', exceptId);
        }
        return await query;
    },

    /**
     * 前年度から写す（月日はそのまま・年だけ足す。メモも写す）。
     * **写す先の年度に 1 行でもあれば 409**（budgets の copyFromYear と同じ）。
     * うるう日の寄せなどで同じ (日付, 班) が 2 行になるときは先の 1 行だけを写す（planCopyRows）。
     * @returns {Promise<{copied: number, skipped: number}>} copied=写した行、skipped=写さなかった行
     */
    async copyFromYear(fromYear, toYear) {
        const existing = await ghostBookshelf.knex('jichitai_cleaning_duties').where('fiscal_year', toYear).first();
        if (existing) {
            throw new errors.ConflictError({message: `${toYear}年度にはもう当番があります（写す前に消してください）。`});
        }
        // 並びは日付・班の順に固定する（planCopyRows は「先の 1 行」を残すので、db の返す順に任せない）。
        // date は 'YYYY-MM-DD' の文字なので、文字列の昇順がそのまま日付の昇順になる。
        // うるう年の 2/28 と 2/29 が同じ班でも、必ず 2/28 側のメモが残る
        const rows = await ghostBookshelf.knex('jichitai_cleaning_duties')
            .select('date', 'band_name', 'note')
            .where('fiscal_year', fromYear)
            .orderBy([{column: 'date', order: 'asc'}, {column: 'band_name', order: 'asc'}]);
        const {rows: copied, skipped} = planCopyRows(rows, toYear - fromYear);
        if (copied.length === 0) {
            return {copied: 0, skipped};
        }
        const now = new Date();
        try {
            await ghostBookshelf.knex('jichitai_cleaning_duties').insert(copied.map(row => ({
                id: ObjectId().toHexString(),
                fiscal_year: toYear,
                date: row.date,
                band_name: row.band_name,
                note: row.note,
                created_by: null,
                created_at: now,
                updated_at: now
            })));
        } catch (error) {
            // 年度の行が空でも、日付の年がずれた行と (date, band_name) が当たることがある（UNIQUE は年度をまたぐ）
            if (isDuplicateKey(error)) {
                throw new errors.ConflictError({message: '写す先に同じ日・同じ班の当番があります（年度と日付の年がずれている行があるかもしれません）。'});
            }
            throw error;
        }
        return {copied: copied.length, skipped};
    }
});

module.exports = {
    JichitaiCleaningDuty: ghostBookshelf.model('JichitaiCleaningDuty', JichitaiCleaningDuty),
    shiftDutyDateYear,
    planCopyRows,
    isDuplicateKey
};
