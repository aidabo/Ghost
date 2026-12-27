/* eslint-disable ghost/ghost-custom/max-api-complexity */
const errors = require('@tryghost/errors');
const db = require('../../data/db');
const {wherePubliclyReadablePost} = require('./utils/public-post');

// 行事の写真（読者面の公開の口）。
//
// 自治会の読者面は、行事の Post に付けた内部タグ `#写真グループ:<id>` から
// グループの id を引き、そのグループの写真を**ログインなしで**読む。
// グループ名は改名できて鍵にできないので、**id だけ**を受ける
// （docs/planning/jichikai-tenant-plan.md 5.1）。
//
// 返すのは許可した列だけ（URL・サムネイル・名前・created_at）。
// 上げた人の id・メール・置き場所（storage_key）は返さない。
// グループが `type='public'` かつ `status='active'` のときだけ返し、他は 404。
//
// 共有前の写真は返さない。返すのは次のどちらかに当てはまる画像だけ:
// - このグループの公開済み Post（status='published'・visibility='public'・public_post=true）に
//   添付され、post_media に載っている画像（simple screen・/panel・/editor のグループ記事）
// - このグループが行事の写真グループ（`#写真グループ:<group_id>`）として、公開済み Post に
//   付いている場合のそのグループの画像（行事の写真は Post 本文に埋め込まず、タグでグループを
//   結ぶ。docs/planning/jichikai-tenant-plan.md 5.1）。タグを付けられるのはそのグループに
//   書ける人だけ（models/tag.js の assertPhotoGroupTagsAccess）。タグの付いた Post が公開されて
//   いる間は、後からそのグループに上げた画像も共有済みとして返る（行事ごとに専用グループを作る運用）
// 下書き・会員限定・unpublish、まだ Post に添付していない画像は読者面に出さない。
//
// 注意: Content API は応答をキャッシュするので、グループを非公開に変えても
// キャッシュの寿命（config の maxAge）の間は返り続けることがある。

const ID_RE = /^[0-9a-f]{24}$/i;
const PHOTO_GROUP_TAG_RE = /^#写真グループ[:：]\s*([0-9a-f]{24})$/i;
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
//
// 公開済みの公開 Post の条件は post-media-public.js と同じ（utils/public-post.js の共通の判定）。
const wherePublishedPublicPost = query => wherePubliclyReadablePost(query, 'p');

// このグループの公開済み Post に添付され、post_media に載っている画像。
// post_media.media_id が無い行（URL だけ一致した行）もあるので storage_url でも見る。
const sharedByGroupPost = (groupId) => {
    const query = db.knex('post_media as pm').join('posts as p', 'p.id', 'pm.post_id');
    wherePublishedPublicPost(query);
    return query
        .andWhere('p.group_id', groupId)
        .whereRaw('(pm.media_id = sma.id OR pm.source_url = sma.storage_url)')
        .select(db.knex.raw('1'));
};

// このグループを行事の写真グループとして指すタグの id。
// Host の parsePhotoGroupId と同じく、全角コロン・前後の空白・大文字の id も受ける。
const findPhotoGroupTagIds = async (groupId) => {
    const tags = await db.knex('tags')
        .where('name', 'like', '%写真グループ%')
        .select('id', 'name');
    const wanted = String(groupId || '').toLowerCase();
    return tags.filter((tag) => {
        const match = PHOTO_GROUP_TAG_RE.exec(String(tag.name || '').trim());
        return Boolean(match && match[1].toLowerCase() === wanted);
    }).map(tag => tag.id);
};

// 行事の写真グループが公開済みの公開 Post に付いているか。付いているときだけ、そのグループの
// 写真を（Post 本文に埋め込まれていなくても）返す。
const isPhotoGroupShared = async (tagIds) => {
    if (tagIds.length === 0) {
        return false;
    }
    const query = db.knex('posts_tags as pt')
        .join('posts as p', 'p.id', 'pt.post_id')
        .whereIn('pt.tag_id', tagIds);
    wherePublishedPublicPost(query);
    const row = await query.first('p.id');
    return Boolean(row);
};

const buildGalleryQuery = (groupId, photoGroupShared) => {
    const query = db.knex('social_media_assets as sma')
        .where('sma.owner_scope', 'group')
        .andWhere('sma.group_id', groupId)
        .andWhere('sma.asset_type', 'image');
    // 行事の写真グループは、Post が公開された時点でそのグループの写真が共有済み
    if (photoGroupShared) {
        return query;
    }
    return query.whereExists(sharedByGroupPost(groupId));
};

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
            const photoGroupTagIds = await findPhotoGroupTagIds(groupId);
            const photoGroupShared = await isPhotoGroupShared(photoGroupTagIds);
            const base = buildGalleryQuery(groupId, photoGroupShared);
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
