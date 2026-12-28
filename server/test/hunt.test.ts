// Every bug of the week is really there, and only where the answer says. Python runs in the same
// Pyodide the website uses.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import vm from 'node:vm';
import { bugOf, BUGS, nextMonday, weekOf, type Bug } from '../src/hunt.ts';

const fixed = (b: Bug) => b.code.split('\n').map((l, i) => (i + 1 === b.line ? b.right : l)).join('\n');
function check(language: Bug['language'], run: (code: string, call: string, expected: string) => boolean) {
  for (const b of BUGS.filter((x) => x.language === language)) {
    assert.ok(b.line > 0, `${b.id}: the wrong line is not in the code`);
    assert.equal(b.code.split('\n').filter((l) => l === b.wrong).length, 1, b.id);
    const right = (code: string) => b.proof.filter(([call, expected]) => run(code, call, expected)).length;
    assert.equal(right(fixed(b)), b.proof.length, `${b.id}: the right line does not fix it`);
    assert.ok(right(b.code) < b.proof.length, `${b.id}: there is no bug`);
  }
}
test('JavaScript bugs', () => check('javascript', (code, call, expected) => {
  const [got, want] = JSON.parse(vm.runInNewContext(`${code}\n;JSON.stringify([(${call}), (${expected})])`, {}, { timeout: 1000 }));
  return isDeepStrictEqual(got, want);
}));
test('Python bugs', async () => {
  const { loadPyodide } = await import(new URL('../../client/node_modules/pyodide/pyodide.mjs', import.meta.url).href);
  const py = await loadPyodide();
  check('python', (code, call, expected) => py.runPython(`ns = {}\nexec(${JSON.stringify(code)}, ns)\nbool(eval(${JSON.stringify(call)}, ns) == eval(${JSON.stringify(expected)}))`));
});
test('weeks', () => {
  assert.equal(new Set(BUGS.map((b) => b.id)).size, BUGS.length);
  for (const [day, week] of [['2026-12-23', '2026-W52'], ['2027-01-03', '2026-W53'], ['2027-01-04', '2027-W01'], ['2024-12-30', '2025-W01']]) assert.equal(weekOf(new Date(`${day}T12:00:00Z`)), week);
  const sunday = new Date('2026-12-27T23:59:00Z');
  assert.equal(nextMonday(sunday), '2026-12-28T00:00:00.000Z');
  assert.equal(nextMonday(new Date('2026-12-28T00:00:00Z')), '2027-01-04T00:00:00.000Z');
  assert.equal(bugOf(new Date('2026-12-21T00:00:00Z')).id, bugOf(sunday).id);
  assert.notEqual(bugOf(sunday).id, bugOf(new Date('2026-12-28T00:00:00Z')).id);
});
