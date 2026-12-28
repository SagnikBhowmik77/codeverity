import type { Checker } from '../analysis/checker.ts';
import { SEVERITIES, type Analysis, type Finding, type SourceFile } from '../analysis/types.ts';
import type { AiReviewWork, Review, ReviewStore } from '../reviews.ts';
import { applyEdits, locate } from './evidence.ts';
import { AiError, type Ai } from './gemini.ts';
import { asker } from './meter.ts';
import { chooseFiles, docsQuestion, explainQuestion, opinionQuestion, refactorQuestion, reviewQuestion } from './prompts.ts';
import { createTutor, sharing, type Tutor } from './tutor.ts';
import type { AiFinding, Docs, Edit, Explanation, Fix, Measures, Refactor, Wording } from './types.ts';

export interface Reviewer {
  add(id: string): void;
  resume(): Promise<void>;
  idle(): Promise<void>;
  explain(review: Review, wording: Wording): Promise<Explanation>;
  document(review: Review): Promise<Docs>;
  refactor(review: Review, fileName: string, wording: Wording): Promise<Refactor>;
  tutor: Tutor;
}

const MAX_OPINIONS = 12;
const MAX_EXPLAINED = 25;
const serious = (f: Finding) => f.severity === 'critical' || f.severity === 'high';
const cut = (text: string, max = 4000) => text.trim().slice(0, max);

export function createReviewer(store: ReviewStore, checker: Pick<Checker, 'analyse'>, ai: Ai, { onDone = (_id: string) => {} } = {}): Reviewer {
  const analyseOne = (file: SourceFile, content = file.content) => checker.analyse([{ ...file, content }], []);

  // The first problem worth stopping for that the change added, or null. Numbers are ignored,
  // because a change moves lines.
  function newProblem(before: Analysis, after: Analysis): string | null {
    const key = (f: Finding) => `${f.category} ${f.issue.replace(/\d+/g, '#')}`;
    const had = new Map<string, number>();
    for (const f of before.findings) had.set(key(f), (had.get(key(f)) ?? 0) + 1);
    for (const f of after.findings) {
      const left = had.get(key(f)) ?? 0;
      if (left > 0) had.set(key(f), left - 1);
      else if (f.severity !== 'low' && f.severity !== 'info') return f.issue;
    }
    return after.report.notes.length > before.report.notes.length ? 'it could not be fully checked' : null;
  }

  async function tryEdits(file: SourceFile, before: Analysis, edits: Edit[]): Promise<{ content: string; analysis: Analysis } | { reason: string }> {
    const content = applyEdits(file.content, edits);
    if (content === null) return { reason: 'it did not match the code exactly' };
    try {
      const analysis = await analyseOne(file, content);
      const problem = newProblem(before, analysis);
      return problem ? { reason: `it caused a new problem: ${problem}` } : { content, analysis };
    } catch {
      return { reason: 'it could not be tested' };
    }
  }

  async function review(id: string, { files, findings: known, wording, rules, dismissed, changed }: AiReviewWork) {
    const { chosen, skipped } = chooseFiles(files);
    if (!chosen.length) throw new AiError('unreadable', 'nothing small enough to send');
    const byName = new Map(chosen.map((f) => [f.fileName, f]));
    const { data, model, savedAt } = await ai.ask(reviewQuestion(chosen, known, wording, rules, dismissed, changed));

    let dropped = 0;
    const seen = new Set<string>();
    const findings: AiFinding[] = [];
    const befores = new Map<string, Promise<Analysis>>();
    for (const f of data.findings.slice(0, 40)) {
      const file = byName.get(f.fileName);
      const proof = file && locate(file.content, f.quote, f.line);
      if (!file || !proof || !f.issue.trim()) {
        dropped += 1;
        continue;
      }
      const rule = rules[f.rule - 1];
      const key = `${f.fileName}:${proof.line}:${rule ? `rule ${f.rule}` : f.category}`;
      if (seen.has(key)) continue;
      seen.add(key);

      let fix: Fix | null = null;
      if (f.edits.length) {
        if (!befores.has(f.fileName)) befores.set(f.fileName, analyseOne(file));
        const tried = await tryEdits(file, await befores.get(f.fileName)!, f.edits);
        fix = 'reason' in tried ? { status: 'rejected', reason: tried.reason } : { status: 'checked', edits: f.edits };
      }
      findings.push({
        source: 'ai', category: rule ? 'rule' : f.category, severity: f.severity, issue: cut(f.issue, 300), explanation: cut(f.explanation), suggestedFix: cut(f.suggestedFix),
        fileName: f.fileName, line: proof.line, evidence: proof.text, fix, opinion: null, hint: cut(f.hint, 500), ...(rule && { rule }),
      });
    }

    let secondOpinion: { status: 'not_needed' | 'unavailable' } | { status: 'done'; model: string } = { status: 'not_needed' };
    const claims = findings.filter(serious).sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)).slice(0, MAX_OPINIONS);
    if (claims.length) {
      try {
        const about = chosen.filter((f) => claims.some((c) => c.fileName === f.fileName));
        const second = await ai.ask({ ...opinionQuestion(about, claims, wording), avoid: model });
        for (const v of second.data.verdicts) if (claims[v.number - 1]) claims[v.number - 1].opinion = { verdict: v.verdict, reason: cut(v.reason, 1000) };
        secondOpinion = { status: 'done', model: second.model };
      } catch (err) {
        // The first review is still worth showing; the report says the second look is missing.
        console.warn(`[ai] second opinion: ${(err as Error).message}`);
        secondOpinion = { status: 'unavailable' };
      }
    }
    await store.finishAi(id, findings, { model, summary: cut(data.summary), dropped, skippedFiles: skipped, secondOpinion, savedAt: savedAt ?? null });
  }

  const queue: string[] = [];
  let running: Promise<void> | null = null;
  // One at a time, which also keeps within the free limits per minute.
  async function run() {
    while (queue.length) {
      const id = queue[0];
      try {
        const work = await store.startAi(id);
        if (work) await asker.run({ userId: work.authorId, reviewId: id, tool: 'review', fresh: work.wording.fresh }, () => review(id, work));
      } catch (err) {
        console.error(`[ai] review ${id}: ${(err as Error).message}`);
        await store.updateAi(id, (s) => ({ ...s, status: 'failed', problem: err instanceof AiError ? err.problem : 'internal' })).catch(() => {});
      }
      queue.shift();
      onDone(id);
    }
    running = null;
  }

  const once = sharing();

  const reviewer: Reviewer = {
    tutor: createTutor(store, ai),
    add(id) {
      if (!queue.includes(id)) queue.push(id);
      running ??= run();
    },
    async resume() {
      try {
        for (const id of await store.waitingAi()) reviewer.add(id);
      } catch (err) {
        console.error(`[ai] could not load waiting reviews: ${(err as Error).message}`);
      }
    },
    idle: async () => { await running; },

    explain: (review, wording) => once(`explain ${review.id} ${wording.language}-${wording.level}`, async () => {
      const { chosen, skipped } = chooseFiles(review.files);
      if (!chosen.length) throw new AiError('unreadable');
      const problems = review.findings.filter((f) => chosen.some((c) => c.fileName === f.fileName)).slice(0, MAX_EXPLAINED);
      const { data, model } = await ai.ask(explainQuestion(chosen, problems, wording));
      const explanation: Explanation = {
        model,
        overview: cut(data.overview),
        files: chosen.flatMap((c) => {
          const f = data.files.find((x) => x.fileName === c.fileName);
          const last = c.content.split('\n').length;
          return f ? [{
            fileName: c.fileName, purpose: cut(f.purpose, 1000),
            parts: f.parts.filter((p) => p.startLine >= 1 && p.startLine <= last && p.endLine >= p.startLine)
              .map((p) => ({ startLine: p.startLine, endLine: Math.min(p.endLine, last), title: cut(p.title, 200), text: cut(p.text) })),
          }] : [];
        }),
        findings: data.findings.flatMap((f) => {
          const about = problems[f.number - 1];
          return about ? [{ fileName: about.fileName, line: about.line, severity: about.severity, issue: cut(f.issue, 500), why: cut(f.why), fix: cut(f.fix) }] : [];
        }),
        skippedFiles: skipped,
      };
      await store.updateAi(review.id, (s) => ({ ...s, explanations: { ...s.explanations, [`${wording.language}-${wording.level}`]: explanation } }));
      return explanation;
    }),

    document: (review) => once(`docs ${review.id}`, async () => {
      const { chosen, skipped } = chooseFiles(review.files);
      if (!chosen.length) throw new AiError('unreadable');
      const functions = review.report!.functions.filter((f) => chosen.some((c) => c.fileName === f.fileName));
      const { data, model } = await ai.ask(docsQuestion(chosen, functions.slice(0, 150).map((f) => `${f.fileName}: ${f.name}`)));
      const real = (item: { fileName: string; name: string; kind: string }) => {
        const code = chosen.find((c) => c.fileName === item.fileName)?.content;
        const word = item.kind === 'endpoint' ? item.name.split(/\s+/).pop()! : item.name.split(/\.|::/).pop()!.replace(/\(.*$/, '');
        // A router may only hold the end of the path, so its last fixed part is enough.
        return Boolean(code && word && (code.includes(word) || (item.kind === 'endpoint' && word.split('/').filter((p) => p && !/^[:{<]/.test(p)).slice(-1).some((p) => code.includes(p)))));
      };
      const items = data.items.filter(real);
      const covered = new Set(items.map((i) => `${i.fileName}\n${i.name}`));
      const docs: Docs = {
        model, items, dropped: data.items.length - items.length, skippedFiles: skipped,
        missing: functions.filter((f) => !covered.has(`${f.fileName}\n${f.name}`)).map((f) => f.name),
      };
      await store.updateAi(review.id, (s) => ({ ...s, docs }));
      return docs;
    }),

    refactor: (review, fileName, wording) => once(`refactor ${review.id} ${fileName}`, async () => {
      const original = review.files.find((f) => f.fileName === fileName)!;
      if (!chooseFiles([original]).chosen.length) throw new AiError('unreadable');
      const { chosen: others } = chooseFiles(review.files.filter((f) => f !== original), 60_000);
      const { data, model } = await ai.ask(refactorQuestion(original, others, review.findings.filter((f) => f.fileName === fileName).slice(0, 40), wording));

      const first = await analyseOne(original);
      let file: SourceFile = original;
      let analysis = first;
      const changes: Refactor['changes'] = [];
      const rejected: Refactor['rejected'] = [];
      for (const c of data.changes.slice(0, 12)) {
        const tried = await tryEdits(file, analysis, c.edits);
        if ('reason' in tried) rejected.push({ title: cut(c.title, 200), reason: tried.reason });
        else {
          file = { ...file, content: tried.content };
          analysis = tried.analysis;
          changes.push({ title: cut(c.title, 200), reason: cut(c.reason, 1500) });
        }
      }
      const measure = ({ report, findings }: Analysis): Measures => ({
        score: report.score.value, complexity: report.files[0]?.complexity ?? 0, codeLines: report.files[0]?.codeLines ?? 0,
        functions: report.functions.length, findings: findings.length + report.hiddenFindings,
      });
      const names = new Set(analysis.report.functions.map((f) => f.name));
      const refactor: Refactor = {
        model, summary: cut(data.summary), content: file.content, changes, rejected, before: measure(first), after: measure(analysis),
        removedNames: [...new Set(first.report.functions.map((f) => f.name))].filter((n) => !names.has(n)),
      };
      await store.updateAi(review.id, (s) => ({ ...s, refactors: { ...s.refactors, [fileName]: refactor } }));
      return refactor;
    }),
  };
  return reviewer;
}
