import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type DB, openDb } from '../server/db.ts';
import { MODULES, allMigrations } from '../server/modules/index.ts';
import { FAMILY, hasScriptorium, seed, seedSummary } from '../server/seed.ts';

function withDb(mods: typeof MODULES, run: (db: DB) => void): void {
  const tmp = mkdtempSync(join(tmpdir(), 'burrow-seed-module-removed-'));
  const db = openDb(join(tmp, 'seed.sqlite'), allMigrations(mods));
  try {
    run(db);
  } finally {
    db.close();
    rmSync(tmp, { recursive: true, force: true });
  }
}

const WITHOUT_SCRIPTORIUM = MODULES.filter((m) => m.id !== 'scriptorium');

describe('seed() with the scriptorium module removed', () => {
  test('seeds the family and skips the verse decks when scriptorium is absent', () => {
    withDb(WITHOUT_SCRIPTORIUM, (db) => {
      expect(hasScriptorium(db)).toBe(false);
      expect(seed(db)).toEqual({ verses: 0, catechism: 0 });
      const users = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM users').get()!.n;
      expect(users).toBe(FAMILY.length);
    });
  });

  test('the seed CLI summary leaves out the card line when scriptorium is absent', () => {
    withDb(WITHOUT_SCRIPTORIUM, (db) => {
      const counts = seed(db);
      expect(seedSummary(db, counts, FAMILY.length)).toEqual([
        `Seeded ${FAMILY.length} people, 0 verses, 0 catechism questions.`,
      ]);
    });
  });

  test('the seed CLI summary still reports cards and review states when scriptorium is registered', () => {
    withDb(MODULES, (db) => {
      expect(hasScriptorium(db)).toBe(true);
      const counts = seed(db);
      const lines = seedSummary(db, counts, FAMILY.length);
      expect(lines).toHaveLength(2);
      expect(lines[1]).toMatch(/^\d+ shared cards → \d+ personal review states\.$/);
    });
  });
});

// AGENTS.md: a module goes by deleting its entry from `MODULES`. Read from the registry, so a new module is covered too (#9).
describe('seed() with any one module removed', () => {
  test.each(MODULES.map((m) => m.id))('seeds the whole family and sums up without %s', (id) => {
    withDb(MODULES.filter((m) => m.id !== id), (db) => {
      const counts = seed(db);
      expect(seedSummary(db, counts, FAMILY.length)[0]).toStartWith(`Seeded ${FAMILY.length} people, `);
      const users = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM users').get()!.n;
      expect(users).toBe(FAMILY.length);
    });
  });
});
