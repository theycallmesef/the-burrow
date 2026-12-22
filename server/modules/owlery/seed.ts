import { hasTable, type DB } from '../../db.ts';
import { readFamilyConfig, userId } from '../../seed.ts';
import { STRESS_LETTERS } from '../../../shared/stress.ts';
import { claimOwl, MAX_POSITIONED_TEXT_LENGTH, MAX_POSITIONED_TEXTS, sendLetter, type LetterObjects } from './index.ts';

const HOUR = 3_600_000;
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
      text: filled(`Letter ${n + 1}, page ${box + 1}: I went down to the kitchen`, MAX_POSITIONED_TEXT_LENGTH),
    })),
  };
}

/**
 * The stress family's mail: STRESS_LETTERS unread letters, each at its longest, to the first child who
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
    // Each name is the 40 characters an owl may have. The reader needs an owl too: without one the mailbox shows the claim page instead of the letters.
    correspondents.forEach((m, i) =>
      claimOwl(db, userId(m.name), (i % 4) + 1, `Ferdinand Hootington-Featherstonehaugh ${i + 1}`, new Date(first)));
    for (let n = 0; n < STRESS_LETTERS; n++) {
      const objects_json = JSON.stringify(longestLetter(n));
      sendLetter(db, userId(senders[n % senders.length]!.name), { audience: userId(reader.name), objects_json },
        new Date(first + n * HOURS_APART * HOUR), FLIGHT_SECONDS);
    }
  }).immediate();
}
