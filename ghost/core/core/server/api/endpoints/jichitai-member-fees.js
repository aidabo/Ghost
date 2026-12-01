// 会員の「自分の世帯の会費」の口（会員セッションのみ）。
//
// 返すのは**自分の世帯**の確定した行（confirmed＋reversal）と、回の一覧だけ。
// ほかの世帯・ほかの会員の情報は返さない。世帯に結ばれていなければ household: null。
// 呼び出し: `GET /members/api/jichitai/fees`（Cookie＝会員セッションが必須）。
// 設計: docs/planning/jichitai-tenant-plan.md 4.1（会員向け）・5.3・5.5。
const errors = require('@tryghost/errors');
const logging = require('@tryghost/logging');
const models = require('../../models');
const membersService = require('../../services/members');

const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;

async function getMember(req, res) {
    try {
        const member = await membersService.ssr.getMemberDataFromSession(req, res);
        if (!member?.id || !OBJECT_ID_RE.test(String(member.id))) {
            throw new errors.NoPermissionError({message: 'Member session is required.'});
        }
        return member;
    } catch (error) {
        // この口の約束は「ログインが必要なら 403」
        if (error?.statusCode === 400 && String(error?.message || '').includes('ghost-members-ssr')) {
            throw new errors.NoPermissionError({message: 'Member session is required.'});
        }
        throw error;
    }
}

async function mine(req, res) {
    try {
        const member = await getMember(req, res);
        const link = await models.JichitaiMemberHousehold.findForMember(member.id);
        if (!link) {
            return res.json({household: null, rounds: [], payments: []});
        }
        const household = await models.JichitaiHousehold.findNameById(link.household_id);
        if (!household) {
            // 世帯が消えた（結びは残っている）。結び直してもらうまで「まだ」として返す。
            return res.json({household: null, rounds: [], payments: []});
        }
        const [rounds, payments] = await Promise.all([
            models.JichitaiFeeRound.list(),
            models.JichitaiFeePayment.listForHousehold(household.id)
        ]);
        res.json({household, rounds, payments});
    } catch (error) {
        const status = error?.statusCode || 500;
        if (status >= 500) {
            logging.error(error);
            return res.status(500).json({errors: [{message: 'Failed to read jichitai member fees.'}]});
        }
        res.status(status).json({errors: [{message: error?.message || 'Failed to read jichitai member fees.'}]});
    }
}

module.exports = {mine};
