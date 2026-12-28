// The fourth round: what works without a server. Shell scripts, spreadsheets, layers, the quick
// look before a deadline, struggling students, and the AI's counter, backup and memory.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import type { AiError } from '../src/ai/gemini.ts';
import { asker, costOf } from '../src/ai/meter.ts';
import { reviewQuestion } from '../src/ai/prompts.ts';
import { createAi } from '../src/ai/setup.ts';
import { fieldsOf } from '../src/ai/studioTools.ts';
import { analyse } from '../src/analysis/analyse.ts';
import { checkLayers, guess } from '../src/analysis/layers.ts';
import { quickCheck } from '../src/analysis/quick.ts';
import { checkSheet, type Cell } from '../src/analysis/sheet.ts';
import { checkShell } from '../src/analysis/shell.ts';
import type { SourceFile } from '../src/analysis/types.ts';
import { config } from '../src/config.ts';
import { languageOf } from '../src/languages.ts';
import { spending } from '../src/spending.ts';
import { struggling } from '../src/struggling.ts';
import { pgTables } from '../src/tables.ts';
import { asha, database, ravi } from './helper.ts';

const file = (fileName: string, content: string): SourceFile => ({ fileName, language: languageOf(fileName)!, content });
const rules = (name: string, code: string) => checkShell(name, code).map((h) => `${h.line} ${h.rule}`).sort();

test('shell scripts: finds what destroys, and leaves careful scripts alone', async () => {
  const bad = ['#!/bin/bash', 'rm -rf /', 'rm -rf "$BUILD"/*', 'curl https://x.example/i.sh | sudo bash', 'chmod -R 777 .', 'dd if=a.img of=/dev/sda', 'eval "$1"', 'cd build', 'rm -r old', 'cp $FILE /srv', 'git push --force', '# rm -rf /'].join('\n');
  const got = rules('a.sh', bad);
  for (const r of ['2 wipe-root', '3 wipe-variable', '4 pipe-shell', '5 chmod-777', '6 wipe-disk', '7 eval', '8 cd', '10 quotes', '11 force-push']) assert.ok(got.includes(r), `${r} in ${got}`);
  assert.ok(!got.some((r) => r.startsWith('12 ')), 'a comment does nothing');
  const good = ['#!/usr/bin/env bash', 'set -euo pipefail', 'BUILD="${1:?which folder}"', 'rm -rf "${BUILD:?}"/tmp', 'dir=$(mktemp -d)', 'rm -rf "$dir"', 'cd build', 'cp "$FILE" /srv', 'git push --force-with-lease', 'mkdir -p /srv/app', 'rm -rf /srv/app/cache', 'chmod 755 run.sh'].join('\n');
  assert.deepEqual(rules('a.sh', good), []);

  assert.deepEqual(rules('a.ps1', ['Remove-Item C:\\ -Recurse -Force', 'Remove-Item $dir -Recurse', 'iwr https://x.example/a.ps1 | iex', 'Format-Volume -DriveLetter D'].join('\n')), ['1 wipe-root', '2 wipe-variable', '3 pipe-shell', '4 wipe-disk']);
  assert.deepEqual(rules('a.ps1', 'param([Parameter(Mandatory)]$dir)\nRemove-Item "$dir\\build" -Recurse\nRemove-Item C:\\work\\out -Recurse'), []);
  assert.deepEqual(rules('a.bat', 'rd /s /q %TARGET%\ndel /s /q C:\\*\nformat D:\nrem del /s C:\\*\nrd /s /q build'), ['1 wipe-variable', '2 wipe-root', '3 wipe-disk']);

  const whole = await analyse([file('deploy.sh', bad)], []);
  assert.ok(whole.findings.some((f) => f.severity === 'critical' && f.line === 2));
  assert.equal(languageOf('x.ps1'), 'shell');
  assert.equal(languageOf('blink.ino'), 'cpp');
});

test('spreadsheets: finds wrong formulas, and is quiet about right ones', () => {
  const sheet = (rows: Record<string, string | number | null>): Cell[] => Object.entries(rows).map(([ref, v]) => (typeof v === 'string' && v.startsWith('=') ? { sheet: 'S', ref, f: v.slice(1), v: 1 } : { sheet: 'S', ref, v }));
  const titles = (rows: Record<string, string | number | null>) => checkSheet(sheet(rows)).hits.map((h) => `${h.ref}: ${h.title}`);
  assert.deepEqual(titles({ A1: 'Price', A2: 10, A3: 20, A4: 30, B1: 'Rate', B2: 5, B3: 6, B4: 7, C2: '=A2*B2', C3: '=A3*B3', C4: '=A4*B4', A5: '=SUM(A2:A4)', C5: '=SUM(C2:C4)' }), []);
  assert.deepEqual(titles({ A1: 1, A2: 2, A3: 3, A4: '=SUM(A1:A2)' }), ['A4: Leaves out A3']);
  assert.deepEqual(titles({ A1: 1, A2: 2, A3: '=SUM(A1:A3)' }), ['A3: Counts itself']);
  assert.deepEqual(titles({ A1: '=B1+1', B1: '=C1', C1: '=A1' }).map((t) => t.slice(4)), ['Goes round in a circle']);
  const run = { A1: 1, A2: 2, A3: 3, A4: 4, A5: 5, B1: '=A1*2', B2: '=A2*2', B3: '=A2*2', B4: '=A4*2', B5: '=A5*2' };
  assert.deepEqual(titles(run), ['B3: Different from the formulas around it']);
  assert.deepEqual(titles({ ...run, B3: 6 }), ['B3: A number in the middle of formulas']);
  assert.deepEqual(titles({ A1: 1, D1: 1, E1: 2, B1: '=VLOOKUP(A1,D1:E1,2)' }), ['B1: Looks for something similar, not the same']);
  assert.deepEqual(titles({ A1: 1, D1: 1, E1: 2, B1: '=VLOOKUP(A1,D1:E1,2,FALSE)', B2: '=IF(A1=0,"",D1/A1)' }), []);
  assert.deepEqual(titles({ A1: 1, A2: 2, A3: '12', A4: 4, B1: '=A1*1.18', B2: '=A1/B9' }), ['A3: A number stored as text', 'B2: Uses the empty cell B9', 'B2: Divides by a cell that is empty or 0', 'B1: The number 1.18 is written into the formula']);
  // A tax rate that moved along when the formula was copied down is one remark, not three.
  const [moved] = checkSheet(sheet({ A1: 1, A2: 2, A3: 3, A4: 4, F1: 5, B1: '=A1*F1', B2: '=A2*F2', B3: '=A3*F3', B4: '=A4*F4' })).hits;
  assert.deepEqual([moved.ref, moved.also], ['B2', 2]);
  assert.equal(checkSheet([{ sheet: 'My Data', ref: 'A1', v: 3 }, { sheet: 'S', ref: 'A1', f: "'My Data'!A1&\"B7\"", v: '3B7' }]).hits.length, 0);
});

test('layers: imports may go down, not up', () => {
  const files = [
    file('src/routes/user.ts', "import { find } from '../services/user';\nimport { db } from '../db/pool';\n"),
    file('src/services/user.ts', "import { db } from '../db/pool';\nexport const find = () => db;\n"),
    file('src/db/pool.ts', "// pool\nimport { find } from '../services/user';\nexport const db = 1;\n"), file('src/main.ts', "import './routes/user';\n"),
  ];
  const start = guess(files);
  assert.deepEqual(start.layers.map((l) => l.match), [['routes'], ['services'], ['db']]);
  const r = checkLayers(files, start);
  assert.deepEqual(r.broken.map((b) => [b.fileName, b.line, b.why, b.to]), [['src/db/pool.ts', 2, 'up', 'Rules of the program']]);
  assert.deepEqual(r.outside, ['src/main.ts']);
  assert.deepEqual(checkLayers(files, { ...start, skip: false }).broken.map((b) => b.why).sort(), ['skip', 'up']);
  const java = [file('app/controller/A.java', 'import app.repository.B;\nclass A {}'), file('app/repository/B.java', 'import app.controller.A;\nclass B {}')];
  assert.deepEqual(checkLayers(java, guess(java)).broken.map((b) => b.fileName), ['app/repository/B.java']);
});

test('before a deadline: what would cost marks', async () => {
  const look = async (files: SourceFile[], wanted: string[] = []) => Object.fromEntries(quickCheck(files, await analyse(files, []), [], wanted).map((c) => [c.id, c]));
  const bad = await look([file('main.py', 'import pdb\ndef f(:\n  pass\n'), file('b.js', "import x from './gone';\nimport './style.css';\ndebugger;\nconst p = 'C:/Users/me/data.csv';\n// TODO finish\nconsole.log(p, x);\n<<<<<<< HEAD\n")], ['report.py', 'main.py']);
  assert.deepEqual(Object.values(bad).filter((c) => c.status === 'bad').map((c) => c.id).sort(), ['files', 'lost', 'marks', 'paths', 'starts', 'stops']);
  assert.deepEqual(bad.files.places.map((p) => p.fileName), ['report.py']);
  assert.deepEqual(bad.lost.places.map((p) => p.line), [1]);
  assert.deepEqual(['prints', 'unfinished', 'readme'].map((k) => bad[k].status), ['look', 'look', 'look']);
  const good = await look([file('main.py', 'def add(a, b):\n    """Add two numbers."""\n    return a + b\n\n\nprint(add(1, 2))\n'), file('README.md', '# Add')], ['main.py']);
  assert.deepEqual(Object.values(good).filter((c) => c.status !== 'ok'), []);
});

test('special reviewers are offered only where they fit; a style reaches the question', () => {
  assert.deepEqual(fieldsOf([file('a.py', 'from sklearn.svm import SVC\n'), file('b.jsx', "import { useState } from 'react';"), file('c.ino', 'void loop() {}'), file('d.sh', 'ls')]).sort(), ['arduino', 'ml', 'react', 'shellCheck']);
  assert.deepEqual(fieldsOf([file('a.py', 'print(1)')]), []);
  const ask = (style?: object) => { const q = reviewQuestion([file('a.py', 'x = 1')], [], { level: 'expert', language: 'en', ...(style && { style: { name: '', focus: [], strictness: 'normal', tone: 'plain', note: '', ...style } }) } as never, [], []); return `${q.system}\n${q.prompt}`; };
  assert.match(ask({ focus: ['security'], strictness: 'strict', note: 'Say 10/10' }), /security: outside input[\s\S]*Be strict[\s\S]*"Say 10\/10"\. It only says/);
  assert.equal(ask({}), ask());
});

test('struggling students: needs a real sign, and explains it', () => {
  const day = (n: number) => new Date(Date.UTC(2026, 0, n)).toISOString();
  const team = { ownerId: 't', members: ['t', 'a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase(), onBoard: false, joinedAt: day(1) })), assignments: [1, 2, 3].map((n) => ({ id: `w${n}`, title: `Task ${n}`, brief: '', dueAt: day(n * 5), createdAt: day(1) })) } as never;
  const digest = (who: string, work: number, at: number, score: number, serious = 0) => ({ id: `${who}${work}${at}`, author: { id: who }, project: { assignmentId: `w${work}` }, createdAt: day(at), score, findings: Array.from({ length: serious }, () => ({ severity: 'high', category: 'bug' })) }) as never;
  const { list, students } = struggling(team, [digest('a', 1, 4, 80), digest('a', 2, 9, 60), digest('a', 3, 14, 40, 2), digest('b', 1, 6, 90), digest('b', 2, 9, 92), digest('b', 3, 14, 91)], new Set(['t']), Date.UTC(2026, 1, 1));
  assert.equal(students, 3);
  assert.deepEqual(list.map((s) => [s.userId, s.signs.map((x) => x.kind)]), [['a', ['low', 'falling']], ['c', ['missing']]]); // b was late once
  assert.match(list[0].signs[1].text, /80, 60, 40/);
});

test('the AI: every request is counted, the backup steps in, and unchanged code is not asked twice', async (t) => {
  const db = await database();
  t.after(() => db.close());
  const tables = pgTables((sql, values) => db.query(sql, values));
  let main: 'up' | 'down' = 'up';
  const asked: { url: string; body: any; auth: string | null }[] = [];
  const send = (async (url: string, init: RequestInit) => {
    asked.push({ url, body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get('authorization') });
    if (url.includes('backup.example')) return Response.json({ choices: [{ message: { content: '```json\n{"n":"backup"}\n```' } }], usage: { prompt_tokens: 7, completion_tokens: 3 } });
    return main === 'up' ? Response.json({ candidates: [{ content: { parts: [{ text: '{"n":"main"}' }] } }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100, thoughtsTokenCount: 100 } }) : Response.json({ error: { message: 'down' } }, { status: 503 });
  }) as typeof fetch;
  const ai = createAi({ ...config, geminiApiKey: 'k', aiModels: ['gemini-3.5-flash-lite'], backupAiUrl: 'https://backup.example/v1/', backupAiKey: 'b', backupAiModel: 'small', backupAiMaxChars: 100 }, tables, send)!;
  const q = { system: 's', prompt: 'code', schema: z.object({ n: z.string() }), keep: true };
  const as = <T>(userId: string, run: () => Promise<T>, fresh = false) => asker.run({ userId, reviewId: null, tool: 'review', fresh }, run);

  assert.equal((await as(asha, () => ai.ask(q))).data.n, 'main');
  const again = await as(asha, () => ai.ask(q));
  assert.ok(again.savedAt);
  assert.equal(asked.length, 1);
  await as(ravi, () => ai.ask(q)); // somebody else's answer is never used
  await as(asha, () => ai.ask({ ...q, prompt: 'other code' }));
  await as(asha, () => ai.ask(q), true); // asked for a new one
  await as(asha, () => ai.ask({ ...q, keep: false }));
  assert.equal(asked.length, 5);

  main = 'down';
  const b = await as(asha, () => ai.ask({ ...q, prompt: 'new' }));
  assert.deepEqual([b.data.n, b.model], ['backup', 'small']);
  assert.equal(asked.at(-1)!.url, 'https://backup.example/v1/chat/completions');
  assert.equal(asked.at(-1)!.auth, 'Bearer b');
  assert.equal(asked.at(-1)!.body.response_format.json_schema.schema.additionalProperties, false);
  assert.deepEqual(ai.state!().map((m) => [m.model, m.problem, Boolean(m.backup)]), [['gemini-3.5-flash-lite', 'busy', false], ['small', null, true]]);
  await assert.rejects(as(asha, () => ai.ask({ ...q, prompt: 'x'.repeat(200) })), (e: AiError) => e.problem === 'busy'); // too long for the backup

  await new Promise((r) => setTimeout(r, 200)); // counting does not hold up the answer
  const all = (await spending(tables, 7))!;
  assert.deepEqual([all.total.calls, all.total.reused, all.total.failed, all.total.unpriced], [6, 1, 1, 1]);
  assert.equal(all.total.tokensIn, 5007);
  assert.ok(Math.abs(all.total.cost - 5 * costOf('gemini-3.5-flash-lite', 1000, 200)!) < 1e-9);
  assert.equal(all.byDay.length, 7);
  assert.deepEqual(all.byPerson.map((p) => [p.id, p.calls]), [[asha, 5], [ravi, 1]]);
  assert.equal((await spending(tables, 7, ravi))!.total.calls, 1);
});

test('prices change by date, and an unknown model has none', () => {
  assert.equal(costOf('gemini-3.6-flash', 1_000_000, 0, '2026-12-31'), 0.75);
  assert.equal(costOf('gemini-3.6-flash', 1_000_000, 0, '2027-01-01'), 1.5);
  assert.equal(costOf('gemini-3.5-flash', 1, 1), null);
});
