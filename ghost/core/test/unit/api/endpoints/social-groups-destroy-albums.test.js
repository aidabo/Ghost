const assert = require('assert/strict');
const Module = require('module');
const sinon = require('sinon');
const knex = require('knex');
const commands = require('../../../../core/server/data/schema/commands');
const schema = require('../../../../core/server/data/schema/schema');

const endpointPath = require.resolve('../../../../core/server/api/endpoints/social-groups');
const albumJobs = require('../../../../core/server/api/endpoints/utils/photo-album-jobs');

// 家族のグループを消すと、social_photo_albums の行は外部キー（cascadeDelete）で消える。そのままでは
// アルバムの口・プロジェクトの口のような片付け（enqueueAlbumCleanup）が走らず、S3 の PDF（albums/<id>/）と
// 携帯で拡大して見る DZI のタイルが残る。グループを消す前に、同じトランザクションで片付けを置く。
const GROUP = 'aaaaaaaaaaaaaaaaaaaaaa01';
const OTHER_GROUP = 'aaaaaaaaaaaaaaaaaaaaaa02';
const A_PDF = 'bbbbbbbbbbbbbbbbbbbbbb01'; // PDF のあるアルバム
const A_DRAFT = 'bbbbbbbbbbbbbbbbbbbbbb02'; // PDF も作りかけのジョブも無い下書き
const A_RENDERING = 'bbbbbbbbbbbbbbbbbbbbbb03'; // PDF はまだ無いが作っている途中
const A_OTHER = 'bbbbbbbbbbbbbbbbbbbbbb04'; // 別のグループ
const NOW = '2026-12-13 00:00:00';

describe('social-groups destroy: 家族のアルバムの PDF・DZI のタイルを片付ける', function () {
    let database;
    let api;
    let destroyCalls;
    let destroyError;

    const load = () => {
        const models = {
            Base: {knex: database},
            SocialGroup: {
                destroy: async (options) => {
                    destroyCalls.push(options);
                    // 消す前の時点で、アルバムの行はもう片付けを置いて消してある（cascade に任せない）
                    const trx = options.transacting;
                    destroyCalls.albumsAtDestroy = await trx('social_photo_albums').where({group_id: GROUP}).pluck('id');
                    if (destroyError) {
                        throw destroyError;
                    }
                    return {id: options.id};
                }
            }
        };
        const originalLoad = Module._load;
        const stub = sinon.stub(Module, '_load').callsFake(function (request, parent, isMain) {
            if (parent && parent.filename === endpointPath && request === '../../models') {
                return models;
            }
            return originalLoad.call(this, request, parent, isMain);
        });
        try {
            delete require.cache[endpointPath];
            return require(endpointPath);
        } finally {
            stub.restore();
            delete require.cache[endpointPath];
        }
    };

    before(async function () {
        database = knex({client: 'sqlite3', connection: {filename: ':memory:'}, useNullAsDefault: true});
        for (const table of ['social_groups', 'social_photo_albums', 'social_ai_album_jobs', 'social_ai_dzi_jobs']) {
            const columns = Object.fromEntries(Object.entries(schema[table])
                .map(([key, value]) => [key, value && value.references ? {...value, references: undefined, cascadeDelete: undefined, setNullDelete: undefined} : value]));
            await commands.createTable(table, database, columns);
        }
        api = load();
    });

    beforeEach(async function () {
        destroyCalls = [];
        destroyError = null;
        for (const table of ['social_photo_albums', 'social_ai_album_jobs', 'social_ai_dzi_jobs']) {
            await database(table).del();
        }
        const album = (id, groupId, extra = {}) => ({id, owner_id: 'cccccccccccccccccccccc01', group_id: groupId, title: id, kind: 'book', template: 't', paper: 'a4-landscape',
            content: '{}', status: 'draft', event_published: false, created_at: NOW, updated_at: NOW, ...extra});
        await database('social_photo_albums').insert([
            album(A_PDF, GROUP, {pdf_key: `albums/${A_PDF}/${'d'.repeat(24)}.pdf`, status: 'ready'}),
            album(A_DRAFT, GROUP),
            album(A_RENDERING, GROUP, {status: 'rendering'}),
            album(A_OTHER, OTHER_GROUP, {pdf_key: `albums/${A_OTHER}/${'e'.repeat(24)}.pdf`, status: 'ready'})
        ]);
        await database('social_ai_album_jobs').insert({id: 'dddddddddddddddddddddd01', album_id: A_RENDERING, user_id: null, action: 'render', status: 'running',
            progress: 10, attempts: 1, created_at: NOW, updated_at: NOW});
        const dzi = (id, albumId) => ({id, user_id: null, group_id: null, album_id: albumId, status: 'completed', is_public: false, progress: 100,
            source_path: `album-pdf:albums/${albumId}/x.pdf`, publication_name: 'album', edition: '', created_at: NOW, created_by: '1', updated_at: NOW, updated_by: '1'});
        await database('social_ai_dzi_jobs').insert([dzi('eeeeeeeeeeeeeeeeeeeeee01', A_PDF), dzi('eeeeeeeeeeeeeeeeeeeeee02', A_OTHER)]);
    });

    after(async function () {
        await database.destroy();
    });

    it('グループのアルバムに片付けのジョブを置き、DZI を removing にしてから、同じトランザクションでグループを消す', async function () {
        await api.destroy.query({options: {id: GROUP}});

        assert.equal(destroyCalls.length, 1);
        assert.ok(destroyCalls[0].transacting, 'SocialGroup.destroy はトランザクションの中で呼ぶ');
        assert.equal(destroyCalls[0].require, true);
        assert.deepEqual(destroyCalls.albumsAtDestroy, []);

        // PDF のあるアルバム・作っている途中のアルバムには片付けのジョブ（worker が albums/<id>/ を消す）。下書きには置かない
        const jobs = await database('social_ai_album_jobs').orderBy('album_id').select('album_id', 'action', 'status');
        assert.deepEqual(jobs, [
            {album_id: A_PDF, action: 'cleanup', status: 'queued'},
            {album_id: A_RENDERING, action: 'cleanup', status: 'queued'}
        ]);
        // 携帯で拡大して見る DZI は removing（deepzoom worker がタイルを消してから行を消す）
        const dzi = await database('social_ai_dzi_jobs').orderBy('id').select('album_id', 'status');
        assert.deepEqual(dzi, [{album_id: A_PDF, status: 'removing'}, {album_id: A_OTHER, status: 'completed'}]);
        // 別のグループのアルバムは触らない
        assert.deepEqual(await database('social_photo_albums').pluck('id'), [A_OTHER]);
    });

    it('グループを消せなかったら（Trash・無い）、片付けも置かない（アルバムも PDF も残る）', async function () {
        destroyError = new Error('No permission to delete Trash group.');
        await assert.rejects(api.destroy.query({options: {id: GROUP}}), /Trash/);

        assert.deepEqual((await database('social_photo_albums').orderBy('id').pluck('id')), [A_PDF, A_DRAFT, A_RENDERING, A_OTHER]);
        const jobs = await database('social_ai_album_jobs').select('album_id', 'action', 'status');
        assert.deepEqual(jobs, [{album_id: A_RENDERING, action: 'render', status: 'running'}]);
        assert.deepEqual(await database('social_ai_dzi_jobs').orderBy('id').pluck('status'), ['completed', 'completed']);
    });

    it('アルバムを読む前にグループの行を握る（同時に作られたアルバムを cascade が片付けなしで消さない）', async function () {
        const sqls = [];
        const record = query => sqls.push(query.sql);
        database.on('query', record);
        try {
            await database.transaction(trx => albumJobs.removeGroupAlbums(trx, GROUP));
        } finally {
            database.off('query', record);
        }
        const lock = sqls.findIndex(sql => /from [`"]social_groups[`"]/i.test(sql));
        const read = sqls.findIndex(sql => /from [`"]social_photo_albums[`"]/i.test(sql));
        assert.ok(lock >= 0 && lock < read, sqls.join('\n'));
        // MySQL では FOR UPDATE（アルバムを作る insert は外部キーの確かめでこの行を待ち、グループが消えたら失敗する）。
        // SQLite は書き込みが 1 つずつなので付けない（knex が警告を出すだけ）
        const mysql = knex({client: 'mysql2'});
        assert.match(albumJobs.lockGroupRow(mysql, GROUP).toSQL().sql, /for update$/i);
        assert.doesNotMatch(albumJobs.lockGroupRow(database, GROUP).toSQL().sql, /for update/i);
        await mysql.destroy();
    });

    it('最初に読んだ後に増えたアルバム（SQLite は FOR UPDATE が無い）も、もう一度読んで片付けを置く', async function () {
        const LATE = 'bbbbbbbbbbbbbbbbbbbbbb09';
        await database.transaction(async (trx) => {
            let inserted = false;
            // 最初にアルバムを読んだ直後に、別のアルバム（PDF あり）が入る
            const racy = (table) => {
                const qb = trx(table);
                if (table === 'social_photo_albums' && !inserted) {
                    const select = qb.select.bind(qb);
                    qb.select = (...args) => select(...args).then(async (rows) => {
                        if (!inserted) {
                            inserted = true;
                            await trx('social_photo_albums').insert({id: LATE, owner_id: 'cccccccccccccccccccccc01', group_id: GROUP, title: 'late', kind: 'book',
                                template: 't', paper: 'a4-landscape', content: '{}', status: 'ready', pdf_key: `albums/${LATE}/x.pdf`, event_published: false,
                                created_at: NOW, updated_at: NOW});
                        }
                        return rows;
                    });
                }
                return qb;
            };
            Object.setPrototypeOf(racy, trx);
            await albumJobs.removeGroupAlbums(racy, GROUP);
            assert.ok(inserted);
        });
        assert.deepEqual(await database('social_photo_albums').where({group_id: GROUP}).pluck('id'), []);
        const cleanups = await database('social_ai_album_jobs').where({action: 'cleanup'}).orderBy('album_id').pluck('album_id');
        assert.deepEqual(cleanups, [A_PDF, A_RENDERING, LATE]);
    });

    // 読むたびに後ろでアルバムが 1 つ入る（insertAfter 回まで）
    const removeWhileAdding = async (trx, insertAfter) => {
        let reads = 0;
        const racy = (table) => {
            const qb = trx(table);
            if (table === 'social_photo_albums') {
                const select = qb.select.bind(qb);
                qb.select = (...args) => select(...args).then(async (rows) => {
                    reads += 1;
                    if (reads <= insertAfter) {
                        const id = `bbbbbbbbbbbbbbbbbbbbbc${String(reads).padStart(2, '0')}`;
                        await trx('social_photo_albums').insert({id, owner_id: 'cccccccccccccccccccccc01', group_id: GROUP, title: id, kind: 'book',
                            template: 't', paper: 'a4-landscape', content: '{}', status: 'ready', pdf_key: `albums/${id}/x.pdf`, event_published: false,
                            created_at: NOW, updated_at: NOW});
                    }
                    return rows;
                });
            }
            return qb;
        };
        Object.setPrototypeOf(racy, trx);
        return albumJobs.removeGroupAlbums(racy, GROUP);
    };

    it('上限の回の片付けで空になったら、そのまま進む（もう 1 回読んで確かめる）', async function () {
        const rounds = albumJobs.GROUP_ALBUM_ROUNDS;
        // 1〜rounds 回目の読みはどれもアルバムがあり（rounds 回片付ける）、rounds+1 回目の読みで空
        await database.transaction(trx => removeWhileAdding(trx, rounds - 1));
        assert.deepEqual(await database('social_photo_albums').where({group_id: GROUP}).pluck('id'), []);
        assert.equal((await database('social_ai_album_jobs').where({action: 'cleanup'}).pluck('album_id')).length, 2 + rounds - 1);
    });

    it('上限を超えても増え続けたら 409（グループを消さない・片付けも戻る）', async function () {
        const rounds = albumJobs.GROUP_ALBUM_ROUNDS;
        // 毎回新しいアルバムが入り、rounds+1 回目の読みでもまだある
        await assert.rejects(database.transaction(trx => removeWhileAdding(trx, rounds)), error => error.errorType === 'ConflictError');
        assert.deepEqual((await database('social_photo_albums').where({group_id: GROUP}).orderBy('id').pluck('id')), [A_PDF, A_DRAFT, A_RENDERING]);
        // ロールバックで、片付けもアルバムも増えない（入ったアルバムも戻る）・DZI も removing にならない
        assert.equal(await database('social_ai_album_jobs').where({action: 'cleanup'}).first(), undefined);
        assert.equal((await database('social_photo_albums').pluck('id')).length, 4);
        assert.deepEqual(await database('social_ai_dzi_jobs').orderBy('id').pluck('status'), ['completed', 'completed']);
    });

    it('アルバムの無いグループもこれまでどおり消せる', async function () {
        await api.destroy.query({options: {id: 'aaaaaaaaaaaaaaaaaaaaaa09'}});
        assert.equal(destroyCalls.length, 1);
        assert.equal(await database('social_ai_album_jobs').where({action: 'cleanup'}).first(), undefined);
    });
});
