import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../errors.ts';
import { currentUser, requireAuth, type AuthDeps } from '../middleware.ts';
import { addPeopleRoutes, type PeopleDeps } from './people.ts';
import { EXPLAIN_LANGUAGES, EXPLAIN_LEVELS } from '../profiles.ts';

// strict(): an unknown field (such as "role") is refused rather than silently ignored.
const patchSchema = z
  .object({
    fullName: z.string().trim().min(1, 'Enter your name').max(80, 'Use 80 characters or fewer'),
    bio: z.string().trim().max(500, 'Use 500 characters or fewer'),
    explainLevel: z.enum(EXPLAIN_LEVELS),
    explainLanguage: z.enum(EXPLAIN_LANGUAGES),
    emailWhenDone: z.boolean(),
  })
  .partial()
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, 'Nothing to change');

export function meRouter(deps: AuthDeps, people: PeopleDeps) {
  const router = Router();
  router.use(requireAuth(deps));

  router.get('/', (_req, res) => {
    const { email, profile } = currentUser(res);
    res.json({ user: { ...profile, email } });
  });

  router.patch('/', async (req, res) => {
    const parsed = patchSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new HttpError(400, 'invalid', 'Some fields are not valid', z.flattenError(parsed.error));
    }
    const { id, email } = currentUser(res);
    const profile = await deps!.profiles.update(id, parsed.data);
    res.json({ user: { ...profile, email } });
  });

  addPeopleRoutes(router, people);
  return router;
}
