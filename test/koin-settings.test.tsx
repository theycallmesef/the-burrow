// Burrow Koin's parents' phone pages (run ISA wall-kit F9: ISC-76,
// ISC-85, ISC-88, ISC-139; approved mockup beats-9-parents.html screens 3 and 4).
// Every name of a task and every reason here is made up.
import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PayView } from '../client/src/screens/wall-settings/koin/PaySection.tsx';
import { EarnersView } from '../client/src/screens/wall-settings/koin/EarnersSection.tsx';
import { GiveView, type GiveDraft } from '../client/src/screens/wall-settings/koin/GiveSection.tsx';
import { entryParts, handCheck, koinWords, stepPay, tasksOf, type KoinFamily } from '../client/src/screens/wall-settings/koin/koin-client.ts';
import { CoinTabs, coinTabOf, type CoinTab } from '../client/src/screens/wall-settings/CoinSetting.tsx';
import { WALL_SETTINGS_PATH, WALL_SETTINGS_SECTIONS, wallSettingsPage } from '../client/src/screens/wall-settings/sections.ts';

const FAMILY: KoinFamily = {
  people: [
    { id: 'u-cora', name: 'Cora', glyph: 'C', earns: true, balance: 16, history: [
      { seq: 3, kind: 'give', amount: 4, at: '2026-11-22T15:00:00.000Z', day: null, task_name: null, reason: 'Helped a made-up neighbour' },
      { seq: 2, kind: 'take_back', amount: -2, at: '2026-11-22T14:00:00.000Z', day: '2026-11-22', task_name: 'Water the made-up fern', reason: null },
      { seq: 1, kind: 'earn', amount: 2, at: '2026-11-22T13:00:00.000Z', day: '2026-11-22', task_name: 'Water the made-up fern', reason: null },
    ] },
    { id: 'u-dot', name: 'Dot', glyph: 'D', earns: true, balance: -3, history: [] },
    { id: 'u-fen', name: 'Fen', glyph: 'F', earns: false, balance: 0, history: [] },
  ],
  tasks: [
    { id: 't1', name: 'Water the made-up fern', picture: 'fern', who: ['u-cora'], mode: 'each', parts: ['anytime'], pays: 2, needs_setting: false },
    { id: 't2', name: 'Made-up Pantry zone', picture: 'broom', who: ['u-cora', 'u-dot'], mode: 'each', parts: ['morning', 'evening'], pays: null, needs_setting: false },
    { id: 't3', name: 'Feed the made-up goldfish', picture: 'fish', who: ['u-dot'], mode: 'each', parts: ['anytime'], pays: null, needs_setting: true },
  ],
  shop: [
    { id: 'i1', name: 'A made-up treat', picture: 'cupcake', price: 6 },
    { id: 'i2', name: 'A made-up campfire', picture: 'campfire', price: 80 },
  ],
  asks: {
    waiting: [{ seq: 41, user_id: 'u-cora', name: 'Cora', item_name: 'A made-up treat', price: 6, at: '2026-11-22T22:12:00.000Z', balance: 10 }],
    answered_today: [
      { seq: 40, user_id: 'u-dot', name: 'Dot', item_name: 'A made-up kite', price: 4, outcome: 'yes', by: 'Sam', at: '2026-11-22T21:50:00.000Z' },
      { seq: 39, user_id: 'u-dot', name: 'Dot', item_name: 'A made-up late night', price: 20, outcome: 'no', by: 'Alex', at: '2026-11-22T21:40:00.000Z' },
    ],
  },
};
const noop = () => {};
/** The words of drawn markup, its tags left out. */
const wordsOf = (html: string) => html.replace(/<[^>]*>/g, '');
const render = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node);

describe('the words', () => {
  test('a balance, a debt said whole, and a step held to 0 to 500 (ISC-88)', () => {
    expect([koinWords(16), koinWords(0), koinWords(-3)]).toEqual(['16 Koin', '0 Koin', 'owes 3']);
    expect([stepPay(null, 1), stepPay(0, -1), stepPay(500, 1), stepPay(7, -1)]).toEqual([1, 0, 500, 6]);
    expect(tasksOf(FAMILY, 'u-dot').map((t) => t.id)).toEqual(['t2', 't3']);
  });

  test('a hand entry is checked before it is sent: a reason, a whole number, a girl who earns, and no take below zero', () => {
    const [cora, dot, fen] = FAMILY.people as [typeof FAMILY.people[0], typeof FAMILY.people[0], typeof FAMILY.people[0]];
    expect(handCheck(cora, true, 5, 'A made-up reason')).toEqual({ ok: true, label: 'Give Cora 5', after: 21 });
    expect(handCheck(cora, false, 16, 'A made-up reason')).toEqual({ ok: true, label: 'Take 16 from Cora', after: 0 });
    expect(handCheck(cora, false, 17, 'A made-up reason')).toMatchObject({ ok: false, why: expect.stringContaining("can't put her below zero") });
    expect(handCheck(dot, false, 1, 'A made-up reason')).toMatchObject({ ok: false, why: 'Dot has none to take.' });
    expect(handCheck(fen, true, 1, 'A made-up reason')).toMatchObject({ ok: false, why: expect.stringContaining('not earning') });
    expect(handCheck(cora, true, 5, '   ')).toMatchObject({ ok: false });
    expect(handCheck(cora, true, 2.5, 'x')).toMatchObject({ ok: false });
    expect(handCheck(cora, true, 5, 'x'.repeat(141))).toMatchObject({ ok: false });
    expect(entryParts(cora.history[0]!)).toEqual({ amount: '+4', rest: ' by hand: Helped a made-up neighbour' });
    expect(entryParts(cora.history[1]!)).toEqual({ amount: '-2', rest: ', Water the made-up fern unticked or sent back' });
  });
});

describe('the pages', () => {
  test('what jobs pay: her switch in words, each of her tasks with Less and More, and no Save step', () => {
    const html = render(createElement(PayView, { family: FAMILY, picked: 'u-dot', saving: null, message: '', actions: { onPick: noop, onEarns: noop, onPay: noop } }));
    expect(html).toContain('Dot earns Koin');
    expect(html).toMatch(/aria-pressed="true"[^>]*><span>Dot earns Koin<\/span><b class="koin-switch-word">On<\/b>/);
    expect(html).toContain('data-koin-task="t2"');
    expect(html).toContain('data-koin-task="t3"');
    expect(html).not.toContain('data-koin-task="t1"');
    expect(html).toContain('Pays nothing · the same for everyone who does it');
    expect(html).toContain('Not a whole number: set it again');
    expect(html).toContain('aria-label="Pay more for Made-up Pantry zone"');
    expect(html).toMatch(/aria-label="Pay less for Made-up Pantry zone" disabled=""/);
    expect(html).toContain('<span class="koin-zone">Zone</span>');
    expect(html).toContain('A change pays from their next tick on.');
    expect(html).not.toMatch(/\bSave\b/);
    // The picked girl is said in words, not by colour alone.
    expect(html).toMatch(/data-koin-girl="u-dot"[^]*?<span class="koin-picked">picked<\/span>/);
    expect(html).toContain('not earning');
  });

  test('who earns: each girl On or Off in words, with what she has', () => {
    const html = render(createElement(EarnersView, { family: FAMILY, saving: null, message: '', onEarns: noop }));
    expect(html.match(/class="koin-switch-word">(On|Off)</g)).toEqual(['class="koin-switch-word">On<', 'class="koin-switch-word">On<', 'class="koin-switch-word">Off<']);
    expect(wordsOf(html)).toContain('owes 3');
    expect(html).toContain('Parents never earn.');
  });

  test('give or take: her balance before and after, a one-tap send that names what it does, and her newest Koin', () => {
    const draft: GiveDraft = { girl: 'u-cora', give: true, amount: 5, reason: 'A made-up reason' };
    const html = render(createElement(GiveView, { family: FAMILY, draft, saving: false, message: '', actions: { onDraft: noop, onSend: noop } }));
    expect(wordsOf(html)).toContain('Cora: 16 Koin, then 21 Koin');
    expect(html).toMatch(/<button type="button" class="btn koin-send">Give Cora 5<\/button>/);
    expect(wordsOf(html)).toContain('+4 by hand: Helped a made-up neighbour');
    expect(wordsOf(html)).toContain('owes 3');
    const take = render(createElement(GiveView, { family: FAMILY, draft: { ...draft, give: false, amount: 20 }, saving: false, message: '', actions: { onDraft: noop, onSend: noop } }));
    expect(take).toMatch(/class="btn koin-send" disabled="">Take<\/button>/);
    expect(take).toContain('Cora has 16. Taking can&#x27;t put her below zero.');
  });

  // Restated for #52: the five pages are the tabs of the one coin setting.
  test('the five Koin pages are tabs of the one coin setting, each with its own address', () => {
    expect(WALL_SETTINGS_SECTIONS.filter((s) => s.setting === 'coin').map((s) => s.id)).toEqual(['coin']);
    expect(WALL_SETTINGS_SECTIONS.find((s) => s.id === 'coin')!.tabs).toEqual(['asks', 'give', 'pay', 'shop', 'earners']);
    expect(wallSettingsPage('/wall-settings/coin', ['coin'])).toBe('coin');
    for (const tab of ['asks', 'give', 'pay', 'shop', 'earners']) expect(wallSettingsPage(`/wall-settings/coin/${tab}`, ['coin'])).toBe('coin');
    expect(wallSettingsPage('/wall-settings/coin/give', [])).toBeNull();
    expect(wallSettingsPage('/wall-settings/coin/give', ['faces'])).toBeNull();
    expect(wallSettingsPage('/wall-settings/coin/nope', ['coin'])).toBeNull();
    expect(wallSettingsPage('/wall-settings/coin/give/x', ['coin'])).toBeNull();
    expect(wallSettingsPage('/wall-settings/faces/asks', ['faces'])).toBeNull();
    // The old per-page addresses are unknown addresses; no redirect.
    for (const id of ['asks', 'give', 'pay', 'shop', 'earners']) expect(wallSettingsPage(`/wall-settings/${id}`, ['coin'])).toBeNull();
    expect(readFileSync(join(import.meta.dir, '../client/src/screens/wall-settings/koin/KoinParts.tsx'), 'utf8')).not.toContain('WALL_SETTINGS_PATH');
  });

  test('the tabs: five, Asks first with its waiting count, the open one selected, each linking to its address', () => {
    const html = (tab: CoinTab, waiting: number) => render(createElement(CoinTabs, { tab, waiting, go: noop }));
    const out = html('give', 3);
    const order = ['asks', 'give', 'pay', 'shop', 'earners'].map((t) => out.indexOf(`data-tab="${t}"`));
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    expect(order.every((at) => at >= 0)).toBe(true);
    for (const t of ['asks', 'give', 'pay', 'shop', 'earners']) expect(out).toContain(`href="/wall-settings/coin/${t}"`);
    expect(out.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(out).toMatch(/id="coin-tab-give"[^>]*aria-selected="true"|aria-selected="true"[^>]*id="coin-tab-give"/);
    expect(out).toContain('<span class="coin-count">3</span>');
    expect(html('asks', 120)).toContain('99+');
    expect(html('asks', 0)).not.toContain('coin-count');
    expect(coinTabOf('/wall-settings/coin')).toBe('asks');
    expect(coinTabOf('/wall-settings/coin/pay')).toBe('pay');
  });

  test('a tab link goes to its address through the app, not a page load', () => {
    const went: string[] = [];
    const tree = CoinTabs({ tab: 'asks', waiting: 0, go: (href) => went.push(href) }) as any;
    const links = [tree.props.children].flat() as any[];
    links[2].props.onClick({ preventDefault() {} });
    expect(went).toEqual(['/wall-settings/coin/pay']);
  });

  test('arrow keys, Home and End move between tabs, wrapping', () => {
    const went: string[] = [];
    const tree = CoinTabs({ tab: 'asks', waiting: 0, go: (href) => went.push(href) }) as any;
    const press = (key: string) => tree.props.onKeyDown({ key, preventDefault() {} });
    press('ArrowRight'); press('ArrowLeft'); press('End'); press('Home'); press('x');
    expect(went).toEqual(['/wall-settings/coin/give', '/wall-settings/coin/earners', '/wall-settings/coin/earners', '/wall-settings/coin/asks']);
  });

  test('the pages call only the parents\' phone routes', () => {
    const client = readFileSync(join(import.meta.dir, '../client/src/screens/wall-settings/koin/koin-client.ts'), 'utf8');
    const addresses = [...client.matchAll(/`?['`](\/api\/[^'`$]+)/g)].map((m) => m[1]);
    expect(addresses.length).toBeGreaterThanOrEqual(4);
    for (const address of addresses) expect(address!.startsWith('/api/m/tasks/koin/'), address).toBe(true);
  });
});

describe('when a send fails, the page says whether it knows', () => {
  // The Koin review's note: the give page said "That was not saved" when the answer was lost, and it
  // may have been saved. Only an answer from the house refusing it is a definite no.
  const SECTIONS = ['GiveSection', 'PaySection', 'EarnersSection'];
  test('a refusal the house answered is a definite no; a lost answer is "not sure", never "not saved"', async () => {
    const words = (await import('../client/src/screens/wall-settings/koin/koin-client.ts') as Record<string, unknown>).sendFailureWords as (error: unknown, retry: string) => string;
    expect(typeof words).toBe('function');
    const refused = Object.assign(new Error('switch her on to earn Koin first'), { status: 400 });
    expect(words(refused, 'Tap again.')).toBe('switch her on to earn Koin first That was not saved.');
    for (const lost of [new TypeError('Failed to fetch'), new SyntaxError('Unexpected end of JSON input'), Object.assign(new Error('something went wrong'), { status: 502 }), 'gone']) {
      const said = words(lost, 'Tap again: it will not give twice.');
      expect(said, String(lost)).toContain('not sure');
      expect(said, String(lost)).not.toContain('not saved');
      expect(said, String(lost)).toContain('Tap again: it will not give twice.');
    }
  });
  test('each of the three pages says it through those words', () => {
    for (const section of SECTIONS) {
      const source = readFileSync(join(import.meta.dir, `../client/src/screens/wall-settings/koin/${section}.tsx`), 'utf8');
      expect(source, section).toContain('sendFailureWords(');
      expect(source, section).not.toContain('not saved');
    }
  });
});

describe('her own list says what a task pays (ISC-121)', () => {
  // Restated for release G3 (2026-11-22): the wall's list now shows it too, beside the box (test/koin-wall-client.test.tsx).
  test('her phone list shows the pay beside the task, and earned once done; the wall\'s list shows it beside the box', async () => {
    const { TaskRow } = await import('../client/src/screens/TaskList.tsx');
    const item = { id: 't1', name: 'Water the made-up fern', picture: 'fern', part: 'anytime', day: '2026-11-22', done: false, state: 'to_do', steps: [], note: null, habit: false, streak: null, your_turn: false, repeat: 'every day', pays: 3 } as never;
    const actions = { onMark: noop, onHear: noop };
    expect(wordsOf(render(createElement(TaskRow, { item, readAloud: false, actions })))).toContain('Any time today · pays 3 Koin');
    expect(wordsOf(render(createElement(TaskRow, { item: { ...(item as object), done: true, state: 'done' } as never, readAloud: false, actions })))).toContain('Any time today · earned 3 Koin');
    const wall = render(createElement(TaskRow, { item, readAloud: false, actions, links: false }));
    expect(wall).not.toContain('Any time today · pays');
    expect(wall).toContain('class="tasks-pays"');
    expect(render(createElement(TaskRow, { item: { ...(item as object), pays: null } as never, readAloud: false, actions }))).not.toContain('Koin');
  });
});
