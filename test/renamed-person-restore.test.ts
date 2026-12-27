import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { updateUser } from '../server/auth.ts';
import { openDb, type DB } from '../server/db.ts';
import { writeExport } from '../server/export.ts';
import { allMigrations } from '../server/modules/index.ts';
import { assertPeopleSetEqual, contentDifferences, countOf, NOT_IN_THE_EXPORT, restore } from '../server/restore-drill.ts';
import { seedContent, seedUsers, userId } from '../server/seed.ts';
import { addKoinRow } from '../server/modules/tasks/koin.ts';
import { populateEveryModule } from './fixtures/every-module.ts';

// #195: a person's id and slug are frozen when they are created. A rename must
// not change either one, through an export and a restore.

const roots: string[] = [];
const dbs: DB[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type Identity = { id: string; slug: string; name: string };
const identities = (db: DB) => db.query<Identity, []>('SELECT id, slug, name FROM users ORDER BY id').all();
const guestId = userId('Zz Fixture Guest');

/** A house with rows in every module; `rename` renames a child, a parent and a guest after their history exists. */
function exportedHouse({ rename }: { rename: boolean }) {
  const root = mkdtempSync(join(tmpdir(), 'burrow-renamed-'));
  roots.push(root);
  const live = openDb(join(root, 'live.sqlite'), allMigrations());
  dbs.push(live);
  const exportDir = join(root, 'export');
  populateEveryModule(live, exportDir);
  // Without demo mode the seed writes no ledger rows.
  addKoinRow(live, { user_id: userId('Nora'), kind: 'give', amount: 5, reason: 'A made-up reason', request_key: 'renamed-give-1', by_person: userId('Alex'), actor: `user:${userId('Alex')}`, via: 'phone' });
  if (rename) {
    updateUser(live, userId('Nora'), { name: 'Eleanor Rose' });
    updateUser(live, userId('Alex'), { name: 'Alexander' });
    updateUser(live, guestId, { name: 'Zz Renamed Guest' });
  }
  writeExport(live, exportDir);
  const target = join(root, 'restored.sqlite');
  const restored = () => {
    restore(exportDir, target);
    const db = openDb(target, allMigrations());
    dbs.push(db);
    return db;
  };
  return { live, exportDir, peoplePath: join(exportDir, 'people.md'), restored };
}

/** Who made a deck or note: the deck markdown does not write it (`NOT_COMPARED_COLUMNS`). */
const NOT_CARRIED = new Set(['decks.created_by', 'notes.created_by']);

/** For every exported table and column, how many rows name this person's id. */
function historyOf(db: DB, id: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const table of Object.keys(countOf(db)).filter((name) => !(name in NOT_IN_THE_EXPORT) && name !== 'media')) {
    for (const { name } of db.query<{ name: string }, [string]>('SELECT name FROM pragma_table_info(?)').all(table)) {
      if (NOT_CARRIED.has(`${table}.${name}`)) continue;
      const n = db.query<{ n: number }, [string]>(`SELECT COUNT(*) AS n FROM "${table}" WHERE instr("${name}", ?) > 0`).get(id)!.n;
      if (n) out[`${table}.${name}`] = n;
    }
  }
  return out;
}

const withoutIdentity = (md: string) => md.replace(/^<!-- (id|slug): .+ -->\n/gm, '');

test('the people export carries each person\'s frozen id and slug', () => {
  const { live, peoplePath } = exportedHouse({ rename: true });
  const md = readFileSync(peoplePath, 'utf8');
  for (const { id, slug, name } of identities(live)) {
    const section = md.split(/^## /m).find((part) => part.startsWith(`${name}\n`))!;
    expect(section).toContain(`<!-- id: "${id}" -->\n<!-- slug: "${slug}" -->\n`);
  }
});

test('renamed people restore with the same id, slug and history', () => {
  const { live, restored: run } = exportedHouse({ rename: true });
  const restored = run();
  expect(identities(restored)).toEqual(identities(live));
  expect(identities(restored)).toContainEqual({ id: userId('Nora'), slug: 'nora', name: 'Eleanor Rose' });

  const nora = historyOf(live, userId('Nora'));
  // Marks, ledger, letters and schedules, each named by #195.
  expect(Object.keys(nora)).toEqual(expect.arrayContaining([
    'review_state.user_id', 'verse_state.user_id', 'reviews.user_id', 'tasks_events.user_id',
    'tasks_koin.user_id', 'owlery_letters.sender', 'owlery_letters.audience',
  ]));
  for (const { id } of identities(live)) expect(historyOf(restored, id)).toEqual(historyOf(live, id));
  expect(() => assertPeopleSetEqual(live, restored)).not.toThrow();
  expect(contentDifferences(live, restored)).toEqual([]);
});

test('an older export without id and slug restores, both derived from the name', () => {
  const { live, peoplePath, restored: run } = exportedHouse({ rename: false });
  const md = readFileSync(peoplePath, 'utf8');
  const older = withoutIdentity(md);
  expect(older).not.toBe(md);
  writeFileSync(peoplePath, older);
  const restored = run();
  expect(identities(restored)).toEqual(identities(live));
  expect(contentDifferences(live, restored)).toEqual([]);
});

test('an older export of a renamed person still restores, under the id of their current name', () => {
  const root = mkdtempSync(join(tmpdir(), 'burrow-renamed-older-'));
  roots.push(root);
  const live = openDb(join(root, 'live.sqlite'), allMigrations());
  dbs.push(live);
  // No owls or letters: the Owlery's files name people by id, which an older export cannot place after a rename.
  seedUsers(live);
  seedContent(live);
  updateUser(live, userId('Nora'), { name: 'Eleanor Rose' });
  const exportDir = join(root, 'export');
  writeExport(live, exportDir);
  const peoplePath = join(exportDir, 'people.md');
  writeFileSync(peoplePath, withoutIdentity(readFileSync(peoplePath, 'utf8')));
  restore(exportDir, join(root, 'restored.sqlite'));
  const restored = openDb(join(root, 'restored.sqlite'), allMigrations());
  dbs.push(restored);
  expect(identities(restored)).toContainEqual({ id: userId('Eleanor Rose'), slug: 'eleanor-rose', name: 'Eleanor Rose' });
  const states = (db: DB, id: string) => historyOf(db, id)['verse_state.user_id'];
  expect(states(live, userId('Nora'))).toBeGreaterThan(0);
  expect(states(restored, userId('Eleanor Rose'))).toBe(states(live, userId('Nora'))!);
});

test('a legacy name with a line break keeps its own schedule beside a person whose name slugs alike', () => {
  const root = mkdtempSync(join(tmpdir(), 'burrow-line-break-'));
  roots.push(root);
  const live = openDb(join(root, 'live.sqlite'), allMigrations());
  dbs.push(live);
  seedUsers(live);
  seedContent(live);
  // Written past updateUser, which refuses a line break now; older houses could hold one.
  live.query('UPDATE users SET name = ? WHERE id = ?').run('Anna\nLee', userId('Nora'));
  updateUser(live, userId('Alex'), { name: 'Anna-Lee' });
  live.query("INSERT INTO scheduler_prefs (user_id, new_per_day, updated_at) VALUES (?, 3, 'x'), (?, 9, 'x')").run(userId('Nora'), userId('Alex'));
  const prefs = (db: DB) => db.query('SELECT user_id, new_per_day FROM scheduler_prefs ORDER BY user_id').all();
  const exportDir = join(root, 'export');
  writeExport(live, exportDir);
  restore(exportDir, join(root, 'restored.sqlite'));
  const restored = openDb(join(root, 'restored.sqlite'), allMigrations());
  dbs.push(restored);
  expect(prefs(live)).toContainEqual({ user_id: userId('Nora'), new_per_day: 3 });
  expect(prefs(restored)).toEqual(prefs(live));
});

test('the drill reports a person whose id or slug changed', () => {
  const { live, restored: run } = exportedHouse({ rename: true });
  const restored = run();
  restored.query("UPDATE users SET slug = 'eleanor-rose' WHERE slug = 'nora'").run();
  expect(() => assertPeopleSetEqual(live, restored)).toThrow('users identity mismatch');
  expect(contentDifferences(live, restored).join('\n')).toContain('slug');
});

test('the drill reports two people renamed to one name, whose history a restore cannot tell apart', () => {
  const { live } = exportedHouse({ rename: false });
  updateUser(live, userId('Nora'), { name: 'Maya' });
  expect(() => assertPeopleSetEqual(live, live)).toThrow('more than one person is named "Maya"');
});

test.each([
  ['a slug with no id', (md: string) => md.replace(/^<!-- id: .+ -->\n/m, ''), 'id and slug'],
  ['an id that is not text', (md: string) => md.replace(/^<!-- id: .+ -->$/m, '<!-- id: 7 -->'), 'invalid id'],
  ['one id on two people', (md: string) => {
    const [first, second] = [...md.matchAll(/^<!-- id: .+ -->$/gm)].map((match) => match[0]);
    return md.replace(second!, first!);
  }, 'share'],
])('a people.md with %s is refused', (_what, damage, message) => {
  const { peoplePath, restored } = exportedHouse({ rename: false });
  writeFileSync(peoplePath, damage(readFileSync(peoplePath, 'utf8')));
  expect(restored).toThrow(message);
});
