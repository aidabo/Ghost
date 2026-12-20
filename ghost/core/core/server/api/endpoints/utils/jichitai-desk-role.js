// 自治会の机の口（staff）の役割の確かめ。
//
// `authAdminApi` は「ログインしている」ことだけを見るので、**個人情報（電話・メモ）やお金（会費）を
// 扱う口は役割で絞る**（Author・Contributor は不可）。会長・会計などの役職では絞らない
// （計画 7 章: 役職は権限に使わない。誰がやったかは行の created_by に残す）。
// Admin API キー（integration）で呼ぶと `req.user` が無いので 403 になる（staff セッション専用）。
const errors = require('@tryghost/errors');
const models = require('../../../models');

const DESK_ROLES = ['Owner', 'Administrator', 'Super Editor', 'Editor'];

/**
 * 役割を確かめる middleware。ログインしていない・役割が足りないときは 403。
 * 確かめられないときは 500（通さない）。
 */
async function requireDeskRole(req, res, next) {
    try {
        if (!req.user?.id) {
            throw new errors.NoPermissionError({message: 'Authorization failed'});
        }
        const user = await models.User.findOne({id: req.user.id}, {withRelated: ['roles']});
        const roles = user ? user.related('roles').map(role => role.get('name')) : [];
        if (!roles.some(name => DESK_ROLES.includes(name))) {
            throw new errors.NoPermissionError({message: 'Authorization failed'});
        }
        next();
    } catch (error) {
        next(error);
    }
}

module.exports = {requireDeskRole, DESK_ROLES};
