// 自治会の予算（行事別）のモデル（docs/planning/jichitai-budget-cleaning-plan.md）。
//
// - 予算は **年度 × 科目 × 行事** で 1 行。event の '' は通年（NULL にしない: 一意を DB で守るため）
// - 実績は持たない。`social_ledger_entries`（kind=expense）を `social_ledger_accounts` の科目名で
//   まとめて数える（二重に持たない）
// - 前年度から写す（写す先に 1 行でもあれば 409。2 回押して倍になるのを防ぐ）
const errors = require('@tryghost/errors');
const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

const withId = () => ({id: ObjectId().toHexString()});

/**
 * 予算・昨年度実績・今期実績を、科目 × 行事の行にまとめる（純粋関数。試験しやすいように分ける）。
 * 予算の無い（実績だけの）行も出す。予算が 0 の行は達成率 null（0 で割らない）。
 * @param {number} fiscalYear
 * @param {Array<{category: string, event: string, amount: number}>} budgets
 * @param {Array<{category: string, event: string|null, total: number}>} previous
 * @param {Array<{category: string, event: string|null, total: number}>} current
 */
function buildReportRows(fiscalYear, budgets, previous, current) {
    const keyOf = (category, event) => `${category}\u0000${event || ''}`;
    const rows = new Map();

    const ensure = (category, event) => {
        const key = keyOf(category, event);
        if (!rows.has(key)) {
            rows.set(key, {category, event: event || '', budget: 0, previous: 0, current: 0});
        }
        return rows.get(key);
    };

    for (const budget of budgets) {
        ensure(budget.category, budget.event).budget = Number(budget.amount) || 0;
    }
    for (const row of previous) {
        ensure(row.category, row.event).previous = row.total;
    }
    for (const row of current) {
        ensure(row.category, row.event).current = row.total;
    }

    return {
        fiscal_year: fiscalYear,
        rows: [...rows.values()]
            .map(row => ({
                ...row,
                diff: row.current - row.budget,
                // 予算が 0 のときは達成率を出さない（0 で割らない）
                rate: row.budget > 0 ? row.current / row.budget : null
            }))
            .sort((a, b) => a.category.localeCompare(b.category, 'ja') || a.event.localeCompare(b.event, 'ja'))
    };
}

const JichitaiBudget = ghostBookshelf.Model.extend({
    tableName: 'jichitai_budgets',
    defaults() {
        return {...withId(), event: '', amount: 0, note: ''};
    }
}, {
    permittedAttributes: [
        'id', 'fiscal_year', 'category', 'event', 'amount', 'note', 'created_by', 'created_at', 'updated_at'
    ],

    /** 机の一覧（年度の行を科目・行事の順で）。 */
    async list(fiscalYear) {
        return await ghostBookshelf.knex('jichitai_budgets')
            .select('id', 'fiscal_year', 'category', 'event', 'amount', 'note')
            .where('fiscal_year', fiscalYear)
            .orderBy([{column: 'category', order: 'asc'}, {column: 'event', order: 'asc'}]);
    },

    /** 同じ年度・科目・行事の行（重複の確認）。exceptId は編集中の行。 */
    async findByKey(fiscalYear, category, event, exceptId = null) {
        const query = ghostBookshelf.knex('jichitai_budgets')
            .where({fiscal_year: fiscalYear, category, event: event || ''})
            .first();
        if (exceptId) {
            query.whereNot('id', exceptId);
        }
        return await query;
    },

    /**
     * 前年度から写す（金額はそのまま）。写した行の数を返す。
     * **写す先の年度に 1 行でもあれば 409**（schedule の copyFromYear と同じ）。
     */
    async copyFromYear(fromYear, toYear) {
        const existing = await ghostBookshelf.knex('jichitai_budgets').where('fiscal_year', toYear).first();
        if (existing) {
            throw new errors.ConflictError({message: `${toYear}年度にはもう予算があります（写す前に消してください）。`});
        }
        const rows = await ghostBookshelf.knex('jichitai_budgets')
            .select('category', 'event', 'amount', 'note')
            .where('fiscal_year', fromYear);
        if (rows.length === 0) {
            return 0;
        }
        const now = new Date();
        await ghostBookshelf.knex('jichitai_budgets').insert(rows.map(row => ({
            id: ObjectId().toHexString(),
            fiscal_year: toYear,
            category: row.category,
            event: row.event,
            amount: row.amount,
            note: row.note,
            created_by: null,
            created_at: now,
            updated_at: now
        })));
        return rows.length;
    },

    /**
     * 予算対比（年度）。予算・昨年度実績・今期実績・差・達成率を、科目 × 行事ごとに返す。
     * 予算の有無にかかわらず、実績のある科目 × 行事も行に出す（予算 0 として）。
     */
    async report(fiscalYear) {
        const budgets = await this.list(fiscalYear);

        const actualsFor = async (year) => {
            const rows = await ghostBookshelf.knex('social_ledger_entries as e')
                .join('social_ledger_accounts as a', 'a.id', 'e.account_id')
                .select('a.name as category', 'e.event as event')
                .sum('e.amount as total')
                .where('e.fiscal_year', year)
                .where('e.kind', 'expense')
                .groupBy('a.name', 'e.event');
            return rows.map(row => ({...row, total: Number(row.total) || 0}));
        };

        const [previous, current] = await Promise.all([
            actualsFor(fiscalYear - 1),
            actualsFor(fiscalYear)
        ]);

        return buildReportRows(fiscalYear, budgets, previous, current);
    }
});

module.exports = {
    JichitaiBudget: ghostBookshelf.model('JichitaiBudget', JichitaiBudget),
    buildReportRows
};
