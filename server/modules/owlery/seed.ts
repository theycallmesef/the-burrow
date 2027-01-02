import { hasTable, type DB } from '../../db.ts';
import { readFamilyConfig, userId, type SeedUser } from '../../seed.ts';
import { STRESS_LETTERS } from '../../../shared/stress.ts';
import { LIMITS } from '../../../shared/limits.ts';
import { claimOwl, MAX_POSITIONED_TEXTS, sendLetter, type LetterObjects } from './index.ts';

const HOUR = 3_600_000;
/** Far longer than a flight, so every owl is home before its next letter. */
const HOURS_APART = 6;
const FLIGHT_SECONDS = 600;

/** `opening`, then filler words, to exactly `length` characters and never ending on a space (the app trims). */
function filled(opening: string, length: number): string {
  const filler = ' and then I looked behind the garden shed again because the neighbour cat had not written back';
  return (opening + filler.repeat(Math.ceil(length / filler.length))).slice(0, length).replace(/ $/, 's');
}

/** Letter `n` with every text box the app allows, each at its longest. */
function longestLetter(n: number): LetterObjects {
  return {
    objects: Array.from({ length: MAX_POSITIONED_TEXTS }, (_, box) => ({
      id: `text-${box}`,
      type: 'text' as const,
      x: 500,
      y: 30 + box * 90,
      text: filled(`Letter ${n + 1}, page ${box + 1}: I went down to the kitchen`, LIMITS.text_box),
    })),
  };
}

/** The stress family's letter `n`: the first a plain body at its longest (#296), every other one `longestLetter`. */
export function stressLetter(n: number): { body_text: string } | { objects_json: string } {
  return n === 0
    ? { body_text: filled('A letter with no text boxes, as long as a letter may be: I went down to the kitchen', LIMITS.body_text) }
    : { objects_json: JSON.stringify(longestLetter(n)) };
}

/** Owl `i`'s name, as long as an owl's may be. */
export function stressOwlName(i: number): string {
  const number = ` ${i + 1}`;
  return 'Ferdinand Hootington-Featherstonehaugh'.padEnd(LIMITS.owl_name, 'e').slice(0, LIMITS.owl_name - number.length) + number;
}

/** An owl for each of `people`, each with a name as long as an owl's may be. */
function claimOwls(db: DB, people: SeedUser[], at: Date): void {
  people.forEach((m, i) => claimOwl(db, userId(m.name), (i % 4) + 1, stressOwlName(i), at));
}

/** STRESS_LETTERS letters to `reader`, the senders taking turns, the first sent at `first`. */
function sendLetters(db: DB, senders: SeedUser[], reader: SeedUser, first: number): void {
  for (let n = 0; n < STRESS_LETTERS; n++) {
    const letter = { audience: userId(reader.name), ...stressLetter(n) };
    const sentAt = new Date(first + n * HOURS_APART * HOUR);
    sendLetter(db, userId(senders[n % senders.length]!.name), letter, sentAt, FLIGHT_SECONDS);
  }
}

/**
 * The stress family's mail: STRESS_LETTERS unread letters, each at its longest (`stressLetter`), to the first child who
 * earns coin, from everyone else who has something. They go through the app's own claim and send, so an
 * owl flies one letter at a time and all of them have landed by now. Any other family gets none, and
 * a house that already has an owl is left alone.
 */
export function seedStressLetters(db: DB): void {
  const { stress, members } = readFamilyConfig();
  if (!stress || !hasTable(db, 'owlery_letters') || db.query('SELECT 1 FROM owlery_owls').get()) return;
  const correspondents = members.filter((m) => m.tasks !== false);
  const reader = correspondents.find((m) => m.earnsKoin);
  if (!reader) return;
  const senders = correspondents.filter((m) => m !== reader);

  const first = Date.now() - STRESS_LETTERS * HOURS_APART * HOUR;
  db.transaction(() => {
    // The reader needs an owl too: without one the mailbox shows the claim page instead of the letters.
    claimOwls(db, correspondents, new Date(first));
    sendLetters(db, senders, reader, first);
  }).immediate();
}
