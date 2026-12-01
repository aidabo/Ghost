// 自治会の会費（世帯・会員の結び・回・支払い）のモデル。
//
// お金の決まり（計画 5.4）: 下書き（draft）→ 提出（submitted）→ 確定（confirmed）。
// 確定した行は消さず、訂正は **金額が負の取り消しの行**（status: 'reversal'・reversal_of が元の行）。
// 合計は confirmed + reversal の和。班（band_name）は任意（NULL 可。計画 7 章）。
const errors = require('@tryghost/errors');
const ObjectId = require('bson-objectid').default;
const ghostBookshelf = require('./base');

const withId = () => ({id: ObjectId().toHexString()});

const JichitaiHousehold = ghostBookshelf.Model.extend({
    tableName: 'jichitai_households',
    defaults() {
        return withId();
    }
}, {
    permittedAttributes: ['id', 'name', 'created_at', 'updated_at'],

    async list() {
        return await ghostBookshelf.knex('jichitai_households')
            .select('id', 'name', 'created_at', 'updated_at')
            .orderBy('name', 'asc');
    },

    /** 読者面（会員の「自分の世帯」）用。名前だけ。 */
    async findNameById(id) {
        const row = await ghostBookshelf.knex('jichitai_households').select('id', 'name').where('id', id).first();
        return row ? {id: row.id, name: row.name} : null;
    }
});

const JichitaiMemberHousehold = ghostBookshelf.Model.extend({
    tableName: 'jichitai_member_households',
    defaults() {
        return withId();
    }
}, {
    permittedAttributes: ['id', 'member_id', 'household_id', 'created_at', 'updated_at'],

    async findForMember(memberId) {
        return await ghostBookshelf.knex('jichitai_member_households').where('member_id', memberId).first();
    },

    /**
     * 会員を世帯に結ぶ（1 人 1 世帯。既にあれば household_id を替える）。
     * 同じ会員への PUT が同時に来て片方が UNIQUE に当たったときは、update でやり直す（upsert）。
     */
    async setForMember(memberId, householdId) {
        const now = new Date();
        const update = () => ghostBookshelf.knex('jichitai_member_households')
            .where('member_id', memberId)
            .update({household_id: householdId, updated_at: now});
        const existing = await this.findForMember(memberId);
        if (existing) {
            await update();
        } else {
            try {
                await ghostBookshelf.knex('jichitai_member_households').insert({
                    id: ObjectId().toHexString(),
                    member_id: memberId,
                    household_id: householdId,
                    created_at: now,
                    updated_at: now
                });
            } catch (error) {
                const code = String(error?.code || '');
                const message = String(error?.message || '');
                const duplicated = code === 'ER_DUP_ENTRY' || code === 'SQLITE_CONSTRAINT_UNIQUE' || message.includes('UNIQUE constraint failed');
                if (!duplicated) {
                    throw error;
                }
                // 同時に insert された（片方が先に作った）。update で同じ結果にする。
                await update();
            }
        }
        return await this.findForMember(memberId);
    },

    /** 世帯に結ばれている会員の数（世帯を消してよいかの確認）。 */
    async countForHousehold(householdId) {
        const row = await ghostBookshelf.knex('jichitai_member_households')
            .where('household_id', householdId)
            .count({count: '*'})
            .first();
        return Number(row?.count || 0);
    },

    async removeForMember(memberId) {
        return await ghostBookshelf.knex('jichitai_member_households').where('member_id', memberId).del();
    },

    /**
     * 机の一覧（会員全員。結んでいない会員も household_id が null で出る）。
     * **上限（既定 500）で切ったことを分かるように、全員の数（total）も返す**
     * （会員が 500 人を超えるテナントで、後から入った人が机に出ないことに気づけるように）。
     */
    async listWithMembers(limit = 500) {
        const [rows, totalRow] = await Promise.all([
            ghostBookshelf.knex('members as m')
                .leftJoin('jichitai_member_households as mh', 'mh.member_id', 'm.id')
                .leftJoin('jichitai_households as h', 'mh.household_id', 'h.id')
                .select(
                    'm.id as member_id', 'm.name as member_name', 'm.email as member_email',
                    'mh.household_id', 'h.name as household_name'
                )
                .orderBy([{column: 'm.created_at', order: 'asc'}])
                .limit(limit),
            ghostBookshelf.knex('members').count({count: '*'}).first()
        ]);
        return {members: rows, total: Number(totalRow?.count || 0), limit};
    }
});

const JichitaiFeeRound = ghostBookshelf.Model.extend({
    tableName: 'jichitai_fee_rounds',
    defaults() {
        return withId();
    }
}, {
    permittedAttributes: ['id', 'year', 'round', 'name', 'amount', 'due_on', 'created_by', 'created_at', 'updated_at'],

    async list() {
        return await ghostBookshelf.knex('jichitai_fee_rounds')
            .select('id', 'year', 'round', 'name', 'amount', 'due_on', 'created_at', 'updated_at')
            .orderBy([{column: 'year', order: 'desc'}, {column: 'round', order: 'asc'}]);
    }
});

const JichitaiFeePayment = ghostBookshelf.Model.extend({
    tableName: 'jichitai_fee_payments',
    defaults() {
        return {
            ...withId(),
            method: 'cash',
            memo: '',
            status: 'draft',
            created_by_kind: 'staff'
        };
    }
}, {
    permittedAttributes: [
        'id', 'round_id', 'household_id', 'amount', 'method', 'paid_on', 'band_name', 'memo', 'status',
        'reversal_of', 'reversed_at', 'created_by_kind', 'created_by_id',
        'confirmed_by_kind', 'confirmed_by_id', 'confirmed_at', 'created_at', 'updated_at'
    ],

    /** 机の一覧（全回）。世帯名も付ける（画面で id を名前で見せる）。 */
    async listAll() {
        return await ghostBookshelf.knex('jichitai_fee_payments as p')
            .leftJoin('jichitai_households as h', 'p.household_id', 'h.id')
            .select(
                'p.id', 'p.round_id', 'p.household_id', 'h.name as household_name',
                'p.amount', 'p.method', 'p.paid_on', 'p.band_name', 'p.memo', 'p.status',
                'p.reversal_of', 'p.reversed_at',
                'p.created_by_kind', 'p.created_by_id',
                'p.confirmed_by_kind', 'p.confirmed_by_id', 'p.confirmed_at',
                'p.created_at', 'p.updated_at'
            )
            .orderBy([{column: 'p.created_at', order: 'desc'}]);
    },

    /** 世帯の支払い（会員の読者面用。回の名前・年度を付ける）。 */
    async listForHousehold(householdId) {
        return await ghostBookshelf.knex('jichitai_fee_payments as p')
            .join('jichitai_fee_rounds as r', 'p.round_id', 'r.id')
            .select(
                'p.id', 'p.round_id', 'p.amount', 'p.method', 'p.paid_on', 'p.status',
                'p.reversal_of', 'p.reversed_at', 'p.confirmed_at',
                'r.year', 'r.round', 'r.name as round_name', 'r.due_on'
            )
            .where('p.household_id', householdId)
            .andWhere('p.status', 'in', ['confirmed', 'reversal'])
            .orderBy([{column: 'r.year', order: 'desc'}, {column: 'r.round', order: 'asc'}]);
    },

    async findById(id) {
        return await ghostBookshelf.knex('jichitai_fee_payments').where('id', id).first();
    },

    /**
     * 状態を条件付きで変える（読んでから書くまでの競合で二重に変えない）。
     * `fromStatuses` に無い状態だったときは null（呼び手が 409 にする）。
     */
    async updateIfStatus(id, fromStatuses, fields) {
        const updated = await ghostBookshelf.knex('jichitai_fee_payments')
            .where('id', id)
            .whereIn('status', fromStatuses)
            .update(fields);
        if (!updated) {
            return null;
        }
        return await this.findById(id);
    },

    /**
     * 確定した行を取り消す（金額が負の行を足し、元の行に reversed_at を立てる。元の行は confirmed のまま）。
     * 同じ行を 2 回取り消せない（条件付き更新で守る）。
     */
    async reverse(id, {byKind = 'staff', byId = null} = {}) {
        return await ghostBookshelf.knex.transaction(async (trx) => {
            const now = new Date();
            const marked = await trx('jichitai_fee_payments')
                .where('id', id)
                .andWhere('status', 'confirmed')
                .whereNull('reversed_at')
                .update({reversed_at: now, updated_at: now});
            if (!marked) {
                const found = await trx('jichitai_fee_payments').where('id', id).first();
                if (!found) {
                    throw new errors.NotFoundError({message: 'Fee payment not found.'});
                }
                throw new errors.ConflictError({
                    message: found.status !== 'confirmed'
                        ? '確定した行だけ取り消せます。'
                        : 'この行はすでに取り消してあります。'
                });
            }
            const original = await trx('jichitai_fee_payments').where('id', id).first();
            const reversalId = ObjectId().toHexString();
            await trx('jichitai_fee_payments').insert({
                id: reversalId,
                round_id: original.round_id,
                household_id: original.household_id,
                amount: original.amount === null || original.amount === undefined ? null : -Number(original.amount),
                method: original.method,
                paid_on: now,
                band_name: original.band_name || null,
                memo: `取り消し（元の ${original.id}）`,
                status: 'reversal',
                reversal_of: original.id,
                reversed_at: null,
                created_by_kind: byKind,
                created_by_id: byId,
                confirmed_by_kind: byKind,
                confirmed_by_id: byId,
                confirmed_at: now,
                created_at: now,
                updated_at: now
            });
            return await trx('jichitai_fee_payments').where('id', reversalId).first();
        });
    },

    /** 世帯の行が 1 つでもあるか（世帯を消してよいかの確認）。 */
    async countForHousehold(householdId) {
        const row = await ghostBookshelf.knex('jichitai_fee_payments')
            .where('household_id', householdId)
            .count({count: '*'})
            .first();
        return Number(row?.count || 0);
    }
});

module.exports = {
    JichitaiHousehold: ghostBookshelf.model('JichitaiHousehold', JichitaiHousehold),
    JichitaiMemberHousehold: ghostBookshelf.model('JichitaiMemberHousehold', JichitaiMemberHousehold),
    JichitaiFeeRound: ghostBookshelf.model('JichitaiFeeRound', JichitaiFeeRound),
    JichitaiFeePayment: ghostBookshelf.model('JichitaiFeePayment', JichitaiFeePayment)
};
