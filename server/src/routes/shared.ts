import { Router } from 'express';
import { HttpError } from '../errors.ts';
import type { ReviewStore } from '../reviews.ts';

const colour = (score: number) => (score >= 80 ? '#0b664a' : score >= 50 ? '#8a5400' : '#b02626');

function badge(score: number): string {
  const right = `${score}/100`;
  const [a, b] = [78, right.length * 7 + 14];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${a + b}" height="20" role="img" aria-label="CodeVerity: ${right}"><title>CodeVerity: ${right}</title><clipPath id="r"><rect width="${a + b}" height="20" rx="4"/></clipPath><g clip-path="url(#r)"><rect width="${a}" height="20" fill="#3b4540"/><rect x="${a}" width="${b}" height="20" fill="${colour(score)}"/></g><g fill="#fff" font-family="Verdana,Geneva,sans-serif" font-size="11" text-anchor="middle"><text x="${a / 2}" y="14">CodeVerity</text><text x="${a + b / 2}" y="14">${right}</text></g></svg>`;
}

// The only review data that can be read without signing in: reviews whose owner made a link.
export function sharedRouter(store: ReviewStore | null) {
  const router = Router();
  async function find(key: string) {
    const [, id, token] = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.([\w-]{32})$/.exec(key) ?? [];
    const review = id && store ? await store.shared(id, token) : null;
    if (!review?.report) throw new HttpError(404, 'not_shared', 'This link does not work. Its owner may have turned it off.');
    return review;
  }

  router.get('/:key', async (req, res) => {
    const { project, createdAt, files, findings, report, ai, share } = await find(req.params.key);
    const code = share!.code;
    // Named one by one, so nothing private slips in when a review gains new fields.
    res.set('Cache-Control', 'no-store').json({
      review: {
        project: { name: project.name },
        createdAt,
        hasCode: code,
        dismissed: findings.filter((f) => f.dismissed).length,
        files: files.map((f) => ({ fileName: f.fileName, language: f.language, content: code ? f.content : null })),
        findings: findings.filter((f) => !f.dismissed).map((f) => ({
          id: f.id, source: f.source, category: f.category, severity: f.severity, issue: f.issue, explanation: f.explanation, suggestedFix: f.suggestedFix,
          fileName: f.fileName, line: f.line, evidence: code ? f.evidence : '', fix: code && f.fix?.status === 'checked' ? f.fix : null, opinion: f.opinion,
        })),
        report: { score: report!.score, files: report!.files, notes: report!.notes, hiddenFindings: report!.hiddenFindings },
        ai: ai?.status === 'done' ? { model: ai.model, summary: ai.summary, language: ai.language, secondOpinion: ai.secondOpinion } : null,
      },
    });
  });

  router.get('/:key/badge.svg', async (req, res) => {
    const { report } = await find(req.params.key);
    // Other sites, such as GitHub, have to be able to show it.
    res.set({ 'Cache-Control': 'public, max-age=300', 'Cross-Origin-Resource-Policy': 'cross-origin' }).type('image/svg+xml').send(badge(report!.score.value));
  });
  return router;
}
