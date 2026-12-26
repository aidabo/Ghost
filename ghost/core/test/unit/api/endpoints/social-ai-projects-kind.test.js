const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');

const projectsPath = require.resolve('../../../../core/server/api/endpoints/social-ai-projects');

// project の一覧（browse）は kind 未指定なら standard だけを返す。
// Owner / Administrator や integration でも同じで、内部 lookup は kind=all を明示する。
describe('social-ai-projects list: kind filter', function () {
    let findPageOptions;
    let addedRows;
    let projects;

    const load = () => {
        const SocialAiProject = {
            findPage: async (options) => {
                findPageOptions.push(options);
                return {data: []};
            },
            add: async (row) => {
                addedRows.push(row);
                return row;
            }
        };
        const models = {
            SocialAiProject,
            Base: {knex: () => ({})},
            SocialGroupMember: {canEditGroupContent: async () => false},
            SocialGroup: {
                findOne: async ({id}) => ({id}),
                canAccessGroup: async () => true
            }
        };
        const staffScope = {
            getStaffScope: async userId => ({isSystemAdmin: userId === 'owner', isNoGroupReader: false, publicGroupIds: []}),
            getNewsroomReadScope: async () => ({isSystemAdmin: false, isNoGroupReader: false, publicGroupIds: []}),
            publishedProjectOrOwnFilter: () => '(user_id:editor,(status:published+(group_id:null)))',
            andFilter: (filter, clause) => {
                const base = String(filter || '').trim();
                return base ? `(${base})+${clause}` : clause;
            },
            nqlId: value => value,
            canManageAsNewsroomEditor: () => false,
            canReadRowAsNoGroupReader: () => false,
            canReadPublishedProject: () => false
        };
        const stubs = {
            '../../models': models,
            '../../adapters/storage': {getStorage: () => null},
            '@tryghost/logging': {warn: () => {}, error: () => {}, info: () => {}},
            './utils/staff-scope': staffScope
        };
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && parent.filename === projectsPath && Object.prototype.hasOwnProperty.call(stubs, request)) {
                return stubs[request];
            }
            return originalLoad.call(this, request, parent, isMain);
        });
        try {
            delete require.cache[projectsPath];
            return require(projectsPath);
        } finally {
            stub.restore();
            delete require.cache[projectsPath];
        }
    };

    const browse = options => projects.browse.query({
        options: {context: {integration: {id: 'integration-1'}}, ...options},
        data: {}
    });

    beforeEach(function () {
        findPageOptions = [];
        addedRows = [];
        projects = load();
    });

    it('returns only standard projects by default, including integration and Owner', async function () {
        await browse({});
        assert.equal(findPageOptions.at(-1).filter, 'kind:standard');

        await projects.browse.query({options: {context: {user: 'owner'}}, data: {}});
        assert.equal(findPageOptions.at(-1).filter, 'kind:standard');

        await projects.browse.query({options: {context: {user: 'editor'}}, data: {}});
        assert.match(findPageOptions.at(-1).filter, /^\(kind:standard\)\+/);
    });

    it('supports an explicit kind list and kind=all for internal lookups', async function () {
        await browse({kind: 'all'});
        assert.equal(findPageOptions.at(-1).filter, undefined);

        await browse({kind: 'family_workspace'});
        assert.equal(findPageOptions.at(-1).filter, 'kind:family_workspace');

        await browse({kind: 'standard,system'});
        assert.equal(findPageOptions.at(-1).filter, 'kind:[standard,system]');
    });

    it('rejects an unknown kind', async function () {
        await assert.rejects(browse({kind: 'secret'}), {errorType: 'BadRequestError'});
        await assert.rejects(browse({kind: 'all,standard'}), {errorType: 'BadRequestError'});
    });

    it('keeps the owner scope on kind=all for a non-admin user', async function () {
        await projects.browse.query({options: {context: {user: 'editor'}, kind: 'all'}, data: {}});
        const filter = findPageOptions.at(-1).filter;
        assert.match(filter, /^\(user_id:editor/);
        assert.ok(!filter.includes('kind:'));
    });

    it('sets kind on add (default standard) and rejects an unknown kind', async function () {
        await projects.add.query({
            options: {context: {integration: {id: 'integration-1'}}},
            data: {socialaiprojects: [{name: '旅行'}]}
        });
        assert.equal(addedRows.at(-1).kind, 'standard');

        await projects.add.query({
            options: {context: {integration: {id: 'integration-1'}}},
            data: {socialaiprojects: [{name: '領収書', kind: 'system'}]}
        });
        assert.equal(addedRows.at(-1).kind, 'system');

        await assert.rejects(projects.add.query({
            options: {context: {integration: {id: 'integration-1'}}},
            data: {socialaiprojects: [{name: 'x', kind: 'bogus'}]}
        }), {errorType: 'ValidationError'});
    });

    it('does not let regular staff choose an internal kind, but identifies fixed system projects', async function () {
        await projects.add.query({
            options: {context: {user: 'editor'}},
            data: {socialaiprojects: [{name: '旅行'}]}
        });
        assert.equal(addedRows.at(-1).kind, 'standard');

        await assert.rejects(projects.add.query({
            options: {context: {user: 'editor'}},
            data: {socialaiprojects: [{name: '旅行', kind: 'system'}]}
        }), {errorType: 'NoPermissionError'});

        await projects.add.query({
            options: {context: {user: 'editor'}},
            data: {socialaiprojects: [{name: '領収書', description: '領収書の写真（テナントで 1 つ。年度では分けない）'}]}
        });
        assert.equal(addedRows.at(-1).kind, 'system');

        await projects.add.query({
            options: {context: {user: 'editor'}},
            data: {socialaiprojects: [{name: '花代', description: '花代（寄付）の封筒の写真（テナントで 1 つ。行事・班では分けない）'}]}
        });
        assert.equal(addedRows.at(-1).kind, 'system');

        // グループ内の同名 project は migration 同様に system にしない
        await projects.add.query({
            options: {context: {user: 'editor'}},
            data: {socialaiprojects: [{name: '領収書', group_id: '0000000000000000000000a1', description: '領収書の写真（テナントで 1 つ。年度では分けない）'}]}
        });
        assert.equal(addedRows.at(-1).kind, 'standard');

        await projects.add.query({
            options: {context: {user: 'owner'}},
            data: {socialaiprojects: [{name: 'x', kind: 'legacy_destination'}]}
        });
        assert.equal(addedRows.at(-1).kind, 'legacy_destination');
    });
});
