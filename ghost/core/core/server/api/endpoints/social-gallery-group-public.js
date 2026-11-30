/* eslint-disable ghost/ghost-custom/max-api-complexity */
const errors = require('@tryghost/errors');
const db = require('../../data/db');

// 行事の写真（読者面の公開の口）。
//
// 自治会の読者面は、行事の Post に付けた内部タグ `#写真グループ:<id>` から
// グループの id を引き、そのグループの写真を**ログインなしで**読む。
// グループ名は改名できて鍵にできないので、**id だけ**を受ける
// （docs/planning/jichitai-tenant-plan.md 5.1）。
//
// 返すのは許可した列だけ（URL・サムネイル・名前・created_at）。
// 上げた人の id・メール・置き場所（storage_key）は返さない。
// グループが `type='public'` かつ `status='active'` のときだけ返し、他は 404。
// 注意: Content API は応答をキャッシュするので、グループを非公開に変えても
// キャッシュの寿命（config の maxAge）の間は返り続けることがある。

const ID_RE = /^[0-9a-f]{24}$/i;
const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 60;

const parseLimit = value => Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(value)) || DEFAULT_LIMIT));
const parsePage = value => Math.max(1, Math.floor(Number(value)) || 1);

const findPublicGroup = async (groupId) => db.knex('social_groups')
    .where('id', groupId)
    .andWhere('type', 'public')
    .andWhere('status', 'active')
    .first('id', 'group_name');

// 読者面の「行事の写真」なので **画像だけ**。動画・音声・PDF はここから出さない。
// 画像以外も扱うことになったら、`type` オプションを受けて**既定は image** のままにする
// （ここを増やすと、写真のつもりのグループから他のファイルが匿名で外に出る）。
// 同じグループ id でも、持ち主が user の行（個人の gallery）は返さない。
const buildGalleryQuery = groupId => db.knex('social_media_assets as sma')
    .where('sma.owner_scope', 'group')
    .andWhere('sma.group_id', groupId)
    .andWhere('sma.asset_type', 'image');

const serializeAsset = row => ({
    id: row.id,
    url: row.url,
    thumbnail_url: row.thumbnail_url || null,
    name: row.display_name || row.original_filename || null,
    created_at: row.created_at || null
});

/** @type {import('@tryghost/api-framework').Controller} */
module.exports = {
    docName: 'socialgallerypublic',

    groupGallery: {
        headers: {cacheInvalidate: false},
        options: ['limit', 'page'],
        data: ['id'],
        permissions: true,
        async query(frame) {
            const groupId = String(frame.data.id || '').trim();
            // 形の違う id は「無い」と同じ 404（実在するかの探り取りをさせない）
            if (!ID_RE.test(groupId)) {
                throw new errors.NotFoundError({message: 'Group not found.'});
            }
            const group = await findPublicGroup(groupId);
            if (!group) {
                throw new errors.NotFoundError({message: 'Group not found.'});
            }

            const limit = parseLimit(frame.options.limit);
            const page = parsePage(frame.options.page);
            const base = buildGalleryQuery(groupId);
            const countRow = await base.clone().clearSelect().clearOrder().countDistinct({total: 'sma.id'}).first();
            const rows = await base
                .select(
                    'sma.id',
                    db.knex.raw('sma.storage_url as url'),
                    'sma.thumbnail_url',
                    'sma.display_name',
                    'sma.original_filename',
                    'sma.created_at'
                )
                .orderBy('sma.created_at', 'desc')
                .orderBy('sma.id', 'desc')
                .limit(limit)
                .offset((page - 1) * limit);

            const total = Number(countRow?.total || 0);
            const pages = Math.ceil(total / limit);
            return {
                data: rows.map(serializeAsset),
                meta: {
                    pagination: {
                        page,
                        limit,
                        pages,
                        total,
                        next: page < pages ? page + 1 : null,
                        prev: page > 1 ? page - 1 : null
                    },
                    group_id: group.id
                }
            };
        }
    }
};
