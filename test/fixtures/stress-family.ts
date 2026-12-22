// The stress family's values, for tests of how a screen holds up. Reads the family
// file and shared/stress.ts (no server code), so a component test can use it as cheaply as a literal.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STRESS_BALANCES } from '../../shared/stress.ts';

export const STRESS_FAMILY_FILE = join(import.meta.dir, '..', '..', 'data', 'family.stress.json');

export type StressMember = {
  name: string; username: string; password: string; pin: string; role: 'admin' | 'member';
  title: string; blurb: string; deck: boolean; earnsKoin?: boolean; tasks?: boolean;
};

const file = JSON.parse(readFileSync(STRESS_FAMILY_FILE, 'utf8')) as {
  houseName: string; dailyTitle: string; coinName: string; members: StressMember[];
};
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
  counts: { members: file.members.length, parents: parents.length, earners: earners.length },
};
