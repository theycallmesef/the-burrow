/**
 * Is every value in a stress family file one the app would accept? The values are
 * put to the app's own validators (the Keeper's Desk, the task editor, the shop)
 * against a throwaway in-memory database, so a limit is written down once.
 */
import { assertPassword, createUser } from '../server/auth.ts';
import { openDb } from '../server/db.ts';
import { allMigrations } from '../server/modules/index.ts';
import { itemFields } from '../server/modules/tasks/koin-shop.ts';
import { editedTask } from '../server/modules/tasks/model.ts';
import { normalizeFamilyRole } from '../server/seed.ts';
import { tooLong, type LimitedField } from '../shared/limits.ts';

/** `file` is parsed JSON, already past verify-custom's checks of its shape. */
export function stressFamilyProblems(file: any): string[] {
  const problems: string[] = [];
  const attempt = (label: string, run: () => void) => {
    try { run(); } catch (error) { problems.push(`${label}: ${(error as Error).message}`); }
  };
  /** The app itself does not refuse these when they are too long yet, so they are put to the limit here. */
  const fits = (label: string, field: LimitedField, value: unknown) => {
    const problem = typeof value === 'string' ? tooLong(field, value) : `${field} must be text`;
    if (problem) problems.push(`${label}: ${problem}`);
  };

  for (const field of ['houseName', 'dailyTitle', 'coinName'] as const) fits('house', field, file[field]);

  const db = openDb(':memory:', allMigrations());
  try {
    const ids = new Map<string, string>();
    file.members.forEach((member: any, i: number) => {
      const label = `members[${i}]`;
      fits(label, 'name', member.name);
      fits(label, 'blurb', member.blurb);
      attempt(label, () => assertPassword(member.password));
      attempt(label, () => {
        const { name, username, glyph, birthday, blurb, sort, pronoun, called, title } = member;
        ids.set(name, createUser(db, { name, username, glyph, birthday, blurb, sort, pronoun, called, title, role: normalizeFamilyRole(member.role), auth_kind: 'password' }).id);
      });
    });

    (file.zones ?? []).forEach((zone: [string, string[]], i: number) => attempt(`zones[${i}]`, () => {
      const [room, owners] = zone;
      const stranger = owners.find((name) => !ids.has(name));
      if (stranger !== undefined) throw new Error(`nobody in the family is called "${stranger}"`);
      // The seed names a zone's task "<room> zone".
      editedTask(db, { name: `${room} zone`, who: owners.map((name) => ids.get(name)!) });
    }));
    (file.habits ?? []).forEach((habit: [string, number, number], i: number) =>
      attempt(`habits[${i}]`, () => { const [name, parts, worth] = habit; editedTask(db, { name, parts, worth, habit: true }); }));
    // The seed picks the picture itself; any painted one will do here.
    (file.shop ?? []).forEach((item: [string, number], i: number) =>
      attempt(`shop[${i}]`, () => { const [name, price] = item; itemFields({ name, price, picture: 'popcorn' }, false); }));
  } finally {
    db.close();
  }
  return problems;
}
