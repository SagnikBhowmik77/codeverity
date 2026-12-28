// The most memory that the largest allowed submission can need, with the whole server loaded.
// Free hosting has 512 MB. Run it with the same options as "npm start":
//   node --liftoff-only --max-semi-space-size=8 --optimize-for-size scripts/measure-memory.ts [language ending, or "mixed"] [limit in MB] [health]
import '../src/app.ts';
import { createChecker } from '../src/analysis/checker.ts';
import { languageOf } from '../src/languages.ts';
import { memoryReviewStore } from '../src/reviews.ts';

const CODE: Record<string, string> = {
  js: 'export function fN(a, b) { if (a > b && a) { return a * N; } for (let i = 0; i < b; i++) { a += i; } return a; }\n',
  ts: 'export function fN(a: number, b: number): number { if (a > b) { return a * N; } return b; }\n',
  tsx: 'export function FN({ a }: { a: number }) { return a > N ? <p className="x">{a}</p> : null; }\n',
  py: 'def fN(a, b):\n    if a > b:\n        return a * N\n    return b\n\n',
  java: 'class CN { int f(int a, int b) { if (a > b) { return a * N; } return b; } }\n',
  cpp: 'int fN(int a, int b) { if (a > b) { return a * N; } return b; }\n',
  cs: 'class CN { int F(int a, int b) { if (a > b) { return a * N; } return b; } }\n',
  go: 'func fN(a int, b int) int { if a > b { return a * N }; return b }\n',
  rs: 'fn fN(a: i32, b: i32) -> i32 { if a > b { return a * N; } b }\n',
  kt: 'fun fN(a: Int, b: Int): Int { if (a > b) { return a * N }; return b }\n',
  swift: 'func fN(_ a: Int, _ b: Int) -> Int { if a > b { return a * N }; return b }\n',
  php: '<?php function fN($a, $b) { if ($a > $b) { return $a * N; } return $b; } ?>\n',
};
const [which = 'mixed', limit = '0', view] = process.argv.slice(2);
const endings = which === 'mixed' ? Object.keys(CODE) : [which];
// Ten files of 200 KB: the most that one submission may hold.
const files = Array.from({ length: 10 }, (_, i) => {
  const ending = endings[i % endings.length]!;
  let content = '';
  for (let n = i * 10_000; ; n++) {
    const next = CODE[ending]!.replaceAll('N', String(n));
    if (content.length + next.length > 199_000) break;
    content += next;
  }
  const fileName = `file${i}.${ending}`;
  return { fileName, language: languageOf(fileName)!, content };
});

let peak = 0;
const look = () => { peak = Math.max(peak, process.memoryUsage().rss); };
look();
const before = peak;
const timer = setInterval(look, 25);
const started = Date.now();
const checker = createChecker(memoryReviewStore());
const work = view === 'health' ? checker.health(files).then((h) => `health view, ${h.items.length} items`) : checker.analyse(files, []).then((r) => `score ${r.report.score.value}, ${r.report.notes.length} notes`);
const said = await work.catch((err: Error) => `FAILED: ${err.message}`);
clearInterval(timer);
const after = process.memoryUsage().rss;
await checker.close();
const mb = (n: number) => Math.round(n / 1_048_576);
console.log(`${which}: ${mb(before)} MB before, ${mb(peak)} MB at most, ${mb(after)} MB after, ${((Date.now() - started) / 1000).toFixed(1)} s, ${said}`);
process.exit(said.startsWith('FAILED') || (Number(limit) && mb(peak) > Number(limit)) ? 1 : 0);
