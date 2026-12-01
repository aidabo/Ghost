// 役員の名簿に任期（「2026年度」などの自由な文字。机の名簿の表示のためだけ。読者面には出さない）。
// 表と同じ PR で足したが、migration を分ける（先の版を流した開発 DB にも列が足されるように）。
const {createAddColumnMigration} = require('../../utils');

module.exports = createAddColumnMigration('jichitai_officers', 'term', {
    type: 'string',
    maxlength: 191,
    nullable: false,
    defaultTo: ''
});
