// 行事の写真グループのタグ（#写真グループ:<group_id>）の名前を読む。
// 読者向けの公開の口（api/endpoints/social-gallery-group-public.js）と、
// タグを付けられる人を確かめるモデル（models/tag.js）で同じ形式を使う。

const PHOTO_GROUP_TAG_RE = /^#写真グループ[:：]\s*([0-9a-f]{24})$/i;

/** タグ名が行事の写真グループを指すならそのグループ id（英小文字・無ければ null） */
function photoGroupIdOfTagName(name) {
    const match = PHOTO_GROUP_TAG_RE.exec(String(name || '').trim());
    return match ? match[1].toLowerCase() : null;
}

module.exports = {photoGroupIdOfTagName};
