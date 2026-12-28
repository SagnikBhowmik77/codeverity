// What is read from the code without any AI: flowcharts, tables, readiness, renaming, deleting, and
// the recorder behind the loop and recursion view.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { applyEdits } from '../src/ai/evidence.ts';
import { analyse } from '../src/analysis/analyse.ts';
import { dataModel } from '../src/analysis/datamodel.ts';
import { flow, type Step } from '../src/analysis/flow.ts';
import { launch, privacy, readiness, region, type Check } from '../src/analysis/ready.ts';
import { rename } from '../src/analysis/rename.ts';
import { prepare } from '../src/analysis/runnable.ts';
import { removal, takeBack, undoEdits, without } from '../src/changes.ts';
import { languageOf } from '../src/languages.ts';
import type { SourceFile } from '../src/analysis/types.ts';

const files = (all: Record<string, string>): SourceFile[] => Object.entries(all).map(([fileName, content]) => ({ fileName, language: languageOf(fileName)!, content }));
// A flowchart in one line: easy to compare, and easy to read when it is wrong.
const line = (steps: Step[]): string => steps.map((s) => (s.kind === 'do' ? s.lines.map((l) => l.text).join('; ')
  : s.kind === 'if' ? `if[${s.text}](${line(s.yes)})(${line(s.no)})` : s.kind === 'loop' ? `${s.after ? 'until' : 'loop'}[${s.text}](${line(s.body)})`
    : s.kind === 'choose' ? `choose[${s.text}](${s.cases.map((c) => `${c.text}: ${line(c.body)}`).join(' | ')})`
      : s.kind === 'try' ? `try(${line(s.body)})(${s.fails.map((f) => `${f.text}: ${line(f.body)}`).join(' | ')})(${line(s.always)})` : `!${s.text}`)).join('; ');
const draw = async (fileName: string, content: string, at: number) => line((await flow(files({ [fileName]: content })[0], 'f', at))!.steps);

test('flowcharts in every language with a grammar', async () => {
  assert.equal(await draw('a.py', 'def f(a):\n    if a > 1:\n        return 1\n    elif a == 0:\n        x = 2\n    else:\n        raise ValueError("x")\n    for i in range(3):\n        if i: break\n    try:\n        g()\n    except KeyError as e:\n        pass\n    finally:\n        h()\n    return x\n', 1),
    'if[a > 1](!return 1)(if[a == 0](x = 2)(!raise ValueError("x"))); loop[for i in range(3)](if[i](!break)()); try(g())(except KeyError as e: pass)(h()); !return x');
  assert.equal(await draw('a.js', 'function f(a) {\n  const b = 1;\n  while (a) { a--; }\n  if (a) return 1; else if (b) { go(); } else stop();\n  switch (b) { case 1: x(); break; default: y(); }\n  try { z(); } catch (e) { w(); } finally { v(); }\n  return b;\n}\n', 1),
    'const b = 1; loop[while a](a--); if[a](!return 1)(if[b](go())(stop())); choose[b](1: x(); !break | anything else: y()); try(z())(catch (e): w())(v()); !return b');
  assert.equal(await draw('a.js', 'const f = (x) => x * 2;\n', 1), '!return x * 2');
  assert.equal(await draw('A.java', 'class A {\n  int f(int a) {\n    switch (a) { case 1: return 1; case 2: a++; break; default: a = 0; }\n    do { a++; } while (a < 5);\n    if (a > 3) a = 1; else if (a == 2) { a = 9; } else a = 3;\n    return a;\n  }\n}\n', 2),
    'choose[a](1: !return 1 | 2: a++; !break | anything else: a = 0); until[while a < 5](a++); if[a > 3](a = 1)(if[a == 2](a = 9)(a = 3)); !return a');
  assert.equal(await draw('a.go', 'package m\nfunc f(a int) int {\n\tif x := a; x > 1 {\n\t\treturn 1\n\t} else {\n\t\ta = 2\n\t}\n\tfor i := 0; i < 3; i++ {\n\t\ta++\n\t}\n\tswitch a {\n\tcase 1:\n\t\treturn 2\n\tdefault:\n\t\ta = 1\n\t}\n\treturn a\n}\n', 2),
    'if[x := a; x > 1](!return 1)(a = 2); loop[for i := 0; i < 3; i++](a++); choose[a](1: !return 2 | anything else: a = 1); !return a');
  for (const [name, code, wanted] of [
    ['a.cpp', 'int f(int a) {\n  if (a > 1) { return 2; } else { a = 3; }\n  for (int i = 0; i < a; i++) a += i;\n  return a;\n}\n', 'if[a > 1](!return 2)(a = 3); loop[for int i = 0; i < a; i++](a += i); !return a'],
    ['a.rs', 'fn f(a: i32) -> i32 {\n    if a > 1 { return 2; } else { go(); }\n    while a < 3 { step(); }\n    a\n}\n', 'if[a > 1](!return 2)(go()); loop[while a < 3](step()); a'],
    ['a.cs', 'class A {\n  int f(int a) { if (a > 1) { return 2; } else { a = 3; }\n    foreach (var x in y) { go(x); }\n    return a; } }\n', 'if[a > 1](!return 2)(a = 3); loop[foreach var x in y](go(x)); !return a'],
    ['a.php', '<?php\nfunction f($a) {\n  if ($a > 1) { return 2; } elseif ($a == 0) { go(); } else { $a = 3; }\n  foreach ($b as $c) { echo $c; }\n  return $a;\n}\n', 'if[$a > 1](!return 2)(if[$a == 0](go())($a = 3)); loop[foreach $b as $c](echo $c); !return $a'],
    ['a.kt', 'fun f(a: Int): Int {\n  if (a > 1) { return 2 } else { go() }\n  for (i in 1..3) { step(i) }\n  return a\n}\n', 'if[a > 1](!return 2)(go()); loop[for i in 1..3](step(i)); !return a'],
    ['a.swift', 'func f(a: Int) -> Int {\n  if a > 1 { return 2 } else { go() }\n  for i in 1...3 { step(i) }\n  return a\n}\n', 'if[a > 1](!return 2)(go()); loop[for i in 1...3](step(i)); !return a'],
  ] as const) assert.equal(await draw(name, code, name === 'a.cs' || name === 'a.php' ? 2 : 1), wanted, name);
});

test('tables and how they point at each other', () => {
  const { tables, links } = dataModel(files({
    's.sql': 'create table public.users (id uuid primary key, name text not null, note varchar(20) default \'a, b\');\n-- create table no (id int);\ncreate table orders (id int, user_id uuid not null references public.users (id) on delete cascade, primary key (id));\ncreate table lines (order_id int, foreign key (order_id) references orders (id));\n',
    'models.py': 'class Author(models.Model):\n    name = models.CharField(max_length=5)\n\nclass Book(models.Model):\n    author = models.ForeignKey("Author", on_delete=models.CASCADE, null=True)\n',
    'alchemy.py': 'class Team(Base):\n    __tablename__ = "teams"\n    id = Column(Integer, primary_key=True)\n\nclass Player(Base):\n    __tablename__ = "players"\n    id: Mapped[int] = mapped_column(primary_key=True)\n    team_id = Column(Integer, ForeignKey("teams.id"), nullable=False)\n',
    'u.js': 'const userSchema = new mongoose.Schema({\n  name: { type: String, required: true },\n  posts: [{ type: mongoose.Schema.Types.ObjectId, ref: "Post" }],\n});\nconst postSchema = new Schema({ title: String });\nconst User = mongoose.model("User", userSchema);\nconst Post = mongoose.model("Post", postSchema);\n',
    'Order.java': '@Entity\npublic class Bill {\n  @Id private Long id;\n  @ManyToOne(fetch = FetchType.LAZY) private Shop shop;\n}\n@Entity class Shop { @Id private Long id; private String name; }\n',
    'p.prisma': 'model Pet {\n  id Int @id\n  owner Owner @relation(fields: [ownerId], references: [id])\n  ownerId Int\n  tags String[]\n}\nmodel Owner {\n  id Int @id\n  pets Pet[]\n}\n',
  }));
  assert.deepEqual(tables.map((t) => `${t.kind} ${t.name}`), ['SQL users', 'SQL orders', 'SQL lines', 'Django Author', 'Django Book', 'SQLAlchemy teams', 'SQLAlchemy players', 'Mongoose User', 'Mongoose Post', 'JPA Bill', 'JPA Shop', 'Prisma Pet', 'Prisma Owner']);
  assert.deepEqual(links.map((l) => `${tables[l.from].name}.${l.column} → ${tables[l.to].name}${l.many ? '*' : ''}`), ['orders.user_id → users', 'lines.order_id → orders', 'Book.author → Author', 'players.team_id → teams', 'User.posts → Post*', 'Bill.shop → Shop', 'Pet.owner → Owner']);
  assert.deepEqual(tables[0].columns.map((c) => [c.name, c.type, c.key, c.optional]), [['id', 'uuid', true, false], ['name', 'text', false, false], ['note', 'varchar(20)', false, true]]);
  assert.equal(tables[1].columns[0].key, true);
});

const state = (list: Check[], id: string) => list.find((c) => c.id === id)!;
test('launch, readiness, privacy and region point at the right lines, and stay quiet on clean code', () => {
  const messy = files({
    'app.py': 'import os\nfrom flask import Flask, request\napp = Flask(__name__)\nKEY = os.environ["PAY_KEY"]\n# print("old")\n@app.route("/join", methods=["POST"])\ndef join():\n    email = request.form["email"]\n    password = request.form["password"]\n    print(email)\n    db.execute("insert into users", email, password)\n    now = datetime.now()\n    return f"${price}"\napp.run(debug=True)\n# TODO: hash it\n',
    'api.js': 'const base = "http://localhost:3000";\nconst live = process.env.API ?? "http://localhost:4000";\nconst key = "rzp_test_abc";\napp.use(cors());\ntry { go(); } catch (e) {}\n',
  });
  const l = launch(messy, [{ fileName: 'app.py', line: 3, kind: 'a password' }]);
  assert.equal(state(l, 'secrets').state, 'fix');
  assert.deepEqual(state(l, 'debug').places.map((p) => p.line), [10]);
  assert.deepEqual(state(l, 'debug-mode').places.map((p) => p.line), [14]);
  assert.deepEqual(state(l, 'localhost').places.map((p) => p.line), [1]);
  assert.deepEqual(state(l, 'settings').places.map((p) => p.code), ['PAY_KEY', 'API']);
  for (const id of ['test-keys', 'open', 'later', 'empty', 'health']) assert.notEqual(state(l, id).state, 'ok', id);

  const p = privacy(messy);
  assert.deepEqual(p.data.map((d) => d.name), ['Email address', 'Password']);
  assert.deepEqual(p.data[0].places.collected.map((x) => x.line), [8]);
  assert.deepEqual(p.data[0].places.logged.map((x) => x.line), [10]);
  assert.deepEqual(p.data[0].places.stored.map((x) => x.line), [11]);
  assert.equal(state(p.checks, 'hash').state, 'fix');
  assert.equal(state(region(messy), 'zone').state, 'fix');
  assert.equal(state(region(messy), 'money').state, 'look');

  assert.equal(state(readiness(messy), 'readme').state, 'fix');
  assert.equal(state(readiness(messy), 'setup').state, 'unknown');
  const tidy = files({
    'README.md': `# Shop\n${'A small shop for books. '.repeat(20)}\n## Setup\nnpm install\nLive: https://shop.vercel.app\n![shop](a.png)\nMIT licence. Needs PAY_KEY.\n`,
    'src/pay.ts': 'export const pay = (n: number) => n * 2;\nconst key = process.env.PAY_KEY;\n', 'test/pay.test.ts': 'console.log(1);\n', 'package.json': '{}', '.github/workflows/ci.yml': 'on: push\n',
  });
  assert.deepEqual(readiness(tidy).map((c) => [c.id, c.state]), ['readme', 'setup', 'demo', 'picture', 'tests', 'packages', 'env', 'licence', 'ci'].map((id) => [id, 'ok']));
  assert.deepEqual(launch(tidy, []).filter((c) => c.state !== 'ok').map((c) => c.id), ['health']);
  assert.deepEqual(privacy(tidy), { data: [], checks: [] });
  assert.ok(region(tidy).every((c) => c.state === 'ok'));
});

test('names change everywhere they belong, and nowhere else', async () => {
  const all = files({
    'a.ts': 'export function calc(x: number) {\n  const o = { x };\n  return o.x + x;\n}\n', 'b.ts': 'import { calc } from "./a";\nconst note = "calc";\ncalc(1);\n',
    'p.py': 'def f(q, n=1):\n    t = q\n    return t + n\n\ndef g():\n    t = 5\n    return t\n\nf(1, n=2)\n', 'q.py': 'from p import f\n',
  });
  const r = await rename(all, [
    { fileName: 'a.ts', line: 1, old: 'calc', new: 'addTwice' }, { fileName: 'a.ts', line: 1, old: 'x', new: 'amount' }, { fileName: 'a.ts', line: 1, old: 'addTwice', new: 'class' },
    { fileName: 'p.py', line: 2, old: 't', new: 'total' }, { fileName: 'p.py', line: 1, old: 'n', new: 'count' }, { fileName: 'p.py', line: 1, old: 'f', new: 'compute' }, { fileName: 'p.py', line: 1, old: 'q', new: 'total' }]);
  const now = Object.fromEntries(r.files.map((f) => [f.fileName, f.content]));
  assert.equal(now['a.ts'], 'export function addTwice(amount: number) {\n  const o = { x: amount };\n  return o.x + amount;\n}\n');
  assert.equal(now['b.ts'], 'import { addTwice } from "./a";\nconst note = "calc";\naddTwice(1);\n');
  assert.equal(now['p.py'], all[2].content.replace('    t = q\n    return t + n', '    total = q\n    return total + n'));
  assert.deepEqual(r.refused.map((x) => x.old), ['addTwice', 'n', 'f', 'q']);
});

test('deleting: evidence first, whole lines only, and it can be taken back', async () => {
  const code = 'import os\n\ndef used():\n    return 1\n\n# Old way.\n@cached\ndef old(a):\n    return a\n\ndef unused(b):\n    return b\n\nprint(used())\nnames = ["old"]\n';
  const all = files({ 'm.py': code });
  const { report } = await analyse(all, []);
  const at = (name: string) => report.functions.findIndex((f) => f.name === name);
  assert.equal((await removal(all, report, at('used'))).verdict, 'no');
  const old = await removal(all, report, at('old'));
  assert.deepEqual([old.verdict, old.from, old.to, old.uses.map((u) => u.how)], ['careful', 6, 9, ['text']]);
  const e = await removal(all, report, at('unused'));
  assert.equal(e.verdict, 'safe');
  const left = without(all[0], report, at('unused'), e.from, e.to)!;
  assert.equal(left, code.replace('def unused(b):\n    return b\n\n', ''));
  assert.equal(undoEdits('m.py', code, left).reduce<string | null>((s, x) => s && applyEdits(s, [x]), left), code);
  assert.equal(takeBack(new Map([['m.py', code]]), undoEdits('m.py', code, left)), null); // it is still there
  // The rest may change in between.
  assert.equal(undoEdits('m.py', code, left).reduce<string | null>((s, x) => s && applyEdits(s, [x]), left.replace('import os', 'import sys')), code.replace('import os', 'import sys'));

  const js = files({ 'a.js': 'const a = () => 1, b = () => 2;\nlist.map((x) => x + 1);\n' });
  const r = (await analyse(js, [])).report;
  r.functions.forEach((_, i) => assert.equal(without(js[0], r, i, r.functions[i].line, r.functions[i].line), null));
});

test('taking back works for changes at any place in a file', () => {
  const rows = Array.from({ length: 40 }, (_, i) => (i % 3 ? '  same();' : `line ${i}`));
  let seed = 7;
  const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let round = 0; round < 300; round += 1) {
    const next = [...rows];
    for (let k = 0; k <= random(4); k += 1) { const at = random(next.length); if (random(2)) next.splice(at, random(3)); else next.splice(at, 0, `new ${random(99)}`, '  same();'); }
    const [before, after] = [rows.join('\n'), next.join('\n')];
    if (before === after) continue;
    const back = undoEdits('x', before, after).reduce<string | null>((s, x) => s && applyEdits(s, [x]), after);
    assert.ok(back === before || back === null, `round ${round}`);
    assert.notEqual(back, null, `round ${round}`);
  }
});

test('the recorder follows calls without changing what the code does', () => {
  const code = `function fact(n) { if (n <= 1) return 1; return n * fact(n - 1); }
const dbl = (x) => x * 2;
const obj = (x) => ({ x });
function* gen(n) { yield n; }
class A { constructor(v) { this.v = v; } get w() { return this.v; } sum(k) { for (const i of [1, 2]) k += i; return k } }
class B extends A { constructor(v) { super(v); this.z = 1; } }
function none() {}
function strict() { 'use strict'; return; }
const nested = (a) => (b) => a + b;
function asi() { return [1, 2].map((x) => { if (x) return x + 1; else return 0 }) }
function throws() { throw new Error('no'); }
let caught = 0; try { throws(); } catch { caught = 1; }
`;
  const ask = 'JSON.stringify([fact(4), dbl(3), obj(1), [...gen(2)], new B(5).w, new A(1).sum(0), none(), strict(), nested(1)(2), asi(), caught])';
  const calls: { name: string; up: number; gave?: unknown; args: unknown[] }[] = [];
  const open: number[] = [];
  const note = Object.assign(() => {}, {
    in: (_: number, name: string, vars: [string, () => unknown][]) => { calls.push({ name, up: open.at(-1) ?? -1, args: vars.map(([, get]) => get()) }); open.push(calls.length - 1); },
    out: () => { open.pop(); }, gives: (v: unknown) => { calls[open.at(-1)!].gave = v; return v; },
    run(l: number, name: string, vars: [string, () => unknown][], work: () => unknown) { note.in(l, name, vars); try { return note.gives(work()); } finally { note.out(); } },
  });
  const run = (trace: boolean) => vm.runInNewContext(`${prepare(files({ 'a.js': code }), trace)[0].code};${ask}`, { __t: note, exports: {} });
  assert.equal(run(true), run(false));
  assert.equal(open.length, 0);
  const facts = calls.filter((c) => c.name === 'fact');
  assert.deepEqual(facts.map((c) => [c.args[0], c.gave]), [[4, 24], [3, 6], [2, 2], [1, 1]]);
  assert.equal(calls[facts[1].up], facts[0]);
});
