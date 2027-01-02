// The stress family's values, for tests of how a screen holds up. Reads the family
// file and shared/stress.ts (no server code), so a component test can use it as cheaply as a literal.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STRESS_BALANCES, STRESS_GIVE_REASON, STRESS_LETTERS } from '../../shared/stress.ts';

export const STRESS_FAMILY_FILE = join(import.meta.dir, '..', '..', 'data', 'family.stress.json');

export type StressMember = {
  name: string; username: string; password: string; pin: string; role: 'admin' | 'member';
  title: string; blurb: string; called?: string; deck: boolean; earnsKoin?: boolean; tasks?: boolean;
};

const file = JSON.parse(readFileSync(STRESS_FAMILY_FILE, 'utf8')) as {
  houseName: string; dailyTitle: string; coinName: string; versesFile: string; members: StressMember[];
  zones: [string, string[]][]; habits: [string, number, number][]; shop: [string, number][];
};
/** Every verse in the family's verses file: `## Reference`, then its words. */
const verses = readFileSync(join(import.meta.dir, '..', '..', 'data', file.versesFile), 'utf8').split(/^## /m).slice(1).map((part) => {
  const [reference, ...words] = part.split('\n');
  return { reference: reference!.trim(), text: words.join(' ').replace(/\s+/g, ' ').trim() };
});
const longest = (words: string[]) => words.reduce((most, word) => ([...word].length > [...most].length ? word : most));

const parents = file.members.filter((m) => m.role === 'admin');
const earners = file.members.filter((m) => m.earnsKoin);

export const STRESS = {
  houseName: file.houseName,
  dailyTitle: file.dailyTitle,
  coinName: file.coinName,
  members: file.members,
  parents,
  /** The children who earn coin. */
  earners,
  /** What each of `earners` holds, in the same order. */
  balances: STRESS_BALANCES,
  /** The child with no tasks, letters, deck or coin. */
  empty: file.members.find((m) => m.tasks === false)!,
  longestName: longest(file.members.map((m) => m.name)),
  longestTitle: longest(file.members.map((m) => m.title)),
  longestBlurb: longest(file.members.map((m) => m.blurb)),
  /** The child with the unread letters, and how many. */
  reader: earners[0]!,
  letters: STRESS_LETTERS,
  /** The one verse, as long as the wall's Verse block should fit. */
  verse: verses[0]!,
  verses,
  /** Every seeded task's name: each habit, and each zone as the seed names it. */
  taskNames: [...file.habits.map(([name]) => name), ...file.zones.map(([room]) => `${room} zone`)],
  /** Every thing in the coin shop. */
  shopItems: file.shop.map(([name]) => name),
  /** Why the stress family's coin was given by hand. */
  giveReason: STRESS_GIVE_REASON,
  counts: { members: file.members.length, parents: parents.length, earners: earners.length },
};
