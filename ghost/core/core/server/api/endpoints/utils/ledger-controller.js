/* eslint-disable ghost/ghost-custom/max-api-complexity -- 1 行を受け取る前に、領収書・科目・年度を確かめる（複雑さは意図どおり） */
const errors = require('@tryghost/errors');
const ObjectId = require('bson-objectid').default;
const models = require('../../../models');
const {isEditorOrAbove} = require('./staff-scope');

// 全テナント共通の出納帳の口。表の名前と docName だけを呼び出し側が決める。
module.exports = function createLedgerController({tables, docName}) {
    // 自治会の出納帳の口。計画: receipts-common-plan 10.16（段階 5a）。
    // - 確定した領収書（social_receipts）を 1 枚ずつ受け取る。receipt_id の一意で二重を防ぐ
    //   （2 回目は 200 で同じ行を返す。created は host が 200/201 を決める印）。
    // - 領収書から渡すときの金額は確定額（税込）だけ。画面からは受け取らない
    // - 年度は entry_date と jichitai_fiscal_years.start_month（既定 4 月）で決める。
    //   科目は同じ年度のものだけを使える
    // - 領収書から渡すときの kind は領収書の direction（入金伝票は income・既定は expense）
    // - 手で入れる行（manual）だけ kind（expense / income）と金額を受け取る
    // - staff（Editor 以上）のセッションだけ。会員・ゲストは触れない

    const ENTRY_TABLE = tables.entries;
    const ACCOUNT_TABLE = tables.accounts;
    const FISCAL_YEAR_TABLE = tables.years;
    const RECEIPT_TABLE = 'social_receipts';
    const DEFAULT_START_MONTH = 4;
    const MAX_AMOUNT = 1000000000;
    const KINDS = new Set(['expense', 'income']);

    const message = {
        userRequired: 'No login user authentication.',
        editorRequired: 'You are not allowed to use the jichitai ledger (Editor or above).',
        notFound: 'Ledger entry not found.',
        receiptRequired: 'receipt_id must be a 24-character id.',
        receiptNotFound: 'Receipt not found.',
        receiptNotConfirmed: 'Only a confirmed receipt can be handed off to the ledger.',
        receiptAmountMissing: 'The receipt has no amount.',
        accountNotFound: 'Ledger account not found.',
        accountYearMismatch: 'The account belongs to a different fiscal year.',
        amountRequired: 'amount is required.',
        amountInvalid: 'amount must be a non-negative integer.',
        kindInvalid: 'kind must be expense or income.',
        entryDateRequired: 'entry_date is required (YYYY-MM-DD).',
        fiscalYearInvalid: 'fiscal_year must be an integer between 2000 and 2100.',
        startMonthInvalid: 'start_month must be 1..12.',
        openingBalanceInvalid: `opening_balance must be an integer within ±${MAX_AMOUNT}.`,
        entryDateBeforeYears: 'entry_date is before the configured fiscal years.'
    };

    const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
    // 日本時間の今日（UTC の 0〜9 時に前日にならない）
    const today = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Tokyo'}).format(new Date());

    const currentUserId = frame => frame.options?.context?.user || null;

    /** staff（Editor 以上）だけ。開いていない役割は 403。 */
    const requireEditor = async (frame) => {
        const userId = currentUserId(frame);
        if (!userId) {
            throw new errors.NoPermissionError({message: message.userRequired});
        }
        if (!(await isEditorOrAbove(userId))) {
            throw new errors.NoPermissionError({message: message.editorRequired});
        }
        return userId;
    };

    // 年度は 2000〜2100 だけ。範囲外は 422（browse でも空の一覧ではなく断る）。
    const parseFiscalYear = (value) => {
        const year = Number(value);
        if (!Number.isInteger(year) || year < 2000 || year > 2100) {
            throw new errors.ValidationError({message: message.fiscalYearInvalid});
        }
        return year;
    };

    const isDay = (value) => {
        const text = String(value || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
            return false;
        }
        const [year, month, day] = text.split('-').map(Number);
        const date = new Date(Date.UTC(year, month - 1, day));
        return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
    };
    const isId = value => /^[0-9a-f]{24}$/i.test(String(value || ''));

    const textOrNull = (value, max, field) => {
        if (value === null || value === undefined) {
            return null;
        }
        const text = String(value).trim();
        if (text.length > max) {
            throw new errors.ValidationError({message: `${field} is too long.`});
        }
        return text || null;
    };

    const startMonthOf = (value) => {
        const month = Number(value);
        return Number.isInteger(month) && month >= 1 && month <= 12 ? month : DEFAULT_START_MONTH;
    };

    // 年度の導出: start_month が 4 なら 4 月〜翌 3 月が同じ年度。
    const deriveFiscalYear = (day, startMonth = DEFAULT_START_MONTH) => {
        const [year, month] = String(day).split('-').map(Number);
        return month >= startMonthOf(startMonth) ? year : year - 1;
    };

    // 年度の決まりを引く。分かれ方は 4 通り:
    // 1. 当てはまる年度の行がある → その年度
    // 2. 複数の年度に当てはまる（開始月が年度ごとに違う） → fiscal_year の大きい方（新しい年度）
    // 3. どの年度にも当てはまらない → 日付より前で**いちばん近い年度**の開始月
    // 4. 設定したどの年度より前 → 422（entryDateBeforeYears）。年度の行が 1 つも無ければ既定の 4 月。
    const fiscalYearFor = async (day) => {
        const rows = await models.Base.knex(FISCAL_YEAR_TABLE)
            .select('fiscal_year', 'start_month', 'opening_balance')
            .orderBy('fiscal_year', 'desc');
        for (const row of rows) {
            if (deriveFiscalYear(day, row.start_month) === Number(row.fiscal_year)) {
                return {
                    fiscal_year: Number(row.fiscal_year),
                    start_month: startMonthOf(row.start_month),
                    opening_balance: Number(row.opening_balance || 0)
                };
            }
        }
        // 年度の設定はあるが、どの年度にも当てはまらない（設定の範囲外）。
        // 日付より前で**いちばん近い年度**の開始月で導出する（未来の年度の設定に引っぱられない）。
        // 設定したどの年度より前の日付は、年度を決められないので 422。
        const dayDate = new Date(`${day}T00:00:00Z`);
        for (const row of rows) {
            const start = new Date(Date.UTC(Number(row.fiscal_year), startMonthOf(row.start_month) - 1, 1));
            if (start <= dayDate) {
                return {
                    fiscal_year: deriveFiscalYear(day, row.start_month),
                    start_month: startMonthOf(row.start_month),
                    opening_balance: 0
                };
            }
        }
        if (rows.length > 0) {
            throw new errors.ValidationError({message: message.entryDateBeforeYears});
        }
        return {fiscal_year: deriveFiscalYear(day), start_month: DEFAULT_START_MONTH, opening_balance: 0};
    };

    const formatEntry = row => ({
        id: row.id,
        fiscal_year: Number(row.fiscal_year),
        entry_date: row.entry_date,
        kind: row.kind,
        account_id: row.account_id || null,
        event: row.event || null,
        amount: Number(row.amount),
        memo: row.memo || null,
        receipt_id: row.receipt_id || null,
        source: row.source,
        created_by: row.created_by || null,
        updated_by: row.updated_by,
        created_at: row.created_at,
        updated_at: row.updated_at
    });

    const browseFiscalContextFor = async (requestedYear) => {
        const knex = models.Base.knex;
        const exact = await knex(FISCAL_YEAR_TABLE).where({fiscal_year: requestedYear}).first();
        if (exact) {
            return {
                fiscal_year: requestedYear,
                start_month: startMonthOf(exact.start_month),
                opening_balance: Number(exact.opening_balance || 0)
            };
        }
        const previous = await knex(FISCAL_YEAR_TABLE)
            .where('fiscal_year', '<=', requestedYear)
            .orderBy('fiscal_year', 'desc')
            .first();
        return {
            fiscal_year: requestedYear,
            start_month: startMonthOf(previous?.start_month),
            opening_balance: 0
        };
    };

    const formatFiscalYear = row => ({
        id: row.id,
        fiscal_year: Number(row.fiscal_year),
        start_month: Number(row.start_month),
        opening_balance: Number(row.opening_balance),
        created_at: row.created_at,
        updated_at: row.updated_at
    });

    const formatAccount = row => ({
        id: row.id,
        name: row.name,
        fiscal_year: Number(row.fiscal_year),
        sort_order: Number(row.sort_order),
        created_at: row.created_at,
        updated_at: row.updated_at
    });

    const findEntryById = async (id) => {
        if (!isId(id)) {
            return null;
        }
        return models.Base.knex(ENTRY_TABLE).where({id}).first();
    };

    /** 科目を引き、年度が同じかを確かめる（違えば 422）。 */
    const requireAccount = async (accountId, fiscalYear) => {
        if (!isId(accountId)) {
            throw new errors.ValidationError({message: message.accountNotFound});
        }
        const account = await models.Base.knex(ACCOUNT_TABLE).where({id: String(accountId)}).first();
        if (!account) {
            throw new errors.ValidationError({message: message.accountNotFound});
        }
        if (Number(account.fiscal_year) !== Number(fiscalYear)) {
            throw new errors.ValidationError({message: message.accountYearMismatch});
        }
        return account;
    };

    /** @type {import('@tryghost/api-framework').Controller} */
    // 本文のキーは新口が socialledger、旧口が jichitailedger（移行の間は両方をこの 1 か所で受ける）。
    const getPayload = (frame) => {
        const data = frame.data || {};
        const wrapped = data.socialledger?.[0] || data.jichitailedger?.[0];
        if (wrapped && typeof wrapped === 'object') {
            return wrapped;
        }
        return data.socialledger || data.jichitailedger ? {} : data;
    };

    const controller = {
        docName,

        browse: {
            headers: {cacheInvalidate: false},
            options: ['fiscal_year', 'limit', 'offset'],
            permissions: false,
            async query(frame) {
                await requireEditor(frame);
                const knex = models.Base.knex;

                const rawYear = frame.options?.fiscal_year;
                let fiscalContext;
                if (rawYear === undefined || rawYear === null || rawYear === '') {
                    fiscalContext = await fiscalYearFor(today());
                } else {
                    const requestedYear = parseFiscalYear(rawYear);
                    fiscalContext = await browseFiscalContextFor(requestedYear);
                }
                const fiscalYear = fiscalContext.fiscal_year;

                const parsedLimit = Number.parseInt(frame.options?.limit, 10);
                const limit = Number.isNaN(parsedLimit) || parsedLimit <= 0 ? 100 : Math.min(parsedLimit, 500);
                const parsedOffset = Number.parseInt(frame.options?.offset, 10);
                const offset = Number.isNaN(parsedOffset) || parsedOffset <= 0 ? 0 : Math.min(parsedOffset, 1000000);

                // 並びは一意に決める（entry_date・created_at は同点になり得るので id を最後に足す。
                // 同点のままだと LIMIT/OFFSET のページ境界で行が重複・欠落する）
                const rows = await knex(ENTRY_TABLE)
                    .where({fiscal_year: fiscalYear})
                    .orderBy('entry_date', 'desc')
                    .orderBy('created_at', 'desc')
                    .orderBy('id', 'desc')
                    .limit(limit)
                    .offset(offset);

                // offset は 0 以下・数字でない値を 0 に丸める（limit と同じ。400 では断らない）
                const total = Number((await knex(ENTRY_TABLE).where({fiscal_year: fiscalYear}).count({count: '*'}).first())?.count) || 0;
                return {
                    data: rows.map(formatEntry),
                    meta: {
                        count: rows.length,
                        total,
                        limit,
                        offset,
                        fiscal_year: fiscalYear,
                        start_month: fiscalContext.start_month,
                        opening_balance: fiscalContext.opening_balance
                    }
                };
            }
        },

        accounts: {
            headers: {cacheInvalidate: false},
            options: ['fiscal_year'],
            permissions: false,
            async query(frame) {
                await requireEditor(frame);
                const query = models.Base.knex(ACCOUNT_TABLE);

                const rawYear = frame.options?.fiscal_year;
                if (rawYear !== undefined && rawYear !== null && rawYear !== '') {
                    const fiscalYear = parseFiscalYear(rawYear);
                    query.where({fiscal_year: fiscalYear});
                }

                const rows = await query.orderBy('sort_order', 'asc').orderBy('name', 'asc');
                return {data: rows.map(formatAccount)};
            }
        },

        // 科目を作る（5a で受け渡しを試せるように。資料の 22 科目の初期投入は 5b で行う）
        addAccount: {
            statusCode: 201,
            headers: {cacheInvalidate: false},
            options: [],
            permissions: false,
            async query(frame) {
                await requireEditor(frame);
                const payload = getPayload(frame);
                const name = String(payload.name || '').trim();
                if (!name || name.length > 100) {
                    throw new errors.ValidationError({message: 'name is required.'});
                }
                const fiscalYear = parseFiscalYear(payload.fiscal_year);
                const parsedOrder = Number(payload.sort_order);
                const sortOrder = Number.isInteger(parsedOrder) ? parsedOrder : 0;
                const knex = models.Base.knex;
                const existing = await knex(ACCOUNT_TABLE).where({name, fiscal_year: fiscalYear}).first();
                if (existing) {
                    return {...formatAccount(existing), created: false};
                }
                const id = ObjectId().toHexString();
                const now = nowSql();
                try {
                    await knex(ACCOUNT_TABLE).insert({
                        id,
                        name,
                        fiscal_year: fiscalYear,
                        sort_order: sortOrder,
                        created_at: now,
                        updated_at: now
                    });
                } catch (insertError) {
                    const raced = await knex(ACCOUNT_TABLE).where({name, fiscal_year: fiscalYear}).first();
                    if (raced) {
                        return {...formatAccount(raced), created: false};
                    }
                    throw insertError;
                }
                const saved = await knex(ACCOUNT_TABLE).where({id}).first();
                return {...formatAccount(saved), created: true};
            }
        },

        // 年度（開始残高・開始月）。出納帳の前月繰越に使う
        years: {
            headers: {cacheInvalidate: false},
            options: [],
            permissions: false,
            async query(frame) {
                await requireEditor(frame);
                const rows = await models.Base.knex(FISCAL_YEAR_TABLE)
                    .orderBy('fiscal_year', 'desc');
                return {data: rows.map(formatFiscalYear)};
            }
        },

        addYear: {
            statusCode: 201,
            headers: {cacheInvalidate: false},
            options: [],
            permissions: false,
            async query(frame) {
                await requireEditor(frame);
                const payload = getPayload(frame);
                const fiscalYear = parseFiscalYear(payload.fiscal_year);
                const rawStartMonth = payload.start_month;
                const hasStartMonth = rawStartMonth !== undefined && rawStartMonth !== null && rawStartMonth !== '';
                const parsedStartMonth = Number(rawStartMonth);
                if (hasStartMonth && (!Number.isInteger(parsedStartMonth) || parsedStartMonth < 1 || parsedStartMonth > 12)) {
                    throw new errors.ValidationError({message: message.startMonthInvalid});
                }
                const startMonth = hasStartMonth ? parsedStartMonth : DEFAULT_START_MONTH;
                const rawOpening = payload.opening_balance;
                const hasOpeningBalance = rawOpening !== undefined && rawOpening !== null && rawOpening !== '';
                const openingBalance = hasOpeningBalance ? Number(rawOpening) : 0;
                if (hasOpeningBalance && (!Number.isInteger(openingBalance) || Math.abs(openingBalance) > MAX_AMOUNT)) {
                    throw new errors.ValidationError({message: message.openingBalanceInvalid});
                }
                const knex = models.Base.knex;
                const now = nowSql();
                const existing = await knex(FISCAL_YEAR_TABLE).where({fiscal_year: fiscalYear}).first();
                if (existing) {
                    // 既にある年度は、**渡された欄だけ**直す（開始残高だけ・開始月だけの更新で
                    // もう片方を既定値に戻さない）
                    if (!hasStartMonth && !hasOpeningBalance) {
                        // 何も渡されていない: updated_at だけ書き換えず、そのまま返す
                        return {...formatFiscalYear(existing), created: false};
                    }
                    const update = {updated_at: now};
                    if (hasStartMonth) {
                        update.start_month = startMonth;
                    }
                    if (hasOpeningBalance) {
                        update.opening_balance = openingBalance;
                    }
                    await knex(FISCAL_YEAR_TABLE).where({id: existing.id}).update(update);
                    return {...formatFiscalYear(await knex(FISCAL_YEAR_TABLE).where({id: existing.id}).first()), created: false};
                }
                const id = ObjectId().toHexString();
                try {
                    await knex(FISCAL_YEAR_TABLE).insert({
                        id,
                        fiscal_year: fiscalYear,
                        start_month: startMonth,
                        opening_balance: openingBalance,
                        created_at: now,
                        updated_at: now
                    });
                } catch (insertError) {
                    const raced = await knex(FISCAL_YEAR_TABLE).where({fiscal_year: fiscalYear}).first();
                    if (raced) {
                        return {...formatFiscalYear(raced), created: false};
                    }
                    throw insertError;
                }
                return {...formatFiscalYear(await knex(FISCAL_YEAR_TABLE).where({id}).first()), created: true};
            }
        },

        read: {
            headers: {cacheInvalidate: false},
            options: ['id'],
            permissions: false,
            async query(frame) {
                await requireEditor(frame);
                const row = await findEntryById(frame.options.id);
                if (!row) {
                    throw new errors.NotFoundError({message: message.notFound});
                }
                return formatEntry(row);
            }
        },

        add: {
            statusCode: 201,
            headers: {cacheInvalidate: false},
            options: [],
            data: ['account_id', 'event', 'entry_date', 'receipt_id', 'memo', 'amount', 'kind'],
            permissions: false,
            async query(frame) {
                const userId = await requireEditor(frame);
                const knex = models.Base.knex;
                const payload = getPayload(frame);

                const accountId = payload.account_id === null || payload.account_id === undefined
                    ? ''
                    : String(payload.account_id).trim();
                const event = textOrNull(payload.event, 100, 'event');
                const memo = textOrNull(payload.memo, 500, 'memo');
                const receiptId = payload.receipt_id === null || payload.receipt_id === undefined || payload.receipt_id === ''
                    ? null
                    : String(payload.receipt_id).trim();

                let entryDate;
                let kind;
                let amount;
                let source;

                if (receiptId) {
                    // 領収書から渡す: 金額は確定額だけ（画面からは受け取らない）。
                    if (!isId(receiptId)) {
                        throw new errors.ValidationError({message: message.receiptRequired});
                    }
                    const receipt = await knex(RECEIPT_TABLE).where({id: receiptId}).first();
                    if (!receipt) {
                        throw new errors.ValidationError({message: message.receiptNotFound});
                    }
                    if (receipt.status !== 'confirmed') {
                        throw new errors.ValidationError({message: message.receiptNotConfirmed});
                    }
                    if (receipt.amount === null || receipt.amount === undefined) {
                        throw new errors.ValidationError({message: message.receiptAmountMissing});
                    }
                    // 同じ領収書を渡し直したら既存の行（増やさない・409 にしない）。
                    const existing = await knex(ENTRY_TABLE).where({receipt_id: receiptId}).first();
                    if (existing) {
                        return {...formatEntry(existing), created: false};
                    }
                    entryDate = isDay(receipt.doc_date) ? receipt.doc_date : today();
                    // 領収書の向き（出金・入金）。古い行・不明は出金
                    kind = receipt.direction === 'income' ? 'income' : 'expense';
                    amount = Number(receipt.amount);
                    source = 'receipt';
                } else {
                    // 手で入れる行。
                    if (!isDay(payload.entry_date)) {
                        throw new errors.ValidationError({message: message.entryDateRequired});
                    }
                    entryDate = String(payload.entry_date);
                    kind = String(payload.kind || '').trim();
                    if (!KINDS.has(kind)) {
                        throw new errors.ValidationError({message: message.kindInvalid});
                    }
                    const parsedAmount = Number(payload.amount);
                    if (payload.amount === null || payload.amount === undefined || payload.amount === ''
                        || !Number.isInteger(parsedAmount) || parsedAmount < 0 || parsedAmount > MAX_AMOUNT) {
                        throw new errors.ValidationError({
                            message: payload.amount === null || payload.amount === undefined
                                ? message.amountRequired
                                : message.amountInvalid
                        });
                    }
                    amount = parsedAmount;
                    source = 'manual';
                }

                const fiscalYear = (await fiscalYearFor(entryDate)).fiscal_year;
                await requireAccount(accountId, fiscalYear);

                const id = ObjectId().toHexString();
                const now = nowSql();
                try {
                    await knex(ENTRY_TABLE).insert({
                        id,
                        fiscal_year: fiscalYear,
                        entry_date: entryDate,
                        kind,
                        account_id: accountId,
                        event,
                        amount,
                        memo,
                        receipt_id: receiptId,
                        source,
                        created_by: userId,
                        updated_by: userId,
                        created_at: now,
                        updated_at: now
                    });
                } catch (insertError) {
                    // 同時の 2 本: 片方が receipt_id の一意制約で失敗する。読み直して既存を返す。
                    if (receiptId) {
                        const raced = await knex(ENTRY_TABLE).where({receipt_id: receiptId}).first();
                        if (raced) {
                            return {...formatEntry(raced), created: false};
                        }
                    }
                    throw insertError;
                }

                const saved = await knex(ENTRY_TABLE).where({id}).first();
                return {...formatEntry(saved), created: true};
            }
        }
    };

    return controller;
};