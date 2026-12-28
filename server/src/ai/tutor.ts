import { randomUUID } from 'node:crypto';
import { AiError, type Ai } from './gemini.ts';
import type { Review, ReviewStore, SavedFinding } from '../reviews.ts';
import { locate } from './evidence.ts';
import { assignmentQuestion, markQuestion, practiceQuestion, reproQuestion, spotQuestion, testsQuestion, vivaQuestion } from './learnPrompts.ts';
import { chooseFiles } from './prompts.ts';
import type { Assignment, Case, Exercise, Learn, Repro, TestSet, Viva, Wording } from './types.ts';

export interface Tutor {
  askViva(review: Review, wording: Wording): Promise<Viva>;
  markViva(review: Review, answers: string[], wording: Wording): Promise<Viva>;
  match(review: Review, brief: string, wording: Wording): Promise<Assignment>;
  writeTests(review: Review, fileName: string): Promise<TestSet>;
  reproduce(review: Review, finding: SavedFinding): Promise<Repro>;
  practise(review: Review, finding: SavedFinding, wording: Wording): Promise<Exercise>;
  setPractice(review: Review, id: string, state: Exercise['state']): Promise<void>;
}

// Two clicks on the same button share one request.
export function sharing() {
  const asking = new Map<string, Promise<unknown>>();
  return function once<T>(key: string, work: () => Promise<T>): Promise<T> {
    const busy = asking.get(key) ?? work().finally(() => asking.delete(key));
    asking.set(key, busy);
    return busy as Promise<T>;
  };
}

const MAX_EXERCISES = 20;
const cut = (text: string, max = 4000) => text.trim().slice(0, max);
const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
const tidy = (c: Case): Case => ({ name: cut(c.name, 200), setup: cut(c.setup), call: cut(c.call, 1000).replace(/;$/, ''), outcome: c.outcome, expected: cut(c.expected, 2000).replace(/;$/, '') });

export function createTutor(store: ReviewStore, ai: Ai): Tutor {
  const once = sharing();
  const save = (review: Review, change: (l: Learn) => Partial<Learn>) =>
    store.updateAi(review.id, (s) => ({ ...s, learn: { ...s.learn, ...change(s.learn ?? {}) } }));
  function readable(review: Review) {
    const { chosen, skipped } = chooseFiles(review.files);
    if (!chosen.length) throw new AiError('unreadable');
    return { chosen, skipped };
  }
  const fileOf = (review: Review, name: string) => {
    const file = review.files.find((f) => f.fileName === name)!;
    if (!chooseFiles([file]).chosen.length) throw new AiError('unreadable');
    const { chosen: others } = chooseFiles(review.files.filter((f) => f !== file), 60_000);
    return { file, others };
  };
  // A test that calls nothing from the file proves nothing about it.
  const callsCode = (review: Review, name: string, c: Case) => {
    const known = review.report!.functions.filter((f) => f.fileName === name).map((f) => f.name.split(/\.|::/)[0]);
    const used = new Set(`${c.setup}\n${c.call}`.match(/[\p{L}_$][\p{L}\p{N}_$]*/gu));
    return Boolean(c.call.trim() && c.expected.trim()) && known.some((k) => used.has(k));
  };

  return {
    askViva: (review, wording) => once(`viva ${review.id}`, async () => {
      const { chosen } = readable(review);
      const { data, model } = await ai.ask(vivaQuestion(chosen, wording));
      const questions = data.questions.flatMap((q) => {
        const proof = locate(chosen.find((f) => f.fileName === q.fileName)?.content ?? '', q.quote, q.line);
        return proof && q.question.trim() && q.points.length
          ? [{ question: cut(q.question, 1000), fileName: q.fileName, line: proof.line, points: q.points.slice(0, 5).map((p) => cut(p, 500)), answer: '', verdict: null, feedback: '' }] : [];
      }).slice(0, 5);
      if (!questions.length) throw new AiError('unreadable', 'no question was about the code');
      const old = review.ai!.learn?.viva;
      const earlier = old?.marked ? [{ date: old.createdAt, good: old.questions.filter((q) => q.verdict === 'good').length, total: old.questions.length }, ...old.earlier].slice(0, 10) : old?.earlier ?? [];
      const viva: Viva = { model, createdAt: new Date().toISOString(), language: wording.language, marked: false, questions, earlier };
      await save(review, () => ({ viva }));
      return viva;
    }),

    markViva: (review, answers, wording) => once(`mark ${review.id}`, async () => {
      const old = review.ai!.learn!.viva!;
      const { chosen } = readable(review);
      const answered = old.questions.map((q, i) => ({ ...q, number: i + 1, answer: answers[i] ?? '' }));
      const asked = answered.filter((q) => q.answer.trim());
      const { data } = await ai.ask(markQuestion(chosen, asked, { ...wording, language: old.language }));
      const viva: Viva = {
        ...old, marked: true,
        questions: answered.map(({ number, ...q }) => {
          if (!q.answer.trim()) return { ...q, verdict: 'missed', feedback: '' };
          const mark = data.marks.find((m) => m.number === number);
          if (!mark) throw new AiError('unreadable', 'an answer was not marked');
          return { ...q, verdict: mark.verdict, feedback: cut(mark.feedback, 2000) };
        }),
      };
      await save(review, () => ({ viva }));
      return viva;
    }),

    match: (review, brief, wording) => once(`match ${review.id}`, async () => {
      const { chosen, skipped } = readable(review);
      const { data, model } = await ai.ask(assignmentQuestion(chosen, brief, wording));
      const text = ` ${words(brief)} `;
      const real = data.requirements.filter((r) => words(r.quote) && text.includes(` ${words(r.quote)} `));
      const assignment: Assignment = {
        model, createdAt: new Date().toISOString(), brief, language: wording.language, dropped: data.requirements.length - real.length, skippedFiles: skipped,
        items: real.slice(0, 40).map((r) => {
          const found = locate(chosen.find((f) => f.fileName === r.fileName)?.content ?? '', r.codeQuote, r.line);
          const proof = found && { fileName: r.fileName, ...found };
          // "Done" needs code to point at.
          const status = !proof && (r.status === 'met' || r.status === 'partly') ? 'unclear' : r.status;
          return { quote: cut(r.quote, 600), task: cut(r.task, 300), status, note: cut(r.note, 1500), proof: status === 'missing' ? null : proof };
        }),
      };
      if (!assignment.items.length) throw new AiError('refused', 'no requirement found in the assignment');
      await save(review, () => ({ assignment }));
      return assignment;
    }),

    writeTests: (review, fileName) => once(`tests ${review.id} ${fileName}`, async () => {
      const { file, others } = fileOf(review, fileName);
      const names = review.report!.functions.filter((f) => f.fileName === fileName).map((f) => f.name);
      const { data, model } = await ai.ask(testsQuestion(file, others, names));
      const cases = data.cases.map(tidy).filter((c) => callsCode(review, fileName, c)).slice(0, 15);
      const tests: TestSet = { model, fileName, cases, dropped: data.cases.length - cases.length };
      await save(review, (l) => ({ tests: { ...l.tests, [fileName]: tests } }));
      return tests;
    }),

    reproduce: (review, finding) => once(`repro ${finding.id}`, async () => {
      const { file, others } = fileOf(review, finding.fileName);
      const { data, model } = await ai.ask(reproQuestion(file, others, finding));
      const test = data.possible ? tidy(data.test) : null;
      const good = test && callsCode(review, finding.fileName, test);
      const repro: Repro = { model, test: good ? test : null, reason: good ? '' : cut(data.reason, 1000) || 'The AI could not write a test that calls this code.' };
      await save(review, (l) => ({ repros: { ...l.repros, [finding.id]: repro } }));
      return repro;
    }),

    practise: (review, finding, wording) => once(`practice ${finding.id}`, async () => {
      const own = review.files.find((f) => f.fileName === finding.fileName)!.language;
      const language = own === 'typescript' ? 'javascript' : own;
      const base = { id: randomUUID(), createdAt: new Date().toISOString(), findingId: finding.id, category: finding.category, about: finding.issue, wording: wording.language, language };
      let exercise: Exercise;
      if (language === 'python' || language === 'javascript') {
        const { data: d, model } = await ai.ask(practiceQuestion(language, finding, wording));
        const cases = d.cases.map(tidy).filter((c) => c.call && c.expected).slice(0, 8);
        if (!cases.length || !d.start.trim() || d.start.trim() === d.solution.trim()) throw new AiError('unreadable', 'the exercise was not complete');
        exercise = { ...base, model, kind: 'fix', state: 'new', title: cut(d.title, 200), task: cut(d.task), code: cut(d.start, 8000), solution: cut(d.solution, 8000), cases, hint: cut(d.hint, 1000), explanation: cut(d.explanation) };
      } else {
        // These cannot run in a browser, so the task is to find the faulty line.
        const { data: d, model } = await ai.ask(spotQuestion(language, finding, wording));
        const code = cut(d.code, 8000);
        const proof = locate(code, d.faultyLine, 1);
        if (!proof) throw new AiError('unreadable', 'the faulty line is not in the exercise');
        exercise = { ...base, model, kind: 'spot', state: 'ready', title: cut(d.title, 200), task: cut(d.task), code, line: proof.line, hint: cut(d.hint, 1000), explanation: cut(d.explanation) };
      }
      await save(review, (l) => ({ practice: [exercise, ...(l.practice ?? [])].slice(0, MAX_EXERCISES) }));
      return exercise;
    }),

    setPractice: (review, id, state) => save(review, (l) => ({ practice: l.practice?.map((e) => (e.id === id && e.state !== 'solved' ? { ...e, state } : e)) })),
  };
}
