// custom-routes の道順: 固定の語の道（例 /social/ai/reminders/dispatch）が、先に書いた /:id の道に吸われないこと。
// Express は書いた順に合わせるので、/:id が先にあると dispatch が id=dispatch の read になり
// 「Validation error, cannot read socialaireminder.」（422）になった（リマインダーの dispatch）。
// ファイルの router.<method>('道') を書いた順に Express の Router へ並べ、各道に実際に要求を送って
// 答えた道が自分（または末尾の / だけ違う同じ道）かを確かめる。
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');

const ROOT = path.join(__dirname, '../../../../../../core/server');

function readRoutes(file) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    return [...source.matchAll(/\brouter\.(get|post|put|patch|del|delete)\(\s*'([^']+)'/g)].map(m => ({
        method: m[1] === 'del' ? 'delete' : m[1],
        path: m[2]
    }));
}

function samplePath(routePath) {
    return routePath.replace(/:(\w+)/g, 'sample-$1');
}

function sameRoute(a, b) {
    const strip = p => (p.length > 1 ? p.replace(/\/$/, '') : p);
    return a.method === b.method && strip(a.path) === strip(b.path);
}

function whoAnswers(router, method, url) {
    return new Promise((resolve, reject) => {
        const req = {method: method.toUpperCase(), url, headers: {}};
        const res = {answer: resolve};
        router.handle(req, res, (err) => {
            if (err) {
                reject(err);
            } else {
                resolve(null);
            }
        });
    });
}

function buildRouter(routes) {
    const router = express.Router();
    routes.forEach((route, index) => {
        router[route.method](route.path, (req, res) => res.answer(index));
    });
    return router;
}

describe('custom-routes の道順（固定の語が先の /:id に吸われない）', function () {
    for (const file of ['web/api/endpoints/admin/custom-routes.js', 'web/api/endpoints/content/custom-routes.js']) {
        it(file, async function () {
            const routes = readRoutes(file);
            assert.ok(routes.length > 5, 'router.<method>(道) を読めた');
            const router = buildRouter(routes);

            const shadowed = [];
            for (const route of routes) {
                const index = await whoAnswers(router, route.method, samplePath(route.path));
                if (index === null || !sameRoute(routes[index], route)) {
                    shadowed.push(`${route.method.toUpperCase()} ${route.path} → ${index === null ? '(どれも答えない)' : routes[index].path}`);
                }
            }
            assert.deepEqual(shadowed, []);
        });
    }

    it('GET /social/ai/reminders/dispatch は dispatch が答える（read ではない）', async function () {
        const routes = readRoutes('web/api/endpoints/admin/custom-routes.js');
        const router = buildRouter(routes);
        const index = await whoAnswers(router, 'get', '/social/ai/reminders/dispatch');
        assert.equal(routes[index].path, '/social/ai/reminders/dispatch');
        const readIndex = await whoAnswers(router, 'get', '/social/ai/reminders/abc123');
        assert.equal(routes[readIndex].path, '/social/ai/reminders/:id');
    });
});
