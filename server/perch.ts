import type { DB } from './db.ts';

export type Perch = {
  letters: number;
  /** When the next letter still in flight to this person lands (ISO), or null when none is. */
  next_landing: string | null;
};

/**
 * The Perch counts the delivered, unopened letters addressed to a person, and says when the next one lands: a landing
 * writes nothing, so no stamp moves for it (#250). It stores nothing of its own.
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
  const next_landing =
    db
      .query<{ at: string | null }, [string, string]>(
        `SELECT MIN(deliver_at) AS at
           FROM owlery_letters
          WHERE audience = ?
            AND deliver_at > ?`,
      )
      .get(userId, atIso)?.at ?? null;

  return { letters, next_landing };
}
