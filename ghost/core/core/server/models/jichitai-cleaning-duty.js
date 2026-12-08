// 自治会の清掃の当番のモデル（docs/planning/jichitai-budget-cleaning-plan.md §2）。
//
// - 日付 × 班 で 1 行（同じ日に同じ班を 2 回入れない）
// - 年間予定（jichitai_schedule_entries）とは別に持つ（予定は住民向け、当番は役員の割り当て）
// - 氏名・連絡先は持たない（班の名前だけ）。公開しない
// - 前年度から写す: 月日はそのまま・年だけ足す（写す先に 1 行でもあれば 409。2 回押して倍になるのを防ぐ）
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

/** 一意（db の UNIQUE）に当たったかを、ドライバの違いを吸収して見る。 */
const isDuplicateKey = (error) => {
    const code = String(error?.code || error?.original?.code || '');
    return code === 'ER_DUP_ENTRY' || code.startsWith('SQLITE_CONSTRAINT');
};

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
     * 前年度から写す（月日はそのまま・年だけ足す。メモも写す）。写した行の数を返す。
     * **写す先の年度に 1 行でもあれば 409**（budgets の copyFromYear と同じ）。
     */
    async copyFromYear(fromYear, toYear) {
        const existing = await ghostBookshelf.knex('jichitai_cleaning_duties').where('fiscal_year', toYear).first();
        if (existing) {
            throw new errors.ConflictError({message: `${toYear}年度にはもう当番があります（写す前に消してください）。`});
        }
        const rows = await ghostBookshelf.knex('jichitai_cleaning_duties')
            .select('date', 'band_name', 'note')
            .where('fiscal_year', fromYear);
        const offset = toYear - fromYear;
        const now = new Date();
        const copied = rows
            .map(row => ({...row, date: shiftDutyDateYear(row.date, offset)}))
            .filter(row => Boolean(row.date));
        if (copied.length === 0) {
            return 0;
        }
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
        return copied.length;
    }
});

module.exports = {
    JichitaiCleaningDuty: ghostBookshelf.model('JichitaiCleaningDuty', JichitaiCleaningDuty),
    shiftDutyDateYear
};
