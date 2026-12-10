const should = require('should');
const clean = require('../../../../../../../../core/server/api/endpoints/utils/serializers/output/utils/clean');

describe('Unit: endpoints/utils/serializers/output/utils/clean', function () {
    describe('author', function () {
        it('keeps locale when the requesting user reads their own record', function () {
            const attrs = {id: 'id1', name: 'Ghosty', locale: 'zh', visibility: 'public'};
            const frame = {options: {context: {user: {id: 'id1'}}}};

            clean.author(attrs, frame);

            should(attrs).have.property('locale', 'zh');
            should(attrs).not.have.property('visibility');
        });

        it('removes locale when a staff user reads somebody else', function () {
            const attrs = {id: 'id1', name: 'Ghosty', locale: 'zh', visibility: 'public'};
            const frame = {options: {context: {user: {id: 'id2'}}}};

            clean.author(attrs, frame);

            should(attrs).not.have.property('locale');
            should(attrs).not.have.property('visibility');
        });

        it('removes locale when there is no requesting user (integration key)', function () {
            const attrs = {id: 'id1', name: 'Ghosty', locale: 'zh'};

            clean.author(attrs, {options: {context: {}}});

            should(attrs).not.have.property('locale');
        });

        it('removes locale in the Content API', function () {
            const attrs = {id: 'id1', name: 'Ghosty', locale: 'zh'};
            const frame = {apiType: 'content', options: {context: {user: {id: 'id1'}}}};

            clean.author(attrs, frame);

            should(attrs).not.have.property('locale');
        });
    });
});
