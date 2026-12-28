// The layers somebody chose for a project, and whether the code keeps to them.
import express, { type Request, type Response, type Router } from 'express';
import { z } from 'zod';
import { said } from '../ai/toolkit.ts';
import { checkLayers, guess, type Structure } from '../analysis/layers.ts';
import { HttpError } from '../errors.ts';
import type { Review } from '../reviews.ts';
import { orElse, type Tables } from '../tables.ts';

const structure = z.strictObject({
  layers: z.array(z.strictObject({ name: said(60), match: z.array(said(100)).min(1, 'Each layer needs a folder or file').max(20) })).min(2, 'Use at least two layers').max(10),
  skip: z.boolean(),
});
type Deps = { tables: Tables | null; parse<T>(schema: z.ZodType<T>, body: unknown): T; readable(req: Request, res: Response): Promise<Review> };

export function addStructureRoutes(router: Router, { tables, parse, readable }: Deps) {
  router.get('/:id/structure', async (req, res) => {
    const review = await readable(req, res);
    if (!review.report || review.private) throw new HttpError(409, 'no_code', 'There is no code here to look at');
    const [row] = tables ? await orElse(tables.rows<{ data: Structure }>('structures', { project_id: review.project.id }, { order: 'updated_at', limit: 1 }), []) : [];
    const chosen = row?.data ?? guess(review.files);
    res.json({ structure: chosen, saved: Boolean(row), report: chosen.layers.length >= 2 ? checkLayers(review.files, chosen) : null });
  });
  // Tries it without saving, or saves it for the whole project.
  router.post('/:id/structure', express.json({ limit: '20kb' }), async (req, res) => {
    const { save, ...wanted } = parse(structure.extend({ save: z.boolean() }), req.body);
    const review = await readable(req, res);
    if (!review.report || review.private) throw new HttpError(409, 'no_code', 'There is no code here to look at');
    if (save) {
      if (review.access !== 'own') throw new HttpError(403, 'not_yours', 'Only the person who submitted this code can do that');
      if (!tables) throw new HttpError(503, 'db_not_configured', 'The database is not set up on this server yet');
      await tables.add('structures', { project_id: review.project.id, data: wanted, updated_at: new Date().toISOString() }, { on: 'project_id' });
    }
    res.json({ structure: wanted, saved: save, report: checkLayers(review.files, wanted) });
  });
}
