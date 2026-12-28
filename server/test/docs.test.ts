// The documents have to keep up with the code: every route is in docs/API.md, every table in
// docs/DATABASE.md, and nothing is listed there that does not exist.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
// Where app.ts puts each file of routes.
const AT: Record<string, string> = {
  admin: '/api/admin', community: '/api/community', connections: '/api/connections', learn: '/api/reviews', marking: '/api/teams', me: '/api/me',
  more: '/api/reviews', people: '/api/me', public: '/api/public', reviews: '/api/reviews', shared: '/api/shared', structure: '/api/reviews',
  studio: '/api/me', teams: '/api/teams', teamwork: '/api/teams', toolbox: '/api/me', tools: '/api/reviews',
};

test('docs/API.md lists every route, and only real ones', () => {
  // These are not written as router.get(...) in the files below.
  const real = new Set(['GET /api/health', 'POST /api/me/tools/photo', 'POST /api/reviews', 'GET /api/v1/reviews', 'POST /api/v1/reviews', 'GET /api/v1/reviews/:id']);
  for (const file of readdirSync(new URL('../src/routes', import.meta.url))) {
    const base = AT[file.replace('.ts', '')];
    assert.ok(base, `${file} is new: say in this test where it is mounted`);
    for (const [, method, path] of read(`../src/routes/${file}`).matchAll(/router\.(get|post|put|patch|delete)\('([^']+)'/g)) {
      real.add(`${method!.toUpperCase()} ${path === '/:kind/:id' ? '/api/hooks' : base}${path === '/' ? '' : path}`);
    }
  }
  const listed = [...read('../../docs/API.md').matchAll(/^\| (GET|POST|PUT|PATCH|DELETE) \| `([^`]+)` \|/gm)].map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual([...real].filter((r) => !listed.includes(r)), [], 'missing from docs/API.md');
  assert.deepEqual(listed.filter((r) => !real.has(r)), [], 'in docs/API.md, but not in the code');
});

test('docs/DATABASE.md lists every table, and only real ones', () => {
  const real = new Set<string>();
  for (const file of readdirSync(new URL('../../db', import.meta.url))) {
    for (const [, name] of read(`../../db/${file}`).matchAll(/create table if not exists public\.(\w+)/g)) real.add(name!);
  }
  const listed = [...read('../../docs/DATABASE.md').split('## Functions')[0]!.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]!);
  assert.deepEqual([...listed].sort(), [...real].sort());
});
