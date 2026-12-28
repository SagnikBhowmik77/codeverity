import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { analyse } from '../src/analysis/analyse.ts';
import { score } from '../src/analysis/score.ts';
import { languageOf } from '../src/languages.ts';

const check = (...files: [string, string][]) => analyse(files.map(([fileName, content]) => ({ fileName, language: languageOf(fileName)!, content })), []);
const sample = (name: string): [string, string] => [name, readFileSync(new URL(`samples/${name}.txt`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')];
const at = (r: Awaited<ReturnType<typeof analyse>>) => r.findings.map((f) => `${f.line} ${f.category}`);
const calls = ({ report: r }: Awaited<ReturnType<typeof analyse>>) => r.calls.map((c) => `${r.functions[c.from].name} > ${r.functions[c.to].name}${c.sure ? '' : '?'}`).sort();

const EXPECTED: Record<string, string[]> = {
  'bad.js': ['2 unused', '3 style', '5 security', '8 security', '9 runtime', '9 security', '11 undefined', '13 runtime', '15 security'],
  'bad.ts': ['1 unused', '4 unused', '5 undefined', '6 practice', '7 runtime', '7 unused', '10 undefined', '10 security'],
  'bad.py': ['1 unused', '5 runtime', '7 unused', '10 style', '11 practice', '16 security', '17 security', '18 security', '19 practice', '21 practice'],
  'bad.java': ['4 style', '5 style', '6 unused', '7 undefined', '8 runtime', '9 security', '13 security', '14 runtime', '16 practice', '17 runtime'],
  'bad.cpp': ['6 unused', '7 security', '8 security', '9 runtime', '11 runtime', '12 security', '14 runtime', '15 undefined', '16 undefined', '17 style', '18 runtime'],
};
for (const [name, expected] of Object.entries(EXPECTED)) {
  test(`${name}: every planted problem is found on its own line`, async () => {
    const r = await check(sample(name));
    for (const e of expected) assert.ok(at(r).includes(e), `missing ${e} in ${at(r)}`);
    assert.ok(r.report.score.value < 70, String(r.report.score.value));
    assert.deepEqual(r.report.notes, []);
    const lines = sample(name)[1].split('\n');
    for (const f of r.findings) assert.equal(f.evidence, lines[f.line! - 1].trim());
  });
}

for (const name of ['good.tsx', 'good.py', 'good.java', 'good.cpp']) {
  test(`${name}: correct code gets no complaints`, async () => {
    const r = await check(sample(name));
    assert.deepEqual(r.findings, []);
    assert.equal(r.report.score.value, 100);
    assert.deepEqual(r.report.notes, []);
  });
}

test('broken code gives one syntax error per file, and a low score', async () => {
  for (const [name, code] of [['a.js', 'function f( {\n  return 1;\n}\n'], ['a.ts', 'let a: = 1;\nlet b: = 2;\n'], ['a.py', 'def f(:\n  x = \n'], ['A.java', 'class A { void f() { int x = 1 } }\n'], ['a.cpp', 'int main() {\n  return 0\n}\n']] as [string, string][]) {
    const r = await check([name, code]);
    assert.equal(r.findings.filter((f) => f.category === 'syntax').length, 1, name);
    assert.ok(r.report.score.value <= 50, `${name} ${r.report.score.value}`);
  }
});

test('comments cannot switch the checks off', async () => {
  assert.ok(at(await check(['a.js', '/* eslint-disable */\neval(x);\n'])).includes('2 security'));
  assert.ok(at(await check(['a.py', 'import os  # noqa\n'])).includes('1 unused'));
  const ts = await check(['a.ts', '// eslint-disable-next-line no-eval\nexport const a = (x: RequestInit) => eval(String(x));\n']);
  assert.deepEqual([at(ts), ts.report.notes], [['2 security'], []]);
});

test('complexity, functions, classes and lines are counted', async () => {
  const code = '# note\nclass A:\n    def f(self, x, y):\n        if x and y:\n            for i in x:\n                print(i)\n        elif y:\n            return 1\n\n        return 2\n';
  const { report } = await check(['a.py', code]);
  assert.deepEqual(report.files, [{ fileName: 'a.py', lines: 10, codeLines: 8, commentLines: 1, blankLines: 1, functions: 1, classes: 1, complexity: 6 }]);
  assert.deepEqual(report.functions, [{ name: 'A.f', fileName: 'a.py', line: 3, lines: 8, complexity: 5, params: 2, nesting: 2, runsOnLoad: false }]);
});

test('hard to follow functions are reported', async () => {
  const branches = Array.from({ length: 21 }, (_, i) => `  if (a === ${i}) { return ${i}; }`).join('\n');
  const r = await check(['a.js', `export function f(a) {\n${branches}\n  return 0;\n}\n`]);
  assert.deepEqual(r.findings.map((f) => [f.category, f.severity]), [['complexity', 'medium']]);
});

test('the code map joins calls within and across files', async () => {
  assert.deepEqual(calls(await check(
    ['app.ts', "import { save } from './db';\nclass Page {\n  open() { this.draw(); save(1); }\n  draw() { return null; }\n}\nnew Page().open();\n"],
    ['db.js', 'export function save(x) { return check(x); }\nconst check = (x) => (x ? save(x - 1) : x);\n'],
  )), ['Page.open > Page.draw', 'Page.open > save', 'check > save', 'save > check']);
  assert.deepEqual(calls(await check(['main.py', 'import tools\n\n\ndef main():\n    tools.add(1)\n    tools.shop.add(2)\n\n\nmain()\n'], ['tools.py', 'def add(x):\n    return x\n'])), ['main > add']);
  assert.deepEqual(calls(await check(['A.java', 'class A { A() { go(); } void go() { B.run(); } static A make() { return new A(); } }'], ['B.java', 'class B { static void run() { } }'])), ['A.A > A.go', 'A.go > B.run', 'A.make > A.A']);
  assert.deepEqual(calls(await check(['a.cpp', 'namespace shop { int total() { return 1; } int sort() { return 2; } }\nint A::f() { return g() + shop::total() + std::sort(); }\nint A::g() { return 1; }\n'])), ['A.f > A.g', 'A.f > total']);
});

test('an unclear call is counted, not guessed', async () => {
  const r = await check(['a.py', 'class A:\n    def go(self):\n        return 1\n\n\nclass B:\n    def go(self):\n        return 2\n\n\ndef run(x):\n    return x.go()\n']);
  assert.deepEqual([r.report.calls.length, r.report.unclearCalls], [0, 1]);
});

test('copied code is found across files, whatever the spacing', async () => {
  const body = (indent: string) => ['let sum = 0;', 'let count = 0;', 'for (const item of items) {', 'if (item.price > 10 && item.stock > 0) {', 'sum += item.price * item.stock;', 'count += 1;', '}', '}', 'return count ? sum / count : 0;'].map((l) => indent + l).join('\n');
  const r = await check(['a.js', `export function a(items) {\n${body('  ')}\n}\n`], ['b.js', `// other\nexport function b(items) {\n${body('      ')}\n}\n`]);
  assert.deepEqual(r.findings.map((f) => [f.category, f.fileName]), [['duplicate', 'b.js']]);
  assert.match(r.findings[0].issue, /a\.js line/);
});

test('masked secrets are reported once, as a security problem', async () => {
  const r = await analyse([{ fileName: 'a.py', language: 'python', content: 'password = "MASKED_SECRET"\n' }], [{ fileName: 'a.py', line: 1, kind: 'Password' }]);
  assert.deepEqual(r.findings.map((f) => [f.severity, f.issue]), [['high', 'Password written in the code']]);
});

test('every lost point is accounted for', async () => {
  for (const name of Object.keys(EXPECTED)) {
    const { score: s } = (await check(sample(name))).report;
    const lost = s.deductions.reduce((n, d) => n + d.points, 0) - s.limits.reduce((n, l) => n + l.points, 0);
    assert.equal(s.value, Math.max(0, 100 - lost));
  }
  const low = Array.from({ length: 40 }, (_, i) => ({ title: `t${i}`, severity: 'low' as const }));
  assert.deepEqual(score(low).value, 85);
  assert.deepEqual(score([]), { value: 100, deductions: [], limits: [] });
  assert.equal(score(Array(3).fill({ title: 'x', severity: 'medium' })).value, 94);
});

test('very many problems are capped in the list but all counted', async () => {
  const r = await check(['a.py', Array.from({ length: 300 }, (_, i) => `import mod${i}`).join('\n')]);
  assert.equal(r.findings.length, 20);
  assert.equal(r.report.hiddenFindings, 280);
});

test('hostile input does not break the analysis', async () => {
  const deep = await check(['a.js', `x = ${'('.repeat(20_000)}1${')'.repeat(20_000)};`], ['ok.py', 'import os\n']);
  assert.ok(deep.findings.some((f) => f.fileName === 'ok.py'));
  const big = Array.from({ length: 5 }, (_, i): [string, string] => [`${i}.java`, '{'.repeat(50_000)]);
  await check(...big);
});
