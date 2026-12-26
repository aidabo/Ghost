const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');

const familyPath = require.resolve('../../../../core/server/api/endpoints/social-family');

// 家族の既定 project は kind=family_workspace で作り、通常の一覧に出さない。
// 既存 project を既定に昇格するとき・既存の既定 project の kind が古いときも揃える。
describe('social-family bootstrap: kind=family_workspace', function () {
    let database;
    let projects;

    const load = () => {
        const User = {
            findOne: async ({id}) => ({get: key => (key === 'name' ? '太郎' : id)})
        };
        const SocialGroup = {
            add: async (attrs, options) => {
                const row = {id: 'g-new', group_name: attrs.group_name, type: attrs.type, status: attrs.status};
                await options.transacting('social_groups').insert(row);
                return {id: row.id, get: key => row[key]};
            }
        };
        const SocialAiProject = {
            add: async (attrs, options) => {
                const row = {id: 'p-new', ...attrs};
                await options.transacting('social_ai_projects').insert(row);
                return {toJSON: () => row};
            }
        };
        const models = {User, SocialGroup, SocialAiProject, Base: {knex: database}};
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && parent.filename === familyPath && request === '../../models') {
                return models;
            }
            return originalLoad.call(this, request, parent, isMain);
        });
        try {
            delete require.cache[familyPath];
            return require(familyPath);
        } finally {
            stub.restore();
            delete require.cache[familyPath];
        }
    };

    beforeEach(async function () {
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        await database.schema.createTable('social_groups', (table) => {
            ['id', 'group_name', 'type', 'status'].forEach(column => table.string(column));
        });
        await database.schema.createTable('social_group_members', (table) => {
            ['id', 'group_id', 'user_id', 'status'].forEach(column => table.string(column));
        });
        await database.schema.createTable('social_ai_projects', (table) => {
            table.string('id').primary();
            ['name', 'status', 'user_id', 'group_id', 'default_group_id', 'updated_at'].forEach(column => table.string(column));
            table.string('kind').defaultTo('standard');
        });
        projects = load();
    });

    afterEach(async function () {
        await database.destroy();
    });

    const bootstrap = () => projects.bootstrap.query({
        options: {context: {user: 'u1'}},
        data: {}
    });

    it('creates the default project with kind=family_workspace', async function () {
        const result = await bootstrap();
        assert.equal(result.created.project, true);
        const row = await database('social_ai_projects').where({id: 'p-new'}).first();
        assert.equal(row.kind, 'family_workspace');
        assert.equal(row.default_group_id, 'g-new');
    });

    it('promotes a single existing group project to family_workspace', async function () {
        await database('social_groups').insert({id: 'g1', group_name: '太郎の家族', type: 'family', status: 'active'});
        await database('social_group_members').insert({id: 'm1', group_id: 'g1', user_id: 'u1', status: 'active'});
        await database('social_ai_projects').insert({id: 'p1', name: '太郎の記録', status: 'draft', kind: 'standard', user_id: 'u1', group_id: 'g1'});

        const result = await bootstrap();
        assert.equal(result.project.id, 'p1');
        const row = await database('social_ai_projects').where({id: 'p1'}).first();
        assert.equal(row.default_group_id, 'g1');
        assert.equal(row.kind, 'family_workspace');
    });

    it('does not overwrite the kind of an existing default project (an admin can revert it to standard)', async function () {
        await database('social_groups').insert({id: 'g1', group_name: '太郎の家族', type: 'family', status: 'active'});
        await database('social_group_members').insert({id: 'm1', group_id: 'g1', user_id: 'u1', status: 'active'});
        await database('social_ai_projects').insert({id: 'p1', name: '太郎の記録', status: 'draft', kind: 'standard', user_id: 'u1', group_id: 'g1', default_group_id: 'g1'});

        const result = await bootstrap();
        assert.equal(result.project.id, 'p1');
        assert.equal((await database('social_ai_projects').where({id: 'p1'}).first()).kind, 'standard');
    });
});
