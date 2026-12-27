const {createAddColumnMigration} = require('../../utils');

// social_receipts.photo_sha256（写真の中身の SHA-256・64 桁）。同じ写真を選び直すと gallery の
// asset が新しくなり、(asset_id, item_index) の一意では二重の行を止められないので、中身で照合する。
// 1 枚の写真から何行も作る（item_index）ので一意にはしない。今ある行は null のまま。
module.exports = createAddColumnMigration('social_receipts', 'photo_sha256', {
    type: 'string',
    maxlength: 64,
    nullable: true,
    index: true
});
