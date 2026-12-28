// How often is CodeVerity right? Gives it small programs that each have one known mistake, and the
// same programs with the mistake repaired, and counts what it says. The result is shown on /accuracy.
// Run it with: node --env-file=.env scripts/measure-accuracy.ts [--ai]
import { mkdirSync, writeFileSync } from 'node:fs';
import { createGemini } from '../src/ai/gemini.ts';
import { createReviewer } from '../src/ai/reviewer.ts';
import { createChecker } from '../src/analysis/checker.ts';
import { CHALLENGES } from '../src/challenges.ts';
import { config } from '../src/config.ts';
import { diffLines } from '../src/diff.ts';
import { languageOf } from '../src/languages.ts';
import { memoryReviewStore, type Review } from '../src/reviews.ts';

type Program = { name: string; topic: string; bad: string; good: string };
// Dangerous code, next to the small bugs of the daily challenges.
const DANGEROUS: Program[] = [
  { name: 'find_user.py', topic: 'security', bad: 'def find_user(db, name):\n    query = "SELECT id FROM users WHERE name = \'" + name + "\'"\n    return db.execute(query).fetchone()\n', good: 'def find_user(db, name):\n    query = "SELECT id FROM users WHERE name = ?"\n    return db.execute(query, (name,)).fetchone()\n' },
  { name: 'calculate.py', topic: 'security', bad: 'def calculate(text):\n    return eval(text)\n', good: 'import ast\n\ndef calculate(text):\n    return ast.literal_eval(text)\n' },
  { name: 'backup.py', topic: 'security', bad: 'import subprocess\n\ndef backup(folder):\n    subprocess.run("tar czf backup.tgz " + folder, shell=True, check=True)\n', good: 'import subprocess\n\ndef backup(folder):\n    subprocess.run(["tar", "czf", "backup.tgz", "--", folder], check=True)\n' },
  { name: 'passwords.py', topic: 'security', bad: 'import hashlib\n\ndef store_password(password):\n    return hashlib.md5(password.encode()).hexdigest()\n', good: 'import hashlib\nimport os\n\ndef store_password(password):\n    salt = os.urandom(16)\n    return salt + hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1)\n' },
  { name: 'restore.py', topic: 'security', bad: 'import pickle\n\ndef restore(request):\n    return pickle.loads(request.body)\n', good: 'import json\n\ndef restore(request):\n    return json.loads(request.body)\n' },
  { name: 'save.py', topic: 'runtime', bad: 'def save(rows, path):\n    try:\n        with open(path, "w") as f:\n            f.writelines(rows)\n    except:\n        pass\n', good: 'def save(rows, path):\n    with open(path, "w") as f:\n        f.writelines(rows)\n' },
  { name: 'comment.js', topic: 'security', bad: "export function showComment(comment) {\n  document.querySelector('#comments').innerHTML = comment.text;\n}\n", good: "export function showComment(comment) {\n  document.querySelector('#comments').textContent = comment.text;\n}\n" },
  { name: 'token.js', topic: 'security', bad: "export function resetToken() {\n  return Math.random().toString(36).slice(2);\n}\n", good: "import { randomBytes } from 'node:crypto';\n\nexport function resetToken() {\n  return randomBytes(32).toString('hex');\n}\n" },
  { name: 'upload.js', topic: 'runtime', bad: "export async function saveAll(items, save) {\n  items.forEach(async (item) => {\n    await save(item);\n  });\n  return 'saved';\n}\n", good: "export async function saveAll(items, save) {\n  for (const item of items) {\n    await save(item);\n  }\n  return 'saved';\n}\n" },
  { name: 'compare.js', topic: 'bug', bad: "export function isAdmin(user) {\n  if (user.role = 'admin') return true;\n  return false;\n}\n", good: "export function isAdmin(user) {\n  return user.role === 'admin';\n}\n" },
];
const programs: Program[] = [
  ...DANGEROUS,
  ...CHALLENGES.python.map((c) => ({ name: `${c.id.replace(/-/g, '_')}.py`, topic: c.topic, bad: `# ${c.task}\n${c.code}`, good: `# ${c.task}\n${c.solution}` })),
  ...CHALLENGES.javascript.map((c) => ({ name: `${c.id.replace(/-/g, '_')}.js`, topic: c.topic, bad: `// ${c.task}\n${c.code}`, good: `// ${c.task}\n${c.solution}` })),
];
// The lines that the repair changes: that is where the mistake is.
function wrongLines(p: Program): number[] {
  const lines: number[] = [];
  let at = 1;
  for (const part of diffLines(p.bad, p.good)) {
    if (part.type === 'out') part.lines.forEach((_, i) => lines.push(at + i));
    else if (part.type === 'in') lines.push(at);
    if (part.type !== 'in') at += part.lines.length;
  }
  return lines;
}

const useAi = process.argv.includes('--ai');
if (useAi && !config.geminiApiKey) throw new Error('GEMINI_API_KEY is not set');
const store = memoryReviewStore();
const checker = createChecker(store, { onDone: (id) => reviewer?.add(id) });
const reviewer = useAi ? createReviewer(store, checker, createGemini({ apiKey: config.geminiApiKey, models: config.aiModels })) : null;
const AT_ONCE = 14; // programs in one review, to spend few requests
const read = async (which: 'bad' | 'good'): Promise<Review[]> => {
  const out: Review[] = [];
  for (let i = 0; i < programs.length; i += AT_ONCE) {
    const files = programs.slice(i, i + AT_ONCE).map((p) => ({ fileName: p.name, language: languageOf(p.name)!, content: p[which] }));
    const id = await store.create('measure', { project: { name: `${which} ${i}` }, files, maskedSecrets: [], ...(useAi && { ai: { level: 'intermediate' as const, language: 'en' as const } }) });
    checker.add(id);
    await checker.idle();
    await reviewer?.idle();
    const review = (await store.get('measure', id))!;
    if (useAi && review.ai?.status !== 'done') throw new Error(`The AI could not finish: ${JSON.stringify(review.ai)}`);
    out.push(review);
  }
  return out;
};
const bad = (await read('bad')).flatMap((r) => r.findings);
const good = (await read('good')).flatMap((r) => r.findings);
const serious = (f: { severity: string; opinion?: { verdict: string } | null }) => ['critical', 'high', 'medium'].includes(f.severity) && f.opinion?.verdict !== 'disagree';
const hits = (p: Program, source?: string) => bad.some((f) => f.fileName === p.name && f.severity !== 'info' && (!source || f.source === source) && wrongLines(p).some((l) => f.line !== null && Math.abs(f.line - l) <= 1));
const alarms = (source?: string) => new Set(good.filter((f) => serious(f) && (!source || f.source === source)).map((f) => f.fileName)).size;
const row = (source?: string) => ({ found: programs.filter((p) => hits(p, source)).length, falseAlarms: alarms(source) });
const topics = [...new Set(programs.map((p) => p.topic))].map((topic) => { const list = programs.filter((p) => p.topic === topic); return { topic, programs: list.length, found: list.filter((p) => hits(p)).length }; });
const result = { measuredAt: new Date().toISOString(), programs: programs.length, all: row(), automatic: row('static'), ai: useAi ? row('ai') : null, model: useAi ? config.aiModels[0] : null, topics, missed: programs.filter((p) => !hits(p)).map((p) => p.name) };
mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
writeFileSync(new URL('../data/accuracy.json', import.meta.url), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 1));
console.log('False alarms:', good.filter(serious).map((f) => `${f.source} ${f.fileName}:${f.line} ${f.issue}`));
await checker.close?.();
process.exit(0);
