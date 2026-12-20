const should = require('should');
const clean = require('../../../../../../../../core/server/api/endpoints/utils/serializers/output/utils/clean');

// 画面の言葉（locale）は、本人が users API で自分の分を読むときだけ返す（docs/mail-user-locale.md）。
// context.user は api-framework が入れる「ユーザー id の文字列」（オブジェクトではない）。
describe('Unit: endpoints/utils/serializers/output/utils/clean', function () {
    describe('author', function () {
        it('keeps locale when the requesting user reads their own record in the users API', function () {
            const attrs = {id: 'id1', name: 'Ghosty', locale: 'zh', visibility: 'public'};
            const frame = {docName: 'users', options: {context: {user: 'id1'}}};

            clean.author(attrs, frame);

            should(attrs).have.property('locale', 'zh');
            should(attrs).not.have.property('visibility');
        });

        it('removes locale when a staff user reads somebody else', function () {
            const attrs = {id: 'id1', name: 'Ghosty', locale: 'zh', visibility: 'public'};
            const frame = {docName: 'users', options: {context: {user: 'id2'}}};

            clean.author(attrs, frame);

            should(attrs).not.have.property('locale');
            should(attrs).not.have.property('visibility');
        });

        it('removes locale in a posts response (the requester as one of the authors)', function () {
            const attrs = {id: 'id1', name: 'Ghosty', locale: 'zh'};
            const frame = {docName: 'posts', options: {context: {user: 'id1'}}};

            clean.author(attrs, frame);

            should(attrs).not.have.property('locale');
        });

        it('removes locale when there is no requesting user (integration key)', function () {
            const attrs = {id: 'id1', name: 'Ghosty', locale: 'zh'};

            clean.author(attrs, {docName: 'users', options: {context: {}}});

            should(attrs).not.have.property('locale');
        });

        it('removes locale in the Content API', function () {
            const attrs = {id: 'id1', name: 'Ghosty', locale: 'zh'};
            const frame = {docName: 'users', apiType: 'content', options: {context: {user: 'id1'}}};

            clean.author(attrs, frame);

            should(attrs).not.have.property('locale');
        });

        it('keeps the key (null) when the user has not chosen a language yet', function () {
            const attrs = {id: 'id1', name: 'Ghosty', locale: null};
            const frame = {docName: 'users', options: {context: {user: 'id1'}}};

            clean.author(attrs, frame);

            // 本人の応答の形を値で変えない（未選択は null）
            should(attrs).have.property('locale', null);
        });
    });
});
