import type { DB } from './db.ts';

export type Perch = {
  letters: number;
};

/**
 * The Perch is a view over the family modules: it counts what waits for a person and stores nothing of its own.
 */
export function perchFor(db: DB, userId: string, at = new Date()): Perch {
  const atIso = at.toISOString();

  const letters =
    db
      .query<{ n: number }, [string, string]>(
        `SELECT COUNT(*) AS n
           FROM owlery_letters
          WHERE audience = ?
            AND deliver_at <= ?
            AND opened_at IS NULL`,
      )
      .get(userId, atIso)?.n ?? 0;

  return { letters };
}
