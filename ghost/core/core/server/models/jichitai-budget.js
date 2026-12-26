// 自治会の予算（行事別）のモデル（docs/planning/jichitai-budget-cleaning-plan.md）。
//
// - 予算は **年度 × 科目 × 行事** で 1 行。event の '' は通年（NULL にしない: 一意を DB で守るため）
// - kind: 支出（expense・既定）か収入（income）。1 つの科目はどちらか一方（一意は年度 × 科目 × 行事のまま）
// - 実績は持たない。`social_ledger_entries` を `social_ledger_accounts` の科目名と kind で
//   まとめて数える（二重に持たない）
// - 前年度から写す（写す先に 1 行でもあれば 409。2 回押して倍になるのを防ぐ）
const errors = require('@tryghost/errors');
const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

const withId = () => ({id: ObjectId().toHexString()});
const kindOf = value => (value === 'income' ? 'income' : 'expense');

/**
 * 予算・昨年度実績・今期実績を、科目 × 行事の行にまとめる（純粋関数。試験しやすいように分ける）。
 * 予算の無い（実績だけの）行も出す。予算が 0 の行は達成率 null（0 で割らない）。
 * @param {number} fiscalYear
 * @param {Array<{category: string, event: string, amount: number}>} budgets
 * @param {Array<{category: string, event: string|null, total: number}>} previous
 * @param {Array<{category: string, event: string|null, total: number}>} current
 */
function buildRowsOf(kind, budgets, previous, current) {
    const keyOf = (category, event) => `${category}\u0000${event || ''}`;
    const rows = new Map();

    const ensure = (category, event) => {
        const key = keyOf(category, event);
        if (!rows.has(key)) {
            rows.set(key, {category, event: event || '', budget: 0, previous: 0, current: 0});
        }
        return rows.get(key);
    };

    const mine = row => kindOf(row.kind) === kind;
    for (const budget of budgets.filter(mine)) {
        ensure(budget.category, budget.event).budget = Number(budget.amount) || 0;
    }
    for (const row of previous.filter(mine)) {
        ensure(row.category, row.event).previous = row.total;
    }
    for (const row of current.filter(mine)) {
        ensure(row.category, row.event).current = row.total;
    }

    return [...rows.values()]
        .map(row => ({
            ...row,
            diff: row.current - row.budget,
            // 予算が 0 のときは達成率を出さない（0 で割らない）
            rate: row.budget > 0 ? row.current / row.budget : null
        }))
        .sort((a, b) => a.category.localeCompare(b.category, 'ja') || a.event.localeCompare(b.event, 'ja'));
}

/**
 * 予算対比と決算の数（純粋関数）。
 * - rows: **支出**の科目 × 行事（これまでと同じ形・同じ中身。今の画面と Excel はこれを使う）
 * - income_rows: **収入**の科目 × 行事（決算報告の収入の部）
 * - summary: 前年度繰越金（年度の opening_balance。年度の行が無ければ null）・収入・支出の合計・次年度繰越金。
 *   収入・支出は**科目の無い行も含めた**出納帳の合計（totals）。科目ごとの行の合計と違えば、その差が科目の無い行の額。
 * 予算と実績の行（budgets・previous・current）は kind を持つ（無ければ支出。古い呼び手のため）。
 * @param {number} fiscalYear
 * @param {Array<{kind?: string, category: string, event: string, amount: number}>} budgets
 * @param {Array<{kind?: string, category: string, event: string|null, total: number}>} previous
 * @param {Array<{kind?: string, category: string, event: string|null, total: number}>} current
 * @param {{opening?: number|null, income?: number, expense?: number}} [totals]
 */
function buildReportRows(fiscalYear, budgets, previous, current, totals = {}) {
    const rows = buildRowsOf('expense', budgets, previous, current);
    const incomeRows = buildRowsOf('income', budgets, previous, current);
    const sum = (list, key) => list.reduce((total, row) => total + (Number(row[key]) || 0), 0);
    const opening = totals.opening === null || totals.opening === undefined ? null : Number(totals.opening) || 0;
    const income = totals.income === undefined ? sum(incomeRows, 'current') : Number(totals.income) || 0;
    const expense = totals.expense === undefined ? sum(rows, 'current') : Number(totals.expense) || 0;
    return {
        fiscal_year: fiscalYear,
        rows,
        income_rows: incomeRows,
        summary: {
            opening,
            budget_income: sum(incomeRows, 'budget'),
            budget_expense: sum(rows, 'budget'),
            income,
            expense,
            // 次年度繰越金 = 前年度繰越金 + 収入 − 支出（前年度繰越金が分からなければ null）
            closing: opening === null ? null : opening + income - expense
        }
    };
}

const JichitaiBudget = ghostBookshelf.Model.extend({
    tableName: 'jichitai_budgets',
    defaults() {
        return {...withId(), kind: 'expense', event: '', amount: 0, note: ''};
    }
}, {
    permittedAttributes: [
        'id', 'fiscal_year', 'kind', 'category', 'event', 'amount', 'note', 'created_by', 'created_at', 'updated_at'
    ],

    /** 机の一覧（年度の行を科目・行事の順で）。 */
    async list(fiscalYear) {
        return await ghostBookshelf.knex('jichitai_budgets')
            .select('id', 'fiscal_year', 'kind', 'category', 'event', 'amount', 'note')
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
            .select('kind', 'category', 'event', 'amount', 'note')
            .where('fiscal_year', fromYear);
        if (rows.length === 0) {
            return 0;
        }
        const now = new Date();
        await ghostBookshelf.knex('jichitai_budgets').insert(rows.map(row => ({
            id: ObjectId().toHexString(),
            fiscal_year: toYear,
            kind: kindOf(row.kind),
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
                .select('e.kind as kind', 'a.name as category', 'e.event as event')
                .sum('e.amount as total')
                .where('e.fiscal_year', year)
                .whereIn('e.kind', ['expense', 'income'])
                .groupBy('e.kind', 'a.name', 'e.event');
            return rows.map(row => ({...row, total: Number(row.total) || 0}));
        };
        // 決算の合計は科目の無い行も含めて数える（科目を消した行も出納帳の残高には入っている）
        const totalsFor = async (year) => {
            const rows = await ghostBookshelf.knex('social_ledger_entries')
                .select('kind')
                .sum('amount as total')
                .where('fiscal_year', year)
                .groupBy('kind');
            const of = kind => Number(rows.find(row => row.kind === kind)?.total) || 0;
            const yearRow = await ghostBookshelf.knex('social_ledger_fiscal_years').where('fiscal_year', year).first();
            return {
                opening: yearRow ? Number(yearRow.opening_balance) || 0 : null,
                income: of('income'),
                expense: of('expense')
            };
        };

        const [previous, current, totals] = await Promise.all([
            actualsFor(fiscalYear - 1),
            actualsFor(fiscalYear),
            totalsFor(fiscalYear)
        ]);

        return buildReportRows(fiscalYear, budgets, previous, current, totals);
    }
});

module.exports = {
    JichitaiBudget: ghostBookshelf.model('JichitaiBudget', JichitaiBudget),
    buildReportRows
};
