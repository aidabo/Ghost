const assert = require('assert/strict');
const jsonSchema = require('@tryghost/admin-api-schema');

// イベントのタグの見られる範囲（tags.group_id。#205）は、Admin API の入力のスキーマ（ghost/core/.yalc の
// @tryghost/admin-api-schema）が group_id を受けないと、検証（removeAdditional）で黙って落ちる。
// .yalc を直しても version が同じだと yarn は node_modules のコピーを入れ替えないので、
// 古いコピーのままの環境ではこの試験が落ちる（直し方: `yarn install --check-files` の後に Ghost を再起動）。
describe('admin-api-schema: tags の group_id', function () {
    for (const method of ['add', 'edit']) {
        it(`tags-${method} は group_id を残す（null も）`, async function () {
            for (const groupId of ['6b265a56ef50f008ebf0ce6c', null]) {
                const data = {tags: [{name: '会の旅', slug: 'event-club', group_id: groupId}]};
                await jsonSchema.validate({data, schema: `tags-${method}`});
                assert.ok('group_id' in data.tags[0], 'group_id was removed by the schema');
                assert.equal(data.tags[0].group_id, groupId);
            }
        });
    }
});
