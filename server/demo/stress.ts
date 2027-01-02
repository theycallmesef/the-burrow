/**
 * The stress set: what the demo data holds when the stress family lives here
 * (`isStressDemo()` in `index.ts`), each value at the app's own limit and never
 * past it. A field the app sets no limit for is `UNLIMITED_TEXT` characters.
 *
 * Values only: nothing here reads or writes the database. A limit is the app's own
 * constant, imported or passed in; the few written out here (how many countdowns,
 * how far ahead, the temperatures) are held to the app's by test/stress-set.test.ts.
 */
import { LIMITS } from '../../shared/limits.ts';
import { HA_FORECAST_MAX_DAYS, type HAForecastDay } from '../ha.ts';
import { MUSIC_TEXT_MAX } from '../lib/music-identity.ts';
import { daysFromTo, instantOf, shiftDay } from '../modules/calendar/time.ts';
import type { MusicItem } from '../modules/music/store.ts';
import type { DemoCalendarEventRecord } from './index.ts';

/** How long to write a field the app sets no limit for (a place, a speaker): as long as a person's name. */
export const UNLIMITED_TEXT = LIMITS.name;

const MORE = ' and then once more from the very beginning for everyone who came in late';

/** `text` carried on with `more` until it is exactly `length` characters, never ending in a space. */
function fill(text: string, length: number, more = MORE): string {
  let out = text;
  while (out.length < length) out += more;
  return out.slice(0, length).replace(/ $/, 's');
}

// ── the calendar ─────────────────────────────────────────────────────────────

const ALL_DAY = [
  'Bartholomew Wilhelmina Maximiliana Christopherson Anastasia Nathaniel Gwendolyn Leopold Seraphina all visit the coast',
  'Spring cleaning of the whole house from the attic to the cellar with every cupboard emptied',
  'Grandmother and both of the great aunts are staying in the guest room',
];

/** Start and end by the wall clock. The first is over soon after midnight and the last starts late, so nearly any hour has both past and coming ones. */
const TIMED: readonly (readonly [start: string, end: string, title: string, feed?: 'work'])[] = [
  ['00:00', '00:10', 'Wind the grandfather clock in the hallway at the stroke of midnight'],
  ['06:15', '07:00', 'Anastasia has early swimming practice at the pool across the river'],
  ['07:30', '08:15', 'Walk both of the dogs around the lake before anybody has breakfast'],
  ['08:30', '10:45', 'Nathaniel plays the trombone at the school assembly in the great hall'],
  ['10:00', '11:30', 'Quarterly planning meeting with the whole department in the big room', 'work'],
  ['10:00', '12:45', 'Gwendolyn sees the orthodontist about the braces and the retainer'],
  ['12:15', '13:15', 'Lunch with the neighbours from the yellow house on the corner'],
  ['12:30', '22:45', 'Christopherson and Leopold build the garden shed with their uncle'],
  ['14:00', '15:30', 'Interview the three candidates for the head librarian position', 'work'],
  ['16:45', '18:15', 'Maximiliana rehearses the second act of the winter play in costume'],
  ['19:30', '21:00', 'Parents evening in the gymnasium with every teacher on the list'],
  ['23:30', '23:59', 'Bring the washing in and lock the greenhouse before the frost comes'],
];

/** Fifteen events on every day from `from` to `to`, all-day ones first. */
export function stressCalendarEventRecords(from: string, to: string, zone: string): DemoCalendarEventRecord[] {
  const location = fill('The Old Assembly Hall behind the Post Office', UNLIMITED_TEXT);
  return daysFromTo(from, to).flatMap((day) => [
    ...ALL_DAY.map((title, i): DemoCalendarEventRecord => ({
      id: `demo-stress-${day}-all-${i}`,
      feed_id: 'family',
      title: fill(title, LIMITS.event_title),
      location,
      all_day: 1,
      start_at: null,
      end_at: null,
      start_date: day,
      end_date: shiftDay(day, 1),
    })),
    ...TIMED.map(([start, end, title, feed], i): DemoCalendarEventRecord => ({
      id: `demo-stress-${day}-${i}`,
      feed_id: feed ?? 'family',
      title: fill(title, LIMITS.event_title),
      location,
      all_day: 0,
      start_at: instantOf(day, `${start}:00`, zone),
      end_at: instantOf(day, `${end}:00`, zone),
      start_date: null,
      end_date: null,
    })),
  ]);
}

const COUNTDOWNS: readonly (readonly [daysAhead: number, name: string])[] = [
  [0, 'The enormous village pumpkin competition'],
  [1, 'Opening night of the winter pantomime'],
  [2, 'The steam railway comes back to town'],
  [5, 'Moving the piano up to the second floor'],
  [9, 'Great aunt Philomena arrives by steamship'],
  [16, 'The school orchestra summer concert tour'],
  [30, 'Camping beside the lake with the cousins'],
  [48, 'The grand reopening of the public library'],
  [77, 'Planting the orchard behind the old barn'],
  [100, 'The hundred mile sponsored bicycle ride'],
  [288, 'A fortnight in the lighthouse by the sea'],
  [366, 'The travelling circus comes back to town'],
];

/** As many countdowns as the wall carries, the furthest as far ahead as one may be. */
export function stressCountdowns(today: string): { id: string; label: string; date: string }[] {
  return COUNTDOWNS.map(([ahead, name], i) => ({ id: `demo-stress-cd-${i}`, label: fill(name, LIMITS.countdown_name), date: shiftDay(today, ahead) }));
}

// ── dinner and groceries ─────────────────────────────────────────────────────

const DISHES = [
  'Slow roasted shoulder of lamb with rosemary potatoes and mint gravy',
  'Butternut squash and chestnut lasagne with a crisp green side salad',
  'Buttermilk fried chicken with honeyed cornbread and collard greens',
  'Wild mushroom risotto with toasted hazelnuts and shaved parmesan',
  'Grandmother Wilhelmina’s celebrated steak and kidney pudding pie',
  'Smoked haddock chowder with sourdough bread and salted butter curls',
  'Caramelised onion and goat’s cheese tart with roasted beetroot',
  'Seven vegetable tagine with apricots, almonds and jewelled couscous',
];

/** A dish for each of `days`. */
export function stressDinners(days: readonly string[]): { day: string; dish: string }[] {
  return days.map((day, i) => ({ day, dish: fill(DISHES[i % DISHES.length]!, LIMITS.dish) }));
}

const GROCERIES = [
  'Organic whole milk', 'Sourdough loaf', 'Honeycrisp apples', 'Crispy taco shells', 'Unsalted butter', 'Free range eggs',
  'Jasmine rice', 'Smoked paprika', 'Vine tomatoes', 'Red onions', 'Baby spinach', 'Greek yoghurt', 'Porridge oats',
  'Wildflower honey', 'Mature cheddar', 'Chicken thighs', 'Salmon fillets', 'Chickpeas in water', 'Coconut milk',
  'Basmati rice', 'Frozen peas', 'Dark chocolate', 'Ground coffee', 'Orange juice', 'Lemons and limes', 'Garlic bulbs',
  'Washing powder', 'Kitchen paper', 'Dog biscuits', 'Birthday candles',
];

export const STRESS_GROCERIES: readonly { id: string; name: string; qty_note: string }[] = GROCERIES.map((name, i) => ({
  id: `demo_stress_gri_${i + 1}`,
  name: fill(name, LIMITS.item, ' from the far end of the market hall'),
  qty_note: fill(`${i + 2} of the largest`, LIMITS.qty_note, ' they have, or else whatever is left'),
}));

// ── faces ────────────────────────────────────────────────────────────────────

const EPITHETS = ['Brave', 'Quick', 'Merry', 'Noble', 'Swift', 'Witty', 'Jolly', 'Clever'];

/** The names a parent listed for the person whose first name is `first`: `count` of them, letters and spaces only. */
export function stressFaceNames(first: string, count: number): string[] {
  return EPITHETS.slice(0, count).map((word) => fill(`${first} the ${word}`, LIMITS.face_name, ' of the whole house'));
}

// ── spells ───────────────────────────────────────────────────────────────────

/** The first demo spell's words, each at its limit (#295). */
export const STRESS_SPELL = {
  display_name: fill('Gather everyone to the kitchen table for supper', LIMITS.spell_name, ', and light the lanterns on the porch'),
  glyph: '✦✧'.repeat(LIMITS.spell_glyph).slice(0, LIMITS.spell_glyph),
} as const;

// ── music ────────────────────────────────────────────────────────────────────

const ARTIST = fill('The Featherstonehaugh Family Orchestra with the Massed Village Choirs', MUSIC_TEXT_MAX);
const ALBUM = fill('The Complete Kitchen Recordings, Volume Twenty Seven', MUSIC_TEXT_MAX);

export const STRESS_TRACKS = [
  'Symphony for a Hundred Spoons in D Minor',
  'The Ballad of the Muddy Boots by the Back Door',
  'Seventeen Variations on a Squeaking Gate',
  'Lullaby for a House That Will Not Go to Sleep',
].map((title, i) => ({
  id: `spotify:track:${String(i + 1).repeat(22)}`,
  title: fill(title, MUSIC_TEXT_MAX),
  artist: ARTIST,
  album: ALBUM,
  duration: 5_999,
}));

export const STRESS_PLAYLISTS: readonly MusicItem[] = [
  'Every Song We Have Ever Danced to in the Kitchen',
  'Music for Finding the Other Shoe Before School',
  'Songs for the Long Road to the Lighthouse',
].map((title, i) => ({
  id: `spotify:playlist:${String(i + 1).repeat(22)}`,
  type: 'playlist',
  title: fill(title, MUSIC_TEXT_MAX),
  subtitle: ARTIST,
  art: null,
}));

/** A speaker's name, made from its everyday one so each stays its own. */
export function stressSpeakerName(name: string): string {
  return fill(name, UNLIMITED_TEXT, ' speaker on the shelf beside the window');
}

// ── the map and the weather ──────────────────────────────────────────────────

/** The one room with a long name; the others keep theirs, so a long label is seen beside short ones. */
export const STRESS_ROOM = { id: 'kitchen', label: fill('The Great Kitchen and Breakfast Conservatory', UNLIMITED_TEXT) } as const;

/** The sky with the longest word on the wall, and the widest temperatures it accepts (it refuses 200 and past). */
export const STRESS_WEATHER = { condition: 'partlycloudy', high: -198, low: -199 } as const;

/** The front page's own weather line. */
export const STRESS_FRONT_WEATHER = {
  temp: STRESS_WEATHER.low,
  summary: fill('Partly cloudy with a chance of falling acorns', UNLIMITED_TEXT),
  high: STRESS_WEATHER.high,
  low: STRESS_WEATHER.low,
};

/** As many days as one forecast may carry; the wall takes the ones it shows. */
export function stressForecastDays(today: string): HAForecastDay[] {
  return Array.from({ length: HA_FORECAST_MAX_DAYS }, (_, i) => ({
    datetime: `${shiftDay(today, i)}T12:00:00Z`,
    condition: STRESS_WEATHER.condition,
    temperature: STRESS_WEATHER.high,
    templow: STRESS_WEATHER.low,
  }));
}
