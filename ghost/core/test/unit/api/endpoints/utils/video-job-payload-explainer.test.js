const assert = require('assert/strict');
const {validateVideoJobPayload, estimate, limits} = require('../../../../../core/server/api/endpoints/utils/video-job-payload');
const {compileFn, parseFn, slopeAt, texProblem} = require('../../../../../core/server/api/endpoints/utils/explainer-math');
const explainer = require('../../../../../core/server/api/endpoints/utils/explainer-payload');

// front docs/planning/explainer-video-plan.md PR E1: Ghost accepts the
// `explainer` template (scene types, preset, `at` links, KaTeX allow list, the
// small `fn` grammar, geometry inside its frame) only where the env opens it.
// The fixtures are the plan's JSON (§3.5, §3.6, §5.3); the worker and the host
// test the same files.

const FIXTURES = {
    engine: require('./fixtures/explainer-engine.json'),
    math: require('./fixtures/explainer-math.json'),
    pythagoras: require('./fixtures/explainer-pythagoras.json')
};
const ENV = ['VIDEO_JOB_TEMPLATE_IDS', 'VIDEO_JOB_MAX_COST_USD', 'VIDEO_JOB_VOICE_LINE_COST_USD'];
const OPEN = 'intro,memories,clip-presenter,photo-story,explainer';
const PHOTO = 'a'.repeat(24);

const copy = name => JSON.parse(JSON.stringify(FIXTURES[name]));

const failsWith = (fn, expected, pattern) => assert.throws(fn, (err) => {
    assert.equal(err.code, expected, err.message);
    if (pattern) {
        assert.match(err.message, pattern);
    }
    return true;
});
const invalid = (payload, pattern) => failsWith(() => validateVideoJobPayload(payload), 'VIDEO_JOB_INVALID_PAYLOAD', pattern);

// A payload with one scene of the given type (lines l1, l2 in it).
const one = scene => ({
    template_id: 'explainer',
    preset: 'machine',
    lang: 'ja',
    scenes: [{key: 's1', lines: [{key: 'l1', text: 'ひとつめの行です。'}, {key: 'l2', text: 'ふたつめの行です。'}], ...scene}]
});

describe('video job payload: explainer (explainer-video-plan PR E1)', function () {
    const saved = {};
    beforeEach(function () {
        ENV.forEach((name) => {
            saved[name] = process.env[name];
            delete process.env[name];
        });
        process.env.VIDEO_JOB_TEMPLATE_IDS = OPEN;
    });
    afterEach(function () {
        ENV.forEach((name) => {
            if (saved[name] === undefined) {
                delete process.env[name];
            } else {
                process.env[name] = saved[name];
            }
        });
    });

    describe('opening', function () {
        it('is not in the default template list (a tenant opens it by env, decision 10)', function () {
            delete process.env.VIDEO_JOB_TEMPLATE_IDS;
            assert.ok(!limits().templateIds.includes('explainer'));
            failsWith(() => validateVideoJobPayload(copy('engine')), 'VIDEO_JOB_UNKNOWN_TEMPLATE');
        });
    });

    describe('the plan fixtures', function () {
        it('accepts the engine (§3.5) and moves the lines to the top level', function () {
            const result = validateVideoJobPayload(copy('engine'));
            const {payload} = result;
            assert.equal(payload.lines.length, 10);
            assert.deepEqual(payload.lines[0], {key: 'l1', scene_key: 's1', text: '車のエンジンは、どうやって力を生んでいるのでしょう。'});
            assert.deepEqual(payload.lines.map(line => line.scene_key), ['s1', 's2', 's3', 's3', 's3', 's3', 's3', 's3', 's4', 's4']);
            assert.ok(payload.scenes.every(scene => scene.lines === undefined));
            assert.equal(payload.preset, 'machine');
            assert.equal(payload.aspect, '16:9');
            assert.deepEqual(result.assetIds, []);
            // The voice only (10 lines), no AI video.
            assert.equal(result.estimate.voice_lines, 10);
            assert.equal(result.estimate.i2v_seconds, 0);
            assert.equal(result.estimate.cost_usd, 0.02);
            assert.ok(result.estimate.video_seconds >= 50 && result.estimate.video_seconds <= 90, String(result.estimate.video_seconds));
        });

        it('accepts y = x² (§3.6)', function () {
            const {payload, estimate: cost} = validateVideoJobPayload(copy('math'));
            assert.equal(payload.preset, 'math');
            assert.equal(payload.lines.length, 10);
            assert.equal(cost.voice_lines, 10);
        });

        it('accepts the Pythagoras geometry scene (§5.3)', function () {
            const {payload} = validateVideoJobPayload(copy('pythagoras'));
            assert.equal(payload.lines.length, 3);
        });

        it('accepts the stored form again (top-level lines with scene_key), e.g. a remake', function () {
            const {payload} = validateVideoJobPayload(copy('engine'));
            delete payload.limits;
            const again = validateVideoJobPayload(JSON.parse(JSON.stringify(payload)));
            assert.deepEqual(again.payload.lines, payload.lines);
        });

        it('does not let a scene be cut before its last `at`', function () {
            // l2 is short, but the last node appears 4.3 s after it starts.
            const payload = copy('engine');
            payload.scenes = [payload.scenes[1]];
            const seconds = estimate(validateVideoJobPayload(payload).payload).video_seconds;
            assert.ok(seconds >= 6, String(seconds)); // 0.3 + 4.3 + 1
        });
    });

    describe('top level', function () {
        it('refuses a preset outside the list and fields of other templates', function () {
            invalid({...copy('engine'), preset: 'cooking'}, /preset/);
            invalid({...copy('engine'), avatar: {photo_asset_id: PHOTO}}, /avatar is not allowed/);
            invalid({...copy('engine'), kind: 'text_to_video'}, /kind is not allowed/);
            invalid({...copy('engine'), motion: 'ken-burns'}, /motion is not allowed/);
        });

        it('takes captions none or narration', function () {
            assert.equal(validateVideoJobPayload({...copy('engine'), captions: 'none'}).payload.captions, 'none');
            invalid({...copy('engine'), captions: 'karaoke'}, /captions/);
        });

        it('takes a look of none, cinema, manga or tv (explainer-look-runner-plan)', function () {
            for (const look of ['none', 'cinema', 'manga', 'tv']) {
                assert.equal(validateVideoJobPayload({...copy('engine'), look}).payload.look, look);
            }
            assert.equal(validateVideoJobPayload(copy('engine')).payload.look, undefined);
            invalid({...copy('engine'), look: 'anime'}, /look/);
            invalid({...copy('engine'), look: 1}, /look/);
        });

        it('takes a bgm_asset_id shaped like a gallery id (explainer-bgm-assets-plan)', function () {
            const id = 'a'.repeat(24);
            assert.equal(validateVideoJobPayload({...copy('engine'), bgm_asset_id: id}).payload.bgm_asset_id, id);
            invalid({...copy('engine'), bgm_asset_id: 'natsunokiri'}, /bgm_asset_id/);
            invalid({...copy('engine'), bgm_asset_id: 42}, /bgm_asset_id/);
        });

        it('takes 16:9 and 9:16 only', function () {
            assert.equal(validateVideoJobPayload({...copy('engine'), aspect: '9:16'}).payload.aspect, '9:16');
            invalid({...copy('engine'), aspect: '1:1'}, /aspect/);
        });

        it('refuses lines written both in scenes and at the top level', function () {
            invalid({...copy('engine'), lines: [{key: 'x', scene_key: 's1', text: 'a'}]}, /not both/);
        });

        it('refuses a line field outside the list', function () {
            const payload = copy('engine');
            payload.scenes[0].lines[0].voice = 'other';
            invalid(payload, /voice is not allowed/);
        });

        it('keeps the usual line checks (duplicate key, too long)', function () {
            const payload = copy('engine');
            payload.scenes[1].lines[0].key = 'l1';
            invalid(payload, /duplicated/);
            const long = copy('engine');
            long.scenes[0].lines[0].text = 'あ'.repeat(301);
            failsWith(() => validateVideoJobPayload(long), 'VIDEO_JOB_LINE_TOO_LONG');
        });
    });

    describe('scenes', function () {
        it('refuses a type outside the list (mermaid and clip are later, numbers too)', function () {
            ['mermaid', 'clip', 'numbers', 'html'].forEach((type) => {
                invalid(one({type, title: 'x'}), /type must be one of/);
            });
        });

        it('refuses a field the type does not take', function () {
            invalid(one({type: 'title', title: 'a', image_asset_id: PHOTO}), /image_asset_id is not allowed/);
            invalid(one({type: 'bullets', items: [{text: 'a', color: 'red'}]}), /color is not allowed/);
        });

        it('refuses an `at` to a line of another scene, a missing line or a bad offset', function () {
            invalid(one({type: 'bullets', items: [{text: 'a', at: 'l9'}]}), /not in this scene/);
            invalid(one({type: 'bullets', items: [{text: 'a', at: 'l1+31'}]}), /at most 30/);
            validateVideoJobPayload(one({type: 'bullets', items: [{text: 'a', at: 'l1+30'}]}));
            invalid(one({type: 'bullets', items: [{text: 'a', at: 'l1+1.234'}]}), /line key/);
            const payload = copy('engine');
            payload.scenes[3].items[0].at = 'l3'; // a line of s3, not s4
            invalid(payload, /not in this scene/);
        });

        it('limits the number of items', function () {
            invalid(one({type: 'bullets', items: Array.from({length: 7}, () => ({text: 'a'}))}), /1-6/);
        });

        it('diagram: refuses a duplicate id, a broken edge and a reveal of a missing node', function () {
            const nodes = [{id: 'a', label: 'A'}, {id: 'b', label: 'B'}];
            invalid(one({type: 'diagram', nodes: [...nodes, {id: 'a', label: 'C'}]}), /unique/);
            invalid(one({type: 'diagram', nodes, edges: [{from: 'a', to: 'z'}]}), /join two nodes/);
            invalid(one({type: 'diagram', nodes, reveal: [{ids: ['z'], at: 'l1'}]}), /not in this diagram/);
            invalid(one({type: 'diagram', nodes, layout: 'tree'}), /layout/);
            invalid(one({type: 'diagram', nodes: Array.from({length: 13}, (u, i) => ({id: `n${i}`, label: 'x'}))}), /1-12/);
        });

        it('mechanism: refuses a model, phase or part outside the list', function () {
            invalid(one({type: 'mechanism', model: 'gear-pair'}), /model/);
            // Names on Object's prototype are not models (review of #150: a 500 before).
            ['constructor', '__proto__', 'toString', 'hasOwnProperty'].forEach((model) => {
                invalid(one({type: 'mechanism', model, phases: [{phase: 'intake', at: 'l1'}]}), /model must be/);
            });
            invalid(one({type: 'mechanism', model: 'four-stroke', phases: [{phase: 'turbo', at: 'l1'}]}), /phase must be/);
            invalid(one({type: 'mechanism', model: 'four-stroke', labels: [{part: 'turbo', text: 'x'}]}), /part must be/);
            invalid(one({type: 'mechanism', model: 'four-stroke', counter: {show: 'rpm'}}), /counter.show/);
        });

        it('steps and image_callouts: asset ids go to the access check', function () {
            const other = 'b'.repeat(24);
            const result = validateVideoJobPayload({
                template_id: 'explainer',
                scenes: [
                    {key: 's1', type: 'steps', steps: [{text: '受付', asset_id: PHOTO}, {text: '確認'}]},
                    {key: 's2', type: 'image_callouts', asset_id: other, callouts: [{x: 0.2, y: 0.5, text: '弁'}]}
                ]
            });
            assert.deepEqual(result.assetIds.sort(), [PHOTO, other]);
            // input-assets reads the stored payload with the same judgement
            assert.deepEqual(explainer.assetIdsOf({...result.payload, limits: {}}).sort(), [PHOTO, other]);
            invalid(one({type: 'image_callouts', asset_id: 'not-an-id'}), /gallery asset id/);
            invalid(one({type: 'image_callouts', asset_id: PHOTO, callouts: [{x: 1.2, y: 0, text: 'a'}]}), /0-1/);
        });

        it('compare: one cell per column', function () {
            invalid(one({type: 'compare', columns: ['前', '後'], rows: [{cells: ['a']}]}), /one cell per column/);
            invalid(one({type: 'compare', columns: ['前'], rows: [{cells: ['a']}]}), /2-4/);
        });
    });

    describe('formula (KaTeX allow list)', function () {
        it('allows the plan\'s formulas', function () {
            FIXTURES.math.scenes[2].steps.forEach(step => assert.equal(texProblem(step.tex), null, step.tex));
        });

        it('refuses commands outside the list and broken braces', function () {
            ['\\href{https://x}{a}', '\\url{x}', '\\includegraphics{a}', '\\htmlClass{a}{b}', '\\def\\a{b}',
                '\\color{red}{x}', '\\textcolor{red}{x}', '\\begin{verbatim}x\\end{verbatim}', 'x}{', '{x', 'a\\'].forEach((tex) => {
                assert.notEqual(texProblem(tex), null, tex);
                invalid(one({type: 'formula', steps: [{tex}]}), /steps\[0\]\.tex/);
            });
            invalid(one({type: 'formula', steps: [{tex: 'x'.repeat(201)}]}), /1-200/);
        });
    });

    describe('graph (the small fn grammar)', function () {
        it('reads the allowed grammar without eval', function () {
            const f = compileFn('x^2');
            assert.equal(f(3), 9);
            assert.equal(compileFn('2x + 1')(2), 5);
            assert.equal(compileFn('-x^2')(3), -9);
            assert.equal(compileFn('2^x^2')(2), 16); // right associative: 2^(x^2)
            assert.equal(compileFn('sin(pi/2)')(0), 1);
            assert.equal(compileFn('3(x-1)')(2), 3);
            assert.ok(Number.isNaN(compileFn('sqrt(x)')(-1)));
            assert.ok(Number.isNaN(compileFn('1/x')(0)));
            assert.ok(Number.isNaN(compileFn('log(x)')(0)));
        });

        it('only ever answers a tree or its own problem for random input', function () {
            const chars = 'x0123456789.+-*/^() sinctaqrbexplgpi;[]{}=\'"`$_,';
            let seed = 7;
            const random = () => {
                seed = ((seed * 1103515245) + 12345) % 2147483648;
                return seed / 2147483648;
            };
            for (let n = 0; n < 2000; n += 1) {
                const source = Array.from({length: 1 + Math.floor(random() * 24)}, () => chars[Math.floor(random() * chars.length)]).join('');
                try {
                    parseFn(source);
                } catch (error) {
                    assert.equal(error.constructor.name, 'ExprProblem', source);
                }
                const problem = texProblem(`\\${source}`);
                assert.ok(problem === null || typeof problem === 'string', source);
            }
        });

        it('refuses anything else', function () {
            ['', 'x;alert(1)', 'process.exit()', 'constructor', 'y', '2 3', 'sin x', '(x', 'x)', 'x**2', 'Math.sin(x)', '[x]', 'x'.repeat(101)].forEach((fn) => {
                assert.throws(() => parseFn(fn), Error, fn);
                invalid(one({type: 'graph', fn, x: [-1, 1], y: [-1, 1]}), /\.fn /);
            });
        });

        it('gets the tangent slope within 0.01 (plan §5.3 E3 check)', function () {
            const square = compileFn('x^2');
            assert.ok(Math.abs(slopeAt(square, 1, [-3, 3]) - 2) < 0.01);
            assert.ok(Math.abs(slopeAt(square, 2, [-3, 3]) - 4) < 0.01);
            assert.ok(Math.abs(slopeAt(compileFn('sin(x)'), 0, [-3, 3]) - 1) < 0.01);
            assert.ok(Number.isNaN(slopeAt(square, 3, [-3, 3]))); // x + h is outside
        });

        it('refuses a range, point or move where the function has no value', function () {
            invalid(one({type: 'graph', fn: 'x', x: [1, 1], y: [0, 1]}), /from < to/);
            invalid(one({type: 'graph', fn: 'x', x: [0, 1], y: [0, 1], point: {x: 2}}), /point\.x must be inside/);
            invalid(one({type: 'graph', fn: 'sqrt(x)', x: [-1, 1], y: [0, 1], point: {x: 0.5, moves: [{to: -0.5, at: 'l1'}]}}), /moves\[0\]\.to/);
            invalid(one({type: 'graph', fn: 'x', x: [0, 1], y: [0, 1], tangent: {}}), /need a point/);
            invalid(one({type: 'graph', fn: 'x', x: [0, 1], y: [0, 1], point: {x: 0.5}, readout: {value: 'area'}}), /readout\.value/);
        });
    });

    describe('geometry', function () {
        const shapes = [{id: 'T', kind: 'polygon', points: [[0, 0], [3, 0], [0, 4]]}];
        const geo = extra => one({type: 'geometry', frame: [0, 0, 7, 7], shapes, ...extra});

        it('refuses a bad frame, a duplicate id, a shape outside the frame and too few points', function () {
            invalid(geo({frame: [0, 0, 0, 7]}), /frame/);
            invalid(geo({shapes: [...shapes, {...shapes[0]}]}), /unique/);
            invalid(geo({shapes: [{id: 'P', kind: 'point', at_xy: [8, 1]}]}), /outside/);
            invalid(geo({shapes: [{id: 'P', kind: 'polygon', points: [[0, 0], [1, 1]]}]}), /3-12/);
            invalid(geo({shapes: [{id: 'C', kind: 'circle', center: [1, 1], r: 2}]}), /outside/);
        });

        it('refuses an action on a missing shape and a move out of the frame', function () {
            invalid(geo({actions: [{do: 'draw', ids: ['Z'], at: 'l1'}]}), /not in this scene: Z/);
            invalid(geo({actions: [{do: 'move', ids: ['T'], by: [5, 0], at: 'l1'}]}), /outside/);
            // Moves add up: one move of 3 stays inside, the second goes out.
            invalid(geo({actions: [{do: 'move', ids: ['T'], by: [3, 0], at: 'l1'}, {do: 'move', ids: ['T'], by: [3, 0], at: 'l2'}]}), /actions\[1\] moves T outside/);
            invalid(geo({actions: [{do: 'draw', ids: ['T'], by: [1, 0], at: 'l1'}]}), /only for move/);
            invalid(geo({actions: [{do: 'spin', ids: ['T'], at: 'l1'}]}), /do must be/);
            invalid(geo({actions: [{do: 'label', text: '\\href{x}{y}', tex: true, at: 'l1'}]}), /not allowed/);
            invalid(geo({actions: [{do: 'label', ids: ['Z'], text: 'a', at: 'l1'}]}), /not in this scene: Z/);
            // A turn: T turned 180° about (3, 4) lies in x 3-6, y 4-8 -> outside (y 8 > 7).
            invalid(geo({actions: [{do: 'move', ids: ['T'], by: [0, 0], rotate: 180, about: [3, 4], at: 'l1'}]}), /moves T outside/);
            // The turned shape is kept for the next move (review of #150). Shifted by
            // (1, 1.5) and turned 180° about its centre: (3, 4.17) (0, 4.17) (3, 0.17).
            // A further shift of 4 in x stays inside (x 4-7); of 5 goes out (x 5-8).
            // Tracking the shift only (the bug) would put x at 5-8 and refuse the 4.
            const turn = {do: 'move', ids: ['T'], by: [1, 1.5], rotate: 180, at: 'l1'};
            validateVideoJobPayload(geo({actions: [turn, {do: 'move', ids: ['T'], by: [4, 0], at: 'l2'}]}));
            invalid(geo({actions: [turn, {do: 'move', ids: ['T'], by: [5, 0], at: 'l2'}]}), /actions\[1\] moves T outside/);
        });
    });
});
