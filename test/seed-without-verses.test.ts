import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db.ts';
import { MODULES, allMigrations } from '../server/modules/index.ts';
import { FAMILY, seed } from '../server/seed.ts';

describe('seed() with the scriptorium module removed', () => {
  test('seeds the family and skips the verse decks when the decks table is absent', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'burrow-seed-no-verses-'));
    const db = openDb(join(tmp, 'no-verses.sqlite'), allMigrations(MODULES.filter((m) => m.id !== 'scriptorium')));
    try {
      const decks = db
        .query<{ n: number }, []>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'decks'")
        .get()!.n;
      expect(decks).toBe(0);

      expect(seed(db)).toEqual({ verses: 0, catechism: 0 });
      const users = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM users').get()!.n;
      expect(users).toBe(FAMILY.length);
    } finally {
      db.close();
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
