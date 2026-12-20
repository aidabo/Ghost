// The two small math languages of the explainer video (front repo
// docs/planning/explainer-video-plan.md §3.8, §5.3):
//
//   - `graph.fn`: a function of x in a fixed, small grammar, read by a tiny
//     recursive-descent parser (never eval / new Function). The worker and the
//     host have the same parser (front tools/video-worker/src/explainer-math.js,
//     apps/host/src/lib/ai/video/explainer/math.ts); the plan's fixtures are the
//     shared test (explainer-*.json).
//   - `formula.steps[].tex` and geometry labels: KaTeX source, checked here by an
//     allow list of commands. KaTeX itself (trust: false) runs only in the worker,
//     which refuses what it cannot read before rendering.

const FN_MAX_CHARS = 100;
const FN_MAX_NODES = 200;
const FN_MAX_DEPTH = 30;
const FUNCTIONS = ['sin', 'cos', 'tan', 'sqrt', 'abs', 'exp', 'log', 'ln'];
const CONSTANTS = {pi: Math.PI, e: Math.E};

class ExprProblem extends Error {}

const tokenize = (source) => {
    const tokens = [];
    let i = 0;
    while (i < source.length) {
        const ch = source[i];
        if (ch === ' ') {
            i += 1;
            continue;
        }
        const number = /^(\d+(\.\d+)?|\.\d+)/.exec(source.slice(i));
        if (number) {
            tokens.push({type: 'num', value: Number(number[0])});
            i += number[0].length;
            continue;
        }
        const word = /^[a-z]+/.exec(source.slice(i));
        if (word) {
            tokens.push({type: 'id', value: word[0]});
            i += word[0].length;
            continue;
        }
        if ('+-*/^()'.includes(ch)) {
            tokens.push({type: ch});
            i += 1;
            continue;
        }
        throw new ExprProblem(`unexpected character "${ch}"`);
    }
    return tokens;
};

/**
 * Parses `fn` into a tree. Grammar:
 *   expr  := term (('+' | '-') term)*
 *   term  := unary (('*' | '/') unary | <implicit> unary)*   implicit before x, a name or '('
 *   unary := ('-' | '+') unary | power
 *   power := primary ('^' unary)?                           right associative; -x^2 = -(x^2)
 *   primary := number | x | pi | e | func '(' expr ')' | '(' expr ')'
 * @param {string} source
 */
const parseFn = (source) => {
    if (typeof source !== 'string' || !source.trim() || source.length > FN_MAX_CHARS) {
        throw new ExprProblem(`must be 1-${FN_MAX_CHARS} characters`);
    }
    const tokens = tokenize(source);
    let pos = 0;
    let nodes = 0;
    const peek = () => tokens[pos];
    const take = (type) => {
        const token = tokens[pos];
        if (!token || token.type !== type) {
            throw new ExprProblem(`expected "${type}"`);
        }
        pos += 1;
        return token;
    };
    const node = (value, depth) => {
        nodes += 1;
        if (nodes > FN_MAX_NODES || depth > FN_MAX_DEPTH) {
            throw new ExprProblem('is too complex');
        }
        return value;
    };
    let expr;
    const primary = (depth) => {
        const token = peek();
        if (!token) {
            throw new ExprProblem('ends too early');
        }
        if (token.type === 'num') {
            pos += 1;
            return node({op: 'num', value: token.value}, depth);
        }
        if (token.type === '(') {
            pos += 1;
            const inner = expr(depth + 1);
            take(')');
            return inner;
        }
        if (token.type === 'id') {
            pos += 1;
            if (token.value === 'x') {
                return node({op: 'x'}, depth);
            }
            if (Object.prototype.hasOwnProperty.call(CONSTANTS, token.value)) {
                return node({op: 'num', value: CONSTANTS[token.value]}, depth);
            }
            if (FUNCTIONS.includes(token.value)) {
                take('(');
                const arg = expr(depth + 1);
                take(')');
                return node({op: 'call', name: token.value, arg}, depth);
            }
            throw new ExprProblem(`unknown name "${token.value}"`);
        }
        throw new ExprProblem('is not a formula');
    };
    let unary;
    const power = (depth) => {
        const base = primary(depth + 1);
        if (peek() && peek().type === '^') {
            pos += 1;
            return node({op: '^', a: base, b: unary(depth + 1)}, depth);
        }
        return base;
    };
    unary = (depth) => {
        const token = peek();
        if (token && (token.type === '-' || token.type === '+')) {
            pos += 1;
            const inner = unary(depth + 1);
            return token.type === '-' ? node({op: 'neg', a: inner}, depth) : inner;
        }
        return power(depth);
    };
    const term = (depth) => {
        let left = unary(depth + 1);
        for (;;) {
            const token = peek();
            if (token && (token.type === '*' || token.type === '/')) {
                pos += 1;
                left = node({op: token.type, a: left, b: unary(depth + 1)}, depth);
            } else if (token && (token.type === 'id' || token.type === '(')) {
                left = node({op: '*', a: left, b: unary(depth + 1)}, depth);
            } else {
                return left;
            }
        }
    };
    expr = (depth) => {
        if (depth > FN_MAX_DEPTH) {
            throw new ExprProblem('is too complex');
        }
        let left = term(depth + 1);
        while (peek() && (peek().type === '+' || peek().type === '-')) {
            const op = take(peek().type).type;
            left = node({op, a: left, b: term(depth + 1)}, depth);
        }
        return left;
    };
    const tree = expr(0);
    if (pos !== tokens.length) {
        throw new ExprProblem('has extra characters');
    }
    return tree;
};

const CALLS = {
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    sqrt: Math.sqrt,
    abs: Math.abs,
    exp: Math.exp,
    log: Math.log,
    ln: Math.log
};

const evaluate = (tree, x) => {
    switch (tree.op) {
    case 'num': return tree.value;
    case 'x': return x;
    case 'neg': return -evaluate(tree.a, x);
    case '+': return evaluate(tree.a, x) + evaluate(tree.b, x);
    case '-': return evaluate(tree.a, x) - evaluate(tree.b, x);
    case '*': return evaluate(tree.a, x) * evaluate(tree.b, x);
    case '/': return evaluate(tree.a, x) / evaluate(tree.b, x);
    case '^': return evaluate(tree.a, x) ** evaluate(tree.b, x);
    case 'call': return CALLS[tree.name](evaluate(tree.arg, x));
    default: return NaN;
    }
};

/**
 * Compiles `fn` to a function of x. A value that is not a finite number
 * (0 divided, sqrt of a negative, log of 0 or less) is NaN.
 * @param {string} source
 * @returns {(x: number) => number}
 */
const compileFn = (source) => {
    const tree = parseFn(source);
    return (x) => {
        const value = evaluate(tree, x);
        return Number.isFinite(value) ? value : NaN;
    };
};

// The tangent's slope by the central difference (plan §5.3, h = 1e-4). NaN when
// x ± h leaves the range or the function is not a number there.
const SLOPE_H = 1e-4;
const slopeAt = (f, x, range) => {
    if (range && (x - SLOPE_H < range[0] || x + SLOPE_H > range[1])) {
        return NaN;
    }
    const value = (f(x + SLOPE_H) - f(x - SLOPE_H)) / (2 * SLOPE_H);
    return Number.isFinite(value) ? value : NaN;
};

// KaTeX commands an explainer may use (plan §3.8). Everything else (\href,
// \url, \includegraphics, \html*, \def, \color, ...) is refused. \hl{...} is the
// theme's highlight, defined by the worker as a KaTeX macro.
const TEX_MAX_CHARS = 200;
const TEX_COMMANDS = new Set([
    'hl', 'frac', 'dfrac', 'tfrac', 'sqrt', 'xrightarrow', 'xleftarrow', 'boxed', 'to', 'rightarrow', 'leftarrow',
    'Rightarrow', 'Leftarrow', 'Leftrightarrow', 'iff', 'implies', 'mapsto', 'cdot', 'times', 'div', 'pm', 'mp',
    'left', 'right', 'big', 'Big', 'quad', 'qquad', 'le', 'leq', 'ge', 'geq', 'ne', 'neq', 'approx', 'equiv', 'sim',
    'lt', 'gt', 'infty', 'lim', 'sum', 'prod', 'int', 'partial', 'nabla', 'sin', 'cos', 'tan', 'log', 'ln', 'exp',
    'min', 'max', 'text', 'mathrm', 'mathbf', 'mathit', 'operatorname', 'overline', 'underline', 'vec', 'hat', 'bar',
    'dot', 'ddot', 'prime', 'cdots', 'ldots', 'dots', 'circ', 'degree', 'angle', 'triangle', 'perp', 'parallel',
    'square', 'in', 'notin', 'subset', 'cup', 'cap', 'forall', 'exists', 'therefore', 'because', 'begin', 'end',
    'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda',
    'mu', 'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'phi', 'varphi', 'chi', 'psi', 'omega',
    'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Phi', 'Psi', 'Omega'
]);
const TEX_SYMBOLS = new Set([',', ';', ':', '!', ' ', '{', '}', '\\', '|', '%', '#', '&', '_']);
const TEX_ENVIRONMENTS = ['aligned', 'cases', 'matrix', 'pmatrix', 'bmatrix'];

/**
 * Checks one KaTeX source. Returns null when allowed, or the reason.
 * @param {unknown} tex
 */
const texProblem = (tex) => {
    if (typeof tex !== 'string' || !tex.trim() || tex.length > TEX_MAX_CHARS) {
        return `must be 1-${TEX_MAX_CHARS} characters`;
    }
    let depth = 0;
    for (let i = 0; i < tex.length; i += 1) {
        const ch = tex[i];
        if (ch === '\\') {
            const name = /^[A-Za-z]+/.exec(tex.slice(i + 1));
            if (name) {
                if (!TEX_COMMANDS.has(name[0])) {
                    return `uses \\${name[0]}, which is not allowed`;
                }
                if (name[0] === 'begin' || name[0] === 'end') {
                    const env = /^\{([A-Za-z*]+)\}/.exec(tex.slice(i + 1 + name[0].length));
                    if (!env || !TEX_ENVIRONMENTS.includes(env[1])) {
                        return `\\${name[0]} takes only ${TEX_ENVIRONMENTS.join(', ')}`;
                    }
                }
                i += name[0].length;
                continue;
            }
            const next = tex[i + 1];
            if (next === undefined || !TEX_SYMBOLS.has(next)) {
                return 'has a backslash that is not a command';
            }
            i += 1;
            continue;
        }
        if (ch === '{') {
            depth += 1;
        } else if (ch === '}') {
            depth -= 1;
            if (depth < 0) {
                return 'has a } without {';
            }
        }
    }
    return depth === 0 ? null : 'has a { without }';
};

module.exports = {
    ExprProblem,
    parseFn,
    compileFn,
    slopeAt,
    texProblem,
    FN_MAX_CHARS,
    TEX_MAX_CHARS,
    SLOPE_H
};
