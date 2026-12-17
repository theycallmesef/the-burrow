/**
 * The mailbox, the care corner, the Family page's messenger lines and the wall's post panel speak the look's
 * words (#103): under the default skin each shows today's lines byte for byte; under starwars, no look phrase
 * and no owl word. Trinket names come from the skin, read when the server answers.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Letter, Mailbox, OutboxLetter, OwlCare, OwleryPanelBlock, Person } from '../client/src/api.ts';
import { setSkin } from '../client/src/skin.ts';
import { familyOwlLine, familySendState } from '../client/src/screens/Family.tsx';
import { ChestView, ComposeView, LetterView, MailboxView, OutboxView, owleryWords } from '../client/src/screens/Owlery.tsx';
import { WallPost } from '../client/src/wall/views/WallDay.tsx';
import { openDb } from '../server/db.ts';
import { rid } from '../server/lib/ids.ts';
import { LOOKS_DIR, loadLooks } from '../server/looks.ts';
import { careFor, careWords, trinkets } from '../server/modules/owlery/care.ts';
import { claimOwl } from '../server/modules/owlery/index.ts';
import { allMigrations } from '../server/modules/index.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { DEFAULT_SKIN, LOOK_PHRASES, resolveSkin, type Skin } from '../shared/skin.ts';

const starwars = (): Skin => resolveSkin(loadLooks(LOOKS_DIR).get('starwars')!.skin);

/** What a person reads: text between tags, plus aria-labels. */
const readable = (html: string) =>
  [
    ...html.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]*>/g, '').split('\n'),
    ...[...html.matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1]!),
  ]
    .map((line) => line.replaceAll('&#x27;', "'").replaceAll('&amp;', '&').replaceAll('&quot;', '"').trim())
    .filter(Boolean)
    .join('\n');

/** No placeholder reached the screen unfilled (a key read through word() instead of owleryWords()). */
function expectFilled(text: string) {
  expect(text).not.toMatch(/\{\w+\}/);
}

function expectNoOwlWords(text: string) {
  expectFilled(text);
  for (const phrase of LOOK_PHRASES) expect(text.toLowerCase()).not.toContain(phrase);
  expect(text).not.toMatch(/\bowls?\b/i);
  expect(text).not.toMatch(/\b(she|her|feather|feed|preen|treat|winging|flying|flown|landed|sealed)\b/i);
}

const letter = (over: Partial<Letter> = {}): Letter => ({
  id: rid('letter'),
  sender: 'maya',
  audience: 'nora',
  body_text: 'Hello',
  ink: null,
  stamps: null,
  voice: null,
  carried_by: 'Athena',
  sent_at: '2026-12-16T10:00:00.000Z',
  deliver_at: '2026-12-16T10:02:00.000Z',
  ...over,
});

const people = [{ id: 'maya', name: 'Maya' }] as Person[];

function care(state: Pick<OwlCare, 'resting' | 'hungry' | 'ruffled'>, flights: number, skin: Skin): OwlCare {
  return { ...state, fed_at: null, preened_at: null, feeds: 0, preens: 0, flights, trinkets: trinkets(flights, skin) };
}

function mailbox(over: Partial<Mailbox>): Mailbox & { owl: NonNullable<Mailbox['owl']> } {
  return {
    owl: { user_id: 'nora', portrait: 2, name: 'Athena' },
    care: null,
    owl_away: false,
    flying_to: null,
    flights_in: 0,
    sealed: [],
    broadcasts: [],
    chest_count: 3,
    ...over,
  } as Mailbox & { owl: NonNullable<Mailbox['owl']> };
}

const render = (box: ReturnType<typeof mailbox>, busy = false, notice: string | null = null) =>
  readable(
    renderToStaticMarkup(
      createElement(MailboxView, {
        me: { name: 'Nora' },
        mailbox: box,
        people,
        feeding: busy,
        preening: busy,
        notice,
        outboxCount: 2,
        outboxError: null,
        onFeed: () => {},
        onPreen: () => {},
        onOpenSealed: () => {},
        onSend: () => {},
        onChest: () => {},
        onOutbox: () => {},
      }),
    ),
  );

/** Every mailbox state at once, in a skin: away and ruffled-hungry with trinkets; home and content with none;
 *  each other care status; and the feed and preen failure notices. */
function mailboxStates(skin: Skin, busy = false): string {
  const away = mailbox({
    owl_away: true,
    flying_to: 'Leo',
    flights_in: 1,
    care: care({ resting: false, hungry: true, ruffled: true }, 12, skin),
    sealed: [{ ...letter(), landed: 'today' }],
    broadcasts: [letter({ audience: 'everyone' })],
  });
  const home = mailbox({ care: care({ resting: false, hungry: false, ruffled: false }, 0, skin) });
  const one = mailbox({ care: care({ resting: true, hungry: false, ruffled: false }, 9, skin) });
  const hungry = mailbox({ care: care({ resting: false, hungry: true, ruffled: false }, 3, skin) });
  const ruffled = mailbox({ care: care({ resting: false, hungry: false, ruffled: true }, 3, skin) });
  return [
    render(away, busy),
    render(home, busy),
    render(one, busy),
    render(hungry, busy, owleryWords('owleryFeedFailed')),
    render(ruffled, busy, owleryWords('owleryPreenFailed')),
  ].join('\n');
}

const post: OwleryPanelBlock = {
  flights: [{ to: 'Leo' }],
  broadcasts: [{ sender: 'Maya', body_text: 'Pizza tonight', ink: null, stamps: null, carried_by: 'Athena', day: '2026-12-16' }],
};
const wall = () => readable(renderToStaticMarkup(createElement(WallPost, { post })));

const familyOwl = (state: Pick<OwlCare, 'resting' | 'hungry' | 'ruffled'>, flights: number) =>
  familyOwlLine({ user_id: 'nora', portrait: 2, name: 'Athena', care: { ...state, flights } });
const familyAway = () => {
  const sent = familySendState('maya', 'nora', { kind: 'ready', mailbox: mailbox({ owl_away: true }) });
  return 'label' in sent ? sent.label : '';
};

afterEach(() => setSkin(null));

describe("the mailbox and the care corner speak the look's words (#103)", () => {
  test("under the default skin they show today's lines byte for byte", () => {
    const text = mailboxStates(DEFAULT_SKIN);
    for (const line of [
      "Athena's flight status",
      'Away',
      '— flying your letter to Leo.',
      'Home.',
      'Ready to fly.',
      '🍖🪮',
      'Owl in flight',
      "She'll be home when the letter is delivered.",
      'You can send your next one then.',
      'An owl is winging its way to you…',
      "You'll know whose when it lands.",
      'Sealed letters',
      'landed today · carried by Athena',
      'Break the seal',
      'To everyone',
      '❧ To everyone · from Maya ❧',
      '✒ Send a letter',
      'The keepsake chest · 3',
      "Athena's corner",
      'Athena came home hungry and ruffled',
      'Athena is content',
      'Athena is resting',
      'Athena would love one anyway',
      'Feed',
      'Give Athena a treat',
      'Preen',
      'Preen Athena',
      '🫙 The treat jar is full — it always is.',
      'Trinket shelf',
      "Athena's trinket shelf",
      'a ribbon',
      'at 5 letters',
      'a feather',
      'at 10 letters',
      'a little bell · 13 more letters',
      'a feather · 1 more letter',
      'Her first trinket comes at 5 letters.',
      'Athena has flown 12 letters',
      'Athena came home hungry',
      'Athena is ruffled',
      'the treat did not reach your owl',
      'your owl could not be preened',
    ]) {
      expect(text).toContain(line);
    }
    expectFilled(text);
    const busy = mailboxStates(DEFAULT_SKIN, true);
    expect(busy).toContain('Feeding…');
    expect(busy).toContain('Preening…');
  });

  test('under the starwars skin they show no look phrase and no owl word', () => {
    const sw = starwars();
    setSkin(sw);
    const text = mailboxStates(sw) + '\n' + mailboxStates(sw, true);
    for (const line of ['Recharge', 'Polish', 'Decrypt', 'a spare bolt', 'The archive · 3', 'Encrypted holo-messages', 'pinged today · carried by Athena']) {
      expect(text).toContain(line);
    }
    expectNoOwlWords(text);
  });
});

describe("a look that renames only the messenger and the letter keeps the default mailbox lines around its words (#103)", () => {
  test('every noun in the mailbox and care corner is the look\'s, including the failure notices', () => {
    setSkin({ owl: 'falcon', anOwl: 'a falcon', letter: 'scroll', letters: 'scrolls' });
    const text = mailboxStates(DEFAULT_SKIN);
    for (const line of [
      'Falcon in flight',
      'A falcon is winging its way to you…',
      'Sealed scrolls',
      '✒ Send a scroll',
      'the treat did not reach your falcon',
      'your falcon could not be preened',
      'Her first trinket comes at 5 scrolls.',
    ]) {
      expect(text).toContain(line);
    }
    expect(text).not.toMatch(/\bowls?\b/i);
    expect(text).not.toMatch(/\bletters?\b/i);
    expectFilled(text);
  });

  test("no Owlery line outside the server's refusals writes the messenger noun itself; it takes {owl} or {anOwl}", () => {
    for (const [key, value] of Object.entries(DEFAULT_SKIN)) {
      if (!key.startsWith('owlery') || key.startsWith('owleryRefuse')) continue;
      expect(`${key}: ${value.replace(/\{\w+\}/g, '')}`).not.toMatch(/\bowls?\b/i);
    }
  });
});

describe("the Family page's messenger lines speak the look's words (#103)", () => {
  test("under the default skin they read today's lines", () => {
    expect(familyAway()).toBe('Athena is out carrying a letter — back soon');
    expect(familyOwl({ resting: false, hungry: true, ruffled: false }, 3).dd).toBe('came home hungry · 3 letters flown');
    expect(familyOwl({ resting: true, hungry: false, ruffled: false }, 3).dd).toBe('is resting · 3 letters flown');
    expect(familyOwl({ resting: false, hungry: true, ruffled: true }, 3).dd).toBe('came home hungry and ruffled · 3 letters flown');
    expect(familyOwl({ resting: false, hungry: false, ruffled: true }, 3).dd).toBe('is ruffled · 3 letters flown');
    expect(familyOwl({ resting: false, hungry: false, ruffled: false }, 3).dd).toBe('is content · 3 letters flown');
    expectFilled(familyAway());
  });

  test('under the starwars skin they carry no owl word', () => {
    setSkin(starwars());
    const lines = [
      familyAway(),
      ...[
        { resting: true, hungry: false, ruffled: false },
        { resting: false, hungry: true, ruffled: true },
        { resting: false, hungry: true, ruffled: false },
        { resting: false, hungry: false, ruffled: true },
        { resting: false, hungry: false, ruffled: false },
      ].map((state) => familyOwl(state, 4).dd),
    ];
    expect(lines[1]).toBe('is powered down · 4 holo-messages delivered');
    for (const line of lines) expectNoOwlWords(line);
    for (const line of lines.slice(1)) expect(line).not.toContain('Athena');
  });

  test('every care status line in both skins starts with the name, so the Family card can show the rest', () => {
    const keys = ['owleryCareResting', 'owleryCareHungryRuffled', 'owleryCareHungry', 'owleryCareRuffled', 'owleryCareContent'] as const;
    for (const skin of [DEFAULT_SKIN, starwars()]) {
      for (const key of keys) expect(skin[key].startsWith('{name} ')).toBe(true);
    }
  });
});

describe("the wall's post panel speaks the look's words (#103)", () => {
  test("under the default skin it shows today's lines byte for byte", () => {
    const text = wall();
    expect(text).toContain('An owl is winging its way to Leo…');
    expect(text).toContain('❧ To everyone · from Maya ❧');
    expect(text).toContain('Sealed letters stay sealed. The wall only ever knows that an owl flew.');
    expectFilled(text);
  });

  test("a look that renames only the messenger keeps the default lines around its word", () => {
    setSkin({ anOwl: 'a falcon' });
    const text = wall();
    expect(text).toContain('A falcon is winging its way to Leo…');
    expect(text).toContain('The wall only ever knows that a falcon flew.');
    expectFilled(text);
  });

  test('under the starwars skin it shows no look phrase and no owl word', () => {
    setSkin(starwars());
    const text = wall();
    expect(text).toContain('A droid is zipping its way to Leo…');
    expectNoOwlWords(text);
  });
});

describe('trinket names come from the skin, read when the server answers (#103)', () => {
  let tmp: string;
  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'owlery-words-'));
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  test('careFor names the trinkets in the active look, and careWords speaks it', () => {
    const saved = process.env.BURROW_THEME;
    try {
      const db = openDb(join(tmp, `${rid('words')}.sqlite`), allMigrations());
      seedUsers(db);
      const leo = userId('Leo');
      claimOwl(db, leo, 2, 'Mallow', new Date('2026-08-23T12:00:00.000Z'));

      delete process.env.BURROW_THEME;
      expect(careFor(db, leo)!.trinkets.next!.trinket).toEqual({ key: 'ribbon', label: 'a ribbon', glyph: '🎀', at: 5 });
      expect(careWords({ resting: true, hungry: false, ruffled: false }, 'Mallow')).toBe('Mallow is resting');

      process.env.BURROW_THEME = 'starwars';
      expect(careFor(db, leo)!.trinkets.next!.trinket).toEqual({ key: 'ribbon', label: 'a sticker', glyph: starwars().owleryTrinketRibbonGlyph, at: 5 });
      expect(trinkets(50).earned.map((t) => t.label)).toEqual(['a sticker', 'a spare bolt', 'a little antenna', 'a golden circuit']);
      expect(careWords({ resting: true, hungry: false, ruffled: false }, 'Mallow')).toBe('Mallow is powered down');
    } finally {
      if (saved === undefined) delete process.env.BURROW_THEME;
      else process.env.BURROW_THEME = saved;
    }
  });
});

// ── #104: compose, reading a letter, the keepsake chest and the sent letters ──

const nora = { id: 'nora', name: 'Nora', glyph: '⭐' } as Person;
const roster = [nora, { id: 'maya', name: 'Maya', glyph: '🌸' }, { id: 'leo', name: 'Leo', glyph: '🚀' }] as Person[];
const noop = () => {};
const html = (element: ReturnType<typeof createElement>) => readable(renderToStaticMarkup(element));

const compose = () =>
  html(createElement(ComposeView, { me: nora, people: roster, mailbox: mailbox({}), replyTo: null, back: noop, sent: async () => {} }));
const sealedLetter = () =>
  html(createElement(LetterView, { me: nora, people: roster, letter: letter(), opened: null, back: noop, refreshed: noop, unsealed: noop, sendBack: noop }));
const openedLetter = () =>
  html(createElement(LetterView, { me: nora, people: roster, letter: letter(), opened: letter(), back: noop, refreshed: noop, unsealed: noop, sendBack: noop }));
const chest = () => html(createElement(ChestView, { me: nora, people: roster, back: noop }));
const sent = (letters: OutboxLetter[] | null) =>
  html(createElement(OutboxView, { me: nora, people: roster, letters, loading: false, error: null, retry: noop, back: noop }));
const outbox = (): OutboxLetter[] => [
  { ...letter({ audience: 'leo' }), status: 'flying' },
  { ...letter({ audience: 'everyone' }), status: 'flying' },
  { ...letter({ audience: 'leo' }), status: 'landed', landed: 'today' },
  { ...letter({ audience: 'everyone' }), status: 'everyone' },
];
/** The notices a screen holds in state, past a tap or a failed read: read the way the screens read them. */
const notices = () =>
  (['owleryComposeFull', 'owleryComposeSentNotOpen', 'owleryReadSealFailed', 'owleryChestFailed'] as const).map((key) => owleryWords(key)).join('\n');
const lettersStates = () => [compose(), sealedLetter(), openedLetter(), chest(), sent(outbox()), sent([]), notices()].join('\n');

describe("compose, the read letter, the chest and the sent letters speak the look's words (#104)", () => {
  test("under the default skin they show today's lines byte for byte", () => {
    expect(compose()).toContain('Letter parchment');
    expect(compose()).toContain('Mommy and Daddy can read the post.');
    expect(compose()).toContain('That is the house rule, said out loud — the owls keep everything else to themselves.');
    expect(compose()).toContain('Athena takes somewhere between two and ten minutes. She has her ways.');
    expect(sealedLetter()).toContain('A sealed letter for Nora');
    expect(sealedLetter()).toContain('Break the seal ❧');
    expect(sealedLetter()).toContain('It waited, sealed, until you came.');
    expect(openedLetter()).toContain('Send one back ❧');
    expect(openedLetter()).toContain('It settles into your keepsake chest on its own.');
    expect(chest()).toContain("Nora's keepsake chest");
    expect(chest()).toContain('The keepsake chest');
    expect(chest()).toContain('Filter the keepsake chest');
    expect(chest()).toContain('The chest is opening…');
    expect(chest()).toContain('0 letters. This chest only grows.');
    const outgoing = sent(outbox());
    expect(outgoing).toContain('Flying to Leo — Athena has her ways');
    expect(outgoing).toContain('Flying to everyone…');
    expect(outgoing).toContain('Landed today — still sealed');
    expect(outgoing).toContain('Sent to everyone');
    expect(sent([])).toContain('No letters have flown from your owl yet.');
    expect(notices().split('\n')).toEqual([
      'The parchment is full — this letter is ready to fly.',
      'The letter is flying, but the mailbox did not open yet.',
      'the seal did not open',
      'the chest did not open',
    ]);
    expectFilled(lettersStates());
  });

  test('one kept letter reads "1 letter"', () => {
    expect(owleryWords('owleryChestGrows', { n: 1 })).toBe('1 letter. This chest only grows.');
    expect(owleryWords('owleryChestGrows', { n: 2 })).toBe('2 letters. This chest only grows.');
  });

  test('every {n} {letters} line agrees with its count: one letter, never "1 letters"', () => {
    expect(owleryWords('owleryCareFlights', { name: 'Athena', n: 1 })).toBe('Athena has flown 1 letter');
    expect(owleryWords('owleryFamilyFlown', { status: 'is content', n: 1 })).toBe('is content · 1 letter flown');
    expect(owleryWords('owleryTrinketNext', { trinket: 'a feather', n: 1 })).toBe('a feather · 1 more letter');
  });

  test('under the starwars skin they show no look phrase and no owl word', () => {
    setSkin(starwars());
    const text = lettersStates();
    for (const line of ['Decrypt ✦', "Nora's archive", 'This archive only grows.', 'Rolling to Leo — Athena knows the shortcuts', 'Pinged today — still encrypted', 'the droids keep everything']) {
      expect(text).toContain(line);
    }
    expectNoOwlWords(text);
  });

  test('a look that renames only the messenger and the letter keeps the default lines around its words', () => {
    setSkin({ owl: 'falcon', owls: 'falcons', letter: 'scroll', letters: 'scrolls' });
    const text = lettersStates();
    for (const line of ['Scroll parchment', 'the falcons keep everything else', 'A sealed scroll for Nora', 'No scrolls have flown from your falcon yet.', 'this scroll is ready to fly']) {
      expect(text).toContain(line);
    }
    expect(text).not.toMatch(/\bowls?\b/i);
    expect(text).not.toMatch(/\bletters?\b/i);
    expectFilled(text);
  });
});
