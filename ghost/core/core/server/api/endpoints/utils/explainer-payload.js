const errors = require('@tryghost/errors');
const {compileFn, ExprProblem, texProblem} = require('./explainer-math');

// The `explainer` video template (front repo
// docs/planning/explainer-video-plan.md §3.3-§3.6, §3.10, §5.3, §6.2): figures,
// parts and formulas that move with the narration, drawn by Remotion (no AI
// video). This checks the shape Ghost must never pass on: scene types and
// fields outside the allow list, broken `at` links, KaTeX commands outside the
// allow list, a `fn` the small parser cannot read, geometry outside its frame.
// The host checks the same before showing a draft and the worker again before
// rendering; the plan's JSON (test fixtures explainer-*.json) is the shared
// test of the three.
//
// Lines may be written inside each scene (the plan's form, `scenes[].lines`) or
// as the usual top-level `lines[]` with `scene_key`. Ghost stores the usual
// form (so the worker's script and voice stages stay as they are).

const TEMPLATE = 'explainer';
const PRESETS = ['machine', 'math'];
const DEFAULT_PRESET = 'machine';
const ASPECTS = ['16:9', '9:16'];
const DEFAULT_ASPECT = '16:9';
const CAPTIONS = ['none', 'narration'];
// The look (genre) of the picture, front docs/planning/explainer-look-runner-plan.md.
// Absent means the worker's plain look (`none`); the screen sends `cinema` by default.
const LOOKS = ['none', 'cinema', 'manga', 'tv'];

const KEY = /^[A-Za-z0-9_-]{1,64}$/;
const ASSET_ID = /^[a-f0-9]{24}$/;
// `at`: a line key of the same scene, optionally "+seconds" (plan §3.4).
const AT = /^([A-Za-z0-9_-]{1,64})(?:\+(\d{1,2}(?:\.\d{1,2})?))?$/;
const AT_MAX_OFFSET_SECONDS = 30;

const TOP_FIELDS = new Set(['template_id', 'template_version', 'preset', 'aspect', 'lang', 'voice', 'scenes', 'lines', 'base_job_id', 'captions', 'look', 'bgm_asset_id']);
const LINE_FIELDS = new Set(['key', 'text']);
const TOP_LINE_FIELDS = new Set(['key', 'text', 'scene_key']);

// Per scene and per text (plan §6.2: nodes 12, bullets 6, steps 8, table
// 4 x 6, formula lines 6, point moves 8, shapes 20).
const MAX = {
    title: 100,
    subtitle: 200,
    item: 120,
    label: 40,
    cell: 60,
    bullets: 6,
    nodes: 12,
    edges: 24,
    reveal: 12,
    phases: 8,
    partLabels: 12,
    formulaSteps: 6,
    moves: 8,
    shapes: 20,
    actions: 30,
    steps: 8,
    columns: 4,
    rows: 6,
    callouts: 6
};

const DIAGRAM_LAYOUTS = ['row', 'column', 'cycle'];
// Mechanism models (plan §5.1). v1 has only `four-stroke` (decision D4). The
// part coordinates are the worker's; a payload only names parts and phases.
const MODELS = {
    'four-stroke': {
        phases: ['intake', 'compression', 'power', 'exhaust', 'loop'],
        parts: ['piston', 'cylinder', 'intake_valve', 'exhaust_valve', 'spark_plug', 'rod', 'crank'],
        counters: ['crank_turns']
    }
};
const READOUT_VALUES = ['slope', 'x', 'y'];
const SHAPE_KINDS = ['point', 'segment', 'polygon', 'circle', 'right_angle'];
const SHAPE_STYLES = ['outline', 'fill', 'area'];
const ACTIONS = ['draw', 'move', 'highlight', 'hide', 'label'];

// Fields each scene type takes besides `key`, `type` and `lines`.
const SCENE_FIELDS = {
    title: ['title', 'subtitle'],
    bullets: ['title', 'items'],
    summary: ['title', 'items'],
    diagram: ['title', 'layout', 'nodes', 'edges', 'reveal'],
    mechanism: ['title', 'model', 'phases', 'labels', 'counter'],
    formula: ['title', 'steps'],
    graph: ['title', 'fn', 'x', 'y', 'grid', 'draw_at', 'point', 'tangent', 'readout'],
    geometry: ['title', 'frame', 'shapes', 'actions'],
    steps: ['title', 'steps'],
    compare: ['title', 'columns', 'rows'],
    image_callouts: ['title', 'asset_id', 'callouts']
};
const SCENE_TYPES = Object.keys(SCENE_FIELDS);

const fail = (message) => {
    throw new errors.ValidationError({message, code: 'VIDEO_JOB_INVALID_PAYLOAD'});
};

const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isNumber = value => typeof value === 'number' && Number.isFinite(value);

const onlyFields = (value, allowed, where) => {
    if (!isObject(value)) {
        fail(`${where} must be an object.`);
    }
    Object.keys(value).forEach((name) => {
        if (!allowed.has(name)) {
            fail(`${where}.${name} is not allowed.`);
        }
    });
};

const text = (value, where, max, {required = false} = {}) => {
    if (value === undefined || value === null) {
        if (required) {
            fail(`${where} is required.`);
        }
        return;
    }
    if (typeof value !== 'string' || !value.trim() || value.length > max) {
        fail(`${where} must be 1-${max} characters.`);
    }
};

const list = (value, where, min, max) => {
    if (!Array.isArray(value) || value.length < min || value.length > max) {
        fail(`${where} must have ${min}-${max} entries.`);
    }
    return value;
};

const pair = (value, where) => {
    if (!Array.isArray(value) || value.length !== 2 || !value.every(isNumber)) {
        fail(`${where} must be [x, y] numbers.`);
    }
    return value;
};

const range = (value, where) => {
    if (!Array.isArray(value) || value.length !== 2 || !value.every(isNumber) || !(value[0] < value[1])) {
        fail(`${where} must be [from, to] numbers with from < to.`);
    }
    return value;
};

/**
 * Splits an `at` into its line key and offset (seconds). Null when malformed.
 * @param {unknown} at
 */
const parseAt = (at) => {
    const match = typeof at === 'string' ? AT.exec(at) : null;
    if (!match) {
        return null;
    }
    const offset = match[2] === undefined ? 0 : Number(match[2]);
    return offset <= AT_MAX_OFFSET_SECONDS ? {line: match[1], offset} : null;
};

const atOf = (value, where, lineKeys, {required = false} = {}) => {
    if (value === undefined || value === null) {
        if (required) {
            fail(`${where} is required.`);
        }
        return;
    }
    const parsed = parseAt(value);
    if (!parsed) {
        fail(`${where} must be a line key, optionally "+seconds" (at most ${AT_MAX_OFFSET_SECONDS}).`);
    }
    if (!lineKeys.has(parsed.line)) {
        fail(`${where} names a line that is not in this scene: ${parsed.line}`);
    }
};

const assetId = (value, where, assets) => {
    if (typeof value !== 'string' || !ASSET_ID.test(value)) {
        fail(`${where} must be a gallery asset id.`);
    }
    assets.push(value);
};

const texOf = (value, where) => {
    const problem = texProblem(value);
    if (problem) {
        fail(`${where} ${problem}.`);
    }
};

const itemsScene = (scene, where, lineKeys) => {
    text(scene.title, `${where}.title`, MAX.title);
    list(scene.items, `${where}.items`, 1, MAX.bullets).forEach((item, index) => {
        const at = `${where}.items[${index}]`;
        onlyFields(item, new Set(['text', 'at']), at);
        text(item.text, `${at}.text`, MAX.item, {required: true});
        atOf(item.at, `${at}.at`, lineKeys);
    });
};

const SCENES = {
    title(scene, where) {
        text(scene.title, `${where}.title`, MAX.title, {required: true});
        text(scene.subtitle, `${where}.subtitle`, MAX.subtitle);
    },
    bullets: itemsScene,
    summary: itemsScene,
    diagram(scene, where, lineKeys) {
        text(scene.title, `${where}.title`, MAX.title);
        if (scene.layout !== undefined && !DIAGRAM_LAYOUTS.includes(scene.layout)) {
            fail(`${where}.layout must be one of ${DIAGRAM_LAYOUTS.join(', ')}.`);
        }
        const ids = new Set();
        list(scene.nodes, `${where}.nodes`, 1, MAX.nodes).forEach((node, index) => {
            const at = `${where}.nodes[${index}]`;
            onlyFields(node, new Set(['id', 'label']), at);
            if (typeof node.id !== 'string' || !KEY.test(node.id) || ids.has(node.id)) {
                fail(`${at}.id must be a unique name of 1-64 letters, digits, '-' or '_'.`);
            }
            ids.add(node.id);
            text(node.label, `${at}.label`, MAX.label, {required: true});
        });
        list(scene.edges === undefined ? [] : scene.edges, `${where}.edges`, 0, MAX.edges).forEach((edge, index) => {
            const at = `${where}.edges[${index}]`;
            onlyFields(edge, new Set(['from', 'to', 'label']), at);
            if (!ids.has(edge.from) || !ids.has(edge.to)) {
                fail(`${at} must join two nodes of this diagram.`);
            }
            text(edge.label, `${at}.label`, MAX.label);
        });
        list(scene.reveal === undefined ? [] : scene.reveal, `${where}.reveal`, 0, MAX.reveal).forEach((step, index) => {
            const at = `${where}.reveal[${index}]`;
            onlyFields(step, new Set(['ids', 'at']), at);
            list(step.ids, `${at}.ids`, 1, MAX.nodes).forEach((id) => {
                if (!ids.has(id)) {
                    fail(`${at}.ids names a node that is not in this diagram.`);
                }
            });
            atOf(step.at, `${at}.at`, lineKeys, {required: true});
        });
    },
    mechanism(scene, where, lineKeys) {
        text(scene.title, `${where}.title`, MAX.title);
        // Own keys only: 'constructor' or '__proto__' must not find Object's.
        const model = typeof scene.model === 'string' && Object.prototype.hasOwnProperty.call(MODELS, scene.model) ? MODELS[scene.model] : null;
        if (!model) {
            fail(`${where}.model must be one of ${Object.keys(MODELS).join(', ')}.`);
        }
        list(scene.phases === undefined ? [] : scene.phases, `${where}.phases`, 0, MAX.phases).forEach((phase, index) => {
            const at = `${where}.phases[${index}]`;
            onlyFields(phase, new Set(['phase', 'at', 'label']), at);
            if (!model.phases.includes(phase.phase)) {
                fail(`${at}.phase must be one of ${model.phases.join(', ')}.`);
            }
            atOf(phase.at, `${at}.at`, lineKeys, {required: true});
            text(phase.label, `${at}.label`, MAX.label);
        });
        list(scene.labels === undefined ? [] : scene.labels, `${where}.labels`, 0, MAX.partLabels).forEach((label, index) => {
            const at = `${where}.labels[${index}]`;
            onlyFields(label, new Set(['part', 'text', 'at']), at);
            if (!model.parts.includes(label.part)) {
                fail(`${at}.part must be one of ${model.parts.join(', ')}.`);
            }
            text(label.text, `${at}.text`, MAX.label, {required: true});
            atOf(label.at, `${at}.at`, lineKeys);
        });
        if (scene.counter !== undefined && scene.counter !== null) {
            onlyFields(scene.counter, new Set(['show', 'at']), `${where}.counter`);
            if (!model.counters.includes(scene.counter.show)) {
                fail(`${where}.counter.show must be one of ${model.counters.join(', ')}.`);
            }
            atOf(scene.counter.at, `${where}.counter.at`, lineKeys);
        }
    },
    formula(scene, where, lineKeys) {
        text(scene.title, `${where}.title`, MAX.title);
        list(scene.steps, `${where}.steps`, 1, MAX.formulaSteps).forEach((step, index) => {
            const at = `${where}.steps[${index}]`;
            onlyFields(step, new Set(['tex', 'at']), at);
            texOf(step.tex, `${at}.tex`);
            atOf(step.at, `${at}.at`, lineKeys);
        });
    },
    graph(scene, where, lineKeys) {
        text(scene.title, `${where}.title`, MAX.title);
        let f;
        try {
            f = compileFn(scene.fn);
        } catch (error) {
            if (error instanceof ExprProblem) {
                fail(`${where}.fn ${error.message}.`);
            }
            throw error;
        }
        const xr = range(scene.x, `${where}.x`);
        range(scene.y, `${where}.y`);
        if (scene.grid !== undefined && typeof scene.grid !== 'boolean') {
            fail(`${where}.grid must be true or false.`);
        }
        atOf(scene.draw_at, `${where}.draw_at`, lineKeys);
        const onCurve = (x, at) => {
            if (!isNumber(x) || x < xr[0] || x > xr[1] || Number.isNaN(f(x))) {
                fail(`${at} must be inside ${where}.x where the function has a value.`);
            }
        };
        if (scene.point !== undefined && scene.point !== null) {
            const point = scene.point;
            onlyFields(point, new Set(['x', 'show_at', 'moves']), `${where}.point`);
            onCurve(point.x, `${where}.point.x`);
            atOf(point.show_at, `${where}.point.show_at`, lineKeys);
            list(point.moves === undefined ? [] : point.moves, `${where}.point.moves`, 0, MAX.moves).forEach((move, index) => {
                const at = `${where}.point.moves[${index}]`;
                onlyFields(move, new Set(['to', 'at', 'seconds']), at);
                onCurve(move.to, `${at}.to`);
                atOf(move.at, `${at}.at`, lineKeys, {required: true});
                if (move.seconds !== undefined && (!isNumber(move.seconds) || move.seconds < 0.2 || move.seconds > 10)) {
                    fail(`${at}.seconds must be a number from 0.2 to 10.`);
                }
            });
        }
        if (scene.tangent !== undefined && scene.tangent !== null) {
            onlyFields(scene.tangent, new Set(['show_at']), `${where}.tangent`);
            atOf(scene.tangent.show_at, `${where}.tangent.show_at`, lineKeys);
        }
        if ((scene.tangent || scene.readout) && !scene.point) {
            fail(`${where}.tangent and readout need a point.`);
        }
        if (scene.readout !== undefined && scene.readout !== null) {
            const readout = scene.readout;
            onlyFields(readout, new Set(['text', 'value', 'digits', 'at']), `${where}.readout`);
            text(readout.text, `${where}.readout.text`, MAX.label);
            if (!READOUT_VALUES.includes(readout.value)) {
                fail(`${where}.readout.value must be one of ${READOUT_VALUES.join(', ')}.`);
            }
            if (readout.digits !== undefined && (!Number.isSafeInteger(readout.digits) || readout.digits < 0 || readout.digits > 3)) {
                fail(`${where}.readout.digits must be 0-3.`);
            }
            atOf(readout.at, `${where}.readout.at`, lineKeys);
        }
    },
    geometry(scene, where, lineKeys) {
        text(scene.title, `${where}.title`, MAX.title);
        const frame = scene.frame;
        if (!Array.isArray(frame) || frame.length !== 4 || !frame.every(isNumber) || !(frame[0] < frame[2]) || !(frame[1] < frame[3])) {
            fail(`${where}.frame must be [x0, y0, x1, y1] with x0 < x1 and y0 < y1.`);
        }
        const inside = ([x, y]) => x >= frame[0] && x <= frame[2] && y >= frame[1] && y <= frame[3];
        const shapes = new Map();
        list(scene.shapes, `${where}.shapes`, 1, MAX.shapes).forEach((shape, index) => {
            const at = `${where}.shapes[${index}]`;
            onlyFields(shape, new Set(['id', 'kind', 'at_xy', 'name', 'points', 'center', 'r', 'style', 'hidden']), at);
            if (typeof shape.id !== 'string' || !KEY.test(shape.id) || shapes.has(shape.id)) {
                fail(`${at}.id must be a unique name of 1-64 letters, digits, '-' or '_'.`);
            }
            if (!SHAPE_KINDS.includes(shape.kind)) {
                fail(`${at}.kind must be one of ${SHAPE_KINDS.join(', ')}.`);
            }
            if (shape.style !== undefined && !SHAPE_STYLES.includes(shape.style)) {
                fail(`${at}.style must be one of ${SHAPE_STYLES.join(', ')}.`);
            }
            if (shape.hidden !== undefined && typeof shape.hidden !== 'boolean') {
                fail(`${at}.hidden must be true or false.`);
            }
            let points;
            if (shape.kind === 'point') {
                points = [pair(shape.at_xy, `${at}.at_xy`)];
                text(shape.name, `${at}.name`, MAX.label);
            } else if (shape.kind === 'circle') {
                const center = pair(shape.center, `${at}.center`);
                if (!isNumber(shape.r) || shape.r <= 0) {
                    fail(`${at}.r must be a number over 0.`);
                }
                points = [[center[0] - shape.r, center[1] - shape.r], [center[0] + shape.r, center[1] + shape.r]];
            } else {
                const count = {segment: [2, 2], polygon: [3, 12], right_angle: [3, 3]}[shape.kind];
                points = list(shape.points, `${at}.points`, count[0], count[1]).map((point, n) => pair(point, `${at}.points[${n}]`));
            }
            if (!points.every(inside)) {
                fail(`${at} is outside ${where}.frame.`);
            }
            shapes.set(shape.id, points);
        });
        // Where each shape is after the moves so far (moves add up, a rotation
        // included). A move is: shift by `by`, then turn `rotate` degrees about
        // `about` (default: the mean of the shifted shape's points). The worker
        // draws a move the same way (front tools/video-worker, PR E3).
        const current = new Map(shapes);
        const kinds = new Map(scene.shapes.map(shape => [shape.id, shape.kind]));
        list(scene.actions === undefined ? [] : scene.actions, `${where}.actions`, 0, MAX.actions).forEach((action, index) => {
            const at = `${where}.actions[${index}]`;
            onlyFields(action, new Set(['do', 'ids', 'at', 'by', 'rotate', 'about', 'seconds', 'label', 'text', 'tex']), at);
            if (!ACTIONS.includes(action.do)) {
                fail(`${at}.do must be one of ${ACTIONS.join(', ')}.`);
            }
            atOf(action.at, `${at}.at`, lineKeys, {required: true});
            if (action.do === 'label') {
                if (action.ids !== undefined) {
                    list(action.ids, `${at}.ids`, 0, MAX.shapes).forEach((id) => {
                        if (!shapes.has(id)) {
                            fail(`${at}.ids names a shape that is not in this scene: ${id}`);
                        }
                    });
                }
                text(action.text, `${at}.text`, MAX.label, {required: true});
                if (action.tex !== undefined && typeof action.tex !== 'boolean') {
                    fail(`${at}.tex must be true or false.`);
                }
                if (action.tex) {
                    texOf(action.text, `${at}.text`);
                }
            } else {
                list(action.ids, `${at}.ids`, 1, MAX.shapes).forEach((id) => {
                    if (!shapes.has(id)) {
                        fail(`${at}.ids names a shape that is not in this scene: ${id}`);
                    }
                });
            }
            if (action.do === 'highlight' && action.label !== undefined) {
                texOf(action.label, `${at}.label`);
            }
            if (action.seconds !== undefined && (!isNumber(action.seconds) || action.seconds < 0.2 || action.seconds > 10)) {
                fail(`${at}.seconds must be a number from 0.2 to 10.`);
            }
            if (action.do === 'move') {
                const by = pair(action.by, `${at}.by`);
                if (action.rotate !== undefined && (!isNumber(action.rotate) || Math.abs(action.rotate) > 360)) {
                    fail(`${at}.rotate must be degrees from -360 to 360.`);
                }
                const about = action.about === undefined ? null : pair(action.about, `${at}.about`);
                action.ids.forEach((id) => {
                    let moved = current.get(id).map(([x, y]) => [x + by[0], y + by[1]]);
                    // A circle is kept as its bounding box, which a turn does not change.
                    if (action.rotate && kinds.get(id) !== 'circle') {
                        const c = about || [
                            moved.reduce((sum, point) => sum + point[0], 0) / moved.length,
                            moved.reduce((sum, point) => sum + point[1], 0) / moved.length
                        ];
                        const rad = (action.rotate * Math.PI) / 180;
                        moved = moved.map(([px, py]) => [
                            c[0] + ((px - c[0]) * Math.cos(rad)) - ((py - c[1]) * Math.sin(rad)),
                            c[1] + ((px - c[0]) * Math.sin(rad)) + ((py - c[1]) * Math.cos(rad))
                        ]);
                    }
                    // A tiny float error on the frame's edge is still inside.
                    moved = moved.map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]);
                    if (!moved.every(inside)) {
                        fail(`${at} moves ${id} outside ${where}.frame.`);
                    }
                    current.set(id, moved);
                });
            } else if (action.by !== undefined || action.rotate !== undefined || action.about !== undefined) {
                fail(`${at}.by, rotate and about are only for move.`);
            }
        });
    },
    steps(scene, where, lineKeys, assets) {
        text(scene.title, `${where}.title`, MAX.title);
        list(scene.steps, `${where}.steps`, 1, MAX.steps).forEach((step, index) => {
            const at = `${where}.steps[${index}]`;
            onlyFields(step, new Set(['text', 'at', 'asset_id']), at);
            text(step.text, `${at}.text`, MAX.item, {required: true});
            atOf(step.at, `${at}.at`, lineKeys);
            if (step.asset_id !== undefined && step.asset_id !== null) {
                assetId(step.asset_id, `${at}.asset_id`, assets);
            }
        });
    },
    compare(scene, where, lineKeys) {
        text(scene.title, `${where}.title`, MAX.title);
        const columns = list(scene.columns, `${where}.columns`, 2, MAX.columns);
        columns.forEach((column, index) => text(column, `${where}.columns[${index}]`, MAX.cell, {required: true}));
        list(scene.rows, `${where}.rows`, 1, MAX.rows).forEach((row, index) => {
            const at = `${where}.rows[${index}]`;
            onlyFields(row, new Set(['cells', 'at']), at);
            if (!Array.isArray(row.cells) || row.cells.length !== columns.length) {
                fail(`${at}.cells must have one cell per column.`);
            }
            row.cells.forEach((cell, n) => text(cell, `${at}.cells[${n}]`, MAX.cell, {required: true}));
            atOf(row.at, `${at}.at`, lineKeys);
        });
    },
    image_callouts(scene, where, lineKeys, assets) {
        text(scene.title, `${where}.title`, MAX.title);
        assetId(scene.asset_id, `${where}.asset_id`, assets);
        list(scene.callouts === undefined ? [] : scene.callouts, `${where}.callouts`, 0, MAX.callouts).forEach((callout, index) => {
            const at = `${where}.callouts[${index}]`;
            onlyFields(callout, new Set(['x', 'y', 'text', 'at']), at);
            if (!isNumber(callout.x) || !isNumber(callout.y) || callout.x < 0 || callout.x > 1 || callout.y < 0 || callout.y > 1) {
                fail(`${at}.x and y must be 0-1 (a share of the picture).`);
            }
            text(callout.text, `${at}.text`, MAX.label, {required: true});
            atOf(callout.at, `${at}.at`, lineKeys);
        });
    }
};

/**
 * Moves `scenes[].lines` to the top-level `lines[]` (with `scene_key`), in scene
 * order. A payload must use one form, not both.
 * @param {object} payload
 */
const normalizeLines = (payload) => {
    const inScenes = payload.scenes.some(scene => isObject(scene) && scene.lines !== undefined);
    if (!inScenes) {
        return;
    }
    if (payload.lines !== undefined) {
        fail('Write the lines either in each scene or in the top-level lines, not both.');
    }
    const lines = [];
    payload.scenes.forEach((scene, index) => {
        if (!isObject(scene)) {
            return;
        }
        const own = scene.lines === undefined ? [] : scene.lines;
        if (!Array.isArray(own)) {
            fail(`scenes[${index}].lines must be a list.`);
        }
        own.forEach((line, n) => {
            onlyFields(line, LINE_FIELDS, `scenes[${index}].lines[${n}]`);
            lines.push({key: line.key, scene_key: scene.key, text: line.text});
        });
        delete scene.lines;
    });
    payload.lines = lines;
};

/**
 * Checks an explainer payload's own fields and writes its defaults (preset,
 * aspect). The lines' text and count, the voice, the base job and the cost are
 * checked by video-job-payload.js afterwards (the same as other templates).
 * @param {object} payload
 * @returns {{assetIds: string[]}}
 */
const validateExplainer = (payload) => {
    Object.keys(payload).forEach((name) => {
        if (!TOP_FIELDS.has(name)) {
            fail(`${name} is not allowed for ${TEMPLATE}.`);
        }
    });
    if (payload.preset === undefined || payload.preset === null) {
        payload.preset = DEFAULT_PRESET;
    } else if (!PRESETS.includes(payload.preset)) {
        fail(`preset must be one of ${PRESETS.join(', ')}.`);
    }
    if (payload.aspect === undefined || payload.aspect === null) {
        payload.aspect = DEFAULT_ASPECT;
    } else if (!ASPECTS.includes(payload.aspect)) {
        fail(`aspect must be one of ${ASPECTS.join(', ')} for ${TEMPLATE}.`);
    }
    if (payload.captions !== undefined && !CAPTIONS.includes(payload.captions)) {
        fail(`captions must be one of ${CAPTIONS.join(', ')}.`);
    }
    if (payload.look !== undefined && !LOOKS.includes(payload.look)) {
        fail(`look must be one of ${LOOKS.join(', ')}.`);
    }
    // The background music is a gallery row of the tenant's BGM (front docs/planning/explainer-bgm-assets-plan.md).
    // The shape is checked here; that the row is a usable BGM is checked when the job is saved.
    if (payload.bgm_asset_id !== undefined && (typeof payload.bgm_asset_id !== 'string' || !ASSET_ID.test(payload.bgm_asset_id))) {
        fail('bgm_asset_id must be a gallery asset id.');
    }
    if (!Array.isArray(payload.scenes) || payload.scenes.length < 1) {
        fail('scenes must have at least 1 entry.');
    }
    normalizeLines(payload);
    const lines = payload.lines === undefined ? [] : payload.lines;
    if (!Array.isArray(lines)) {
        fail('lines must be a list.');
    }
    const seen = new Set();
    lines.forEach((line, index) => {
        onlyFields(line, TOP_LINE_FIELDS, `lines[${index}]`);
        // Checked again with the other templates' lines, but an `at` names a
        // line by key, so a duplicate must be told before the scenes.
        if (seen.has(line.key)) {
            fail(`lines[${index}].key is duplicated: ${line.key}`);
        }
        seen.add(line.key);
    });

    const assets = [];
    payload.scenes.forEach((scene, index) => {
        const where = `scenes[${index}]`;
        if (!isObject(scene)) {
            fail(`${where} must be an object.`);
        }
        if (!SCENE_TYPES.includes(scene.type)) {
            fail(`${where}.type must be one of ${SCENE_TYPES.join(', ')}.`);
        }
        onlyFields(scene, new Set(['key', 'type', ...SCENE_FIELDS[scene.type]]), where);
        const lineKeys = new Set(lines.filter(line => isObject(line) && line.scene_key === scene.key).map(line => line.key));
        SCENES[scene.type](scene, where, lineKeys, assets);
    });
    return {assetIds: [...new Set(assets)]};
};

/**
 * The gallery asset ids a stored explainer payload names (image_callouts
 * asset_id, steps[].asset_id). It only reads: the stored payload also carries
 * fields the server added (limits, ...), which validateExplainer refuses.
 * Keep it in step with the scene checks above (the test compares them).
 * @param {object} payload
 * @returns {string[]}
 */
const assetIdsOf = (payload) => {
    const scenes = Array.isArray(payload?.scenes) ? payload.scenes : [];
    const ids = scenes.flatMap((scene) => {
        if (scene?.type === 'image_callouts') {
            return [scene.asset_id];
        }
        return scene?.type === 'steps' && Array.isArray(scene.steps) ? scene.steps.map(step => step?.asset_id) : [];
    });
    return [...new Set(ids.filter(id => typeof id === 'string' && id))];
};

/**
 * How long past its start a scene must last for its last `at` (plus 1 s to
 * see it), given each line's start in the scene (seconds). 0 when none.
 * @param {object} scene
 * @param {Map<string, number>} lineStarts
 */
const lastAtSeconds = (scene, lineStarts) => {
    let last = 0;
    const visit = (value) => {
        if (Array.isArray(value)) {
            value.forEach(visit);
        } else if (isObject(value)) {
            Object.entries(value).forEach(([name, inner]) => {
                if ((name === 'at' || name.endsWith('_at')) && typeof inner === 'string') {
                    const parsed = parseAt(inner);
                    if (parsed && lineStarts.has(parsed.line)) {
                        const end = lineStarts.get(parsed.line) + parsed.offset + 1 + (isNumber(value.seconds) ? value.seconds : 0);
                        last = Math.max(last, end);
                    }
                } else {
                    visit(inner);
                }
            });
        }
    };
    visit(scene);
    return last;
};

module.exports = {
    TEMPLATE,
    LOOKS,
    PRESETS,
    ASPECTS,
    SCENE_TYPES,
    MODELS,
    validateExplainer,
    assetIdsOf,
    lastAtSeconds,
    parseAt
};
