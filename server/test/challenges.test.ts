// Every daily challenge really has a bug, and its solution really fixes it. Python runs in the same
// Pyodide the website uses.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import vm from 'node:vm';
import { CHALLENGES, challengesOf, type Challenge } from '../src/challenges.ts';

function check(list: Challenge[], run: (code: string, call: string, expected: string) => boolean) {
  for (const c of list) {
    const right = (code: string) => c.cases.filter(([call, expected]) => run(code, call, expected)).length;
    assert.equal(right(c.solution), c.cases.length, `${c.id}: the solution fails`);
    assert.ok(right(c.code) < c.cases.length, `${c.id}: there is nothing to fix`);
  }
}

test('JavaScript challenges', () => {
  check(CHALLENGES.javascript, (code, call, expected) => {
    try {
      const [got, want] = JSON.parse(vm.runInNewContext(`${code}\n;JSON.stringify([(${call}), (${expected})])`, {}, { timeout: 1000 }));
      return isDeepStrictEqual(got, want);
    } catch { return false; }
  });
});

test('Python challenges', async () => {
  const { loadPyodide } = await import(new URL('../../client/node_modules/pyodide/pyodide.mjs', import.meta.url).href);
  const py = await loadPyodide();
  check(CHALLENGES.python, (code, call, expected) => {
    try { return py.runPython(`ns = {}\nexec(${JSON.stringify(code)}, ns)\nbool(eval(${JSON.stringify(call)}, ns) == eval(${JSON.stringify(expected)}))`); } catch { return false; }
  });
});

test('there is one of each every day, and ids are unique', () => {
  const ids = [...CHALLENGES.python, ...CHALLENGES.javascript].map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(challengesOf('2026-12-23').length, 2);
  assert.notEqual(challengesOf('2026-12-23')[0].id, challengesOf('2026-12-24')[0].id);
});
