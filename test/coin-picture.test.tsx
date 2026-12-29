// The coin's picture beside every balance and price on the portal (#226), with the stress family's 99,999 and 10,000.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AdminPerson, TaskItem } from '../client/src/api.ts';
import { Coin, CoinAmount } from '../client/src/Coin.tsx';
import { TaskRow } from '../client/src/screens/TaskList.tsx';
import { AsksView } from '../client/src/screens/wall-settings/koin/AsksSection.tsx';
import { EarnersView } from '../client/src/screens/wall-settings/koin/EarnersSection.tsx';
import { GiveView } from '../client/src/screens/wall-settings/koin/GiveSection.tsx';
import { PayView } from '../client/src/screens/wall-settings/koin/PaySection.tsx';
import { ShopView } from '../client/src/screens/wall-settings/koin/ShopSection.tsx';
import type { KoinFamily } from '../client/src/screens/wall-settings/koin/koin-client.ts';
import { STRESS, type StressMember } from './fixtures/stress-family.ts';
import { stressHouse } from './fixtures/stress-house.ts';
import { closeScreens, openScreen } from './fixtures/stress-screen.ts';

/** What a reader hears: the text outside anything hidden from them, a picture by its words. */
const heard = (html: string) => html
  .replace(/<span class="coin-picture" aria-hidden="true">.*?<\/span>/g, '')
  .replace(/<img[^>]*alt="([^"]*)"[^>]*>/g, '$1')
  .replace(/<[^>]*>/g, '');
/** The number each coin picture stands beside. */
const beside = (html: string) => [...html.matchAll(/<span class="coin"><span class="coin-picture" aria-hidden="true"><img[^>]*src="\/wall\/kit\/koin-small\.svg"[^>]*><\/span>([^<]*)<\/span>/g)].map((m) => m[1]);
const draw = (node: ReactNode) => renderToStaticMarkup(node);

const FAMILY: KoinFamily = {
  people: [{ id: 'u1', name: 'Maya', glyph: '', earns: true, balance: 99_999, history: [
    { seq: 2, kind: 'earn', amount: 500, at: '2026-12-01T10:00:00Z', day: '2026-12-01', task_name: 'Dishes', reason: null },
    { seq: 1, kind: 'spend', amount: 0, at: '2026-12-01T09:00:00Z', day: null, task_name: null, reason: null },
  ] }],
  tasks: [
    { id: 't1', name: 'Dishes', picture: 'any', who: ['u1'], mode: 'each', parts: ['any'], pays: 500, needs_setting: false },
    { id: 't2', name: 'Bed', picture: 'any', who: ['u1'], mode: 'each', parts: ['any'], pays: null, needs_setting: false },
  ],
  shop: [{ id: 's1', name: 'A trip', picture: 'any', price: 10_000 }],
  asks: { waiting: [{ seq: 3, user_id: 'u1', name: 'Maya', item_name: 'A trip', price: 10_000, at: '2026-12-01T10:00:00Z', balance: 89_999 }], answered_today: [] },
};
const none = () => {};

describe('the coin component', () => {
  test('draws the kit\'s small coin beside the number, for the eye alone', () => {
    const html = draw(<Coin>{99_999}</Coin>);
    expect(beside(html)).toEqual(['99999']);
    expect(heard(html)).toBe('99999');
  });

  test('a balance says the amount and the coin\'s name once; a debt says it is owed', () => {
    expect(heard(draw(<CoinAmount amount={99_999} />))).toBe('99999 Koin');
    expect(heard(draw(<CoinAmount amount={-3} />))).toBe('owes 3');
    expect(beside(draw(<CoinAmount amount={-3} />))).toEqual(['3']);
  });
});

describe('the coin beside every amount on the parents\' coin pages and a task\'s pay', () => {
  test('a task\'s pay on the portal\'s list', () => {
    const item = { id: 't', name: 'Dishes', picture: 'any', part: 'any', done: false, state: 'todo', steps: [], habit: false, streak: null, your_turn: false, note: null, pays: 500 } as unknown as TaskItem;
    const html = draw(<TaskRow item={item} readAloud={false} actions={{ saving: null, onMark: none, onHear: none } as never} />);
    expect(beside(html)).toEqual(['500']);
    expect(heard(html)).toContain('pays 500 Koin');
  });

  test('a request\'s price, what is set aside and what is left', () => {
    const html = draw(<AsksView asks={FAMILY.asks} saving={null} message="" onAnswer={none} />);
    expect(beside(html)).toEqual(['10000', '10000', '89999']);
    expect(heard(html)).toContain('Set aside 10000 · left after 89999 Koin');
  });

  test('each kid\'s balance, before and after a gift, and the coin story', () => {
    expect(beside(draw(<EarnersView family={FAMILY} saving={null} message="" onEarns={none} />))).toEqual(['99999']);
    const html = draw(<GiveView family={FAMILY} draft={{ girl: 'u1', give: true, amount: 5, reason: 'Kind' }} saving={false} message="" actions={{ onDraft: none, onSend: none }} />);
    expect(beside(html)).toEqual(['99999', '99999', '100004', '+500']);
    expect(heard(html)).toContain('+500 for Dishes');
    expect(heard(html)).toContain('A request said yes to');
  });

  test('what a job pays, and in words when it pays nothing or its pay cannot be read', () => {
    const tasks = [...FAMILY.tasks, { ...FAMILY.tasks[1]!, id: 't3', needs_setting: true }];
    const html = draw(<PayView family={{ ...FAMILY, tasks }} picked="u1" saving={null} message="" actions={{ onPick: none, onEarns: none, onPay: none }} />);
    expect(beside(html)).toEqual(['500']);
    expect(heard(html)).toContain('Pays 500 Koin');
    expect(heard(html)).toContain('Pays nothing');
    expect(heard(html)).toContain('Not a whole number: set it again');
  });

  test('a price in the shop', () => {
    const html = draw(<ShopView shop={FAMILY.shop} draft={null} saving={false} message="" actions={{} as never} />);
    expect(beside(html)).toEqual(['10000']);
    expect(heard(html)).toContain('10000 Koin');
  });
});

describe('the balance on a family page and the Profile page', () => {
  const [parent] = STRESS.parents as [StressMember];
  const [rich, sibling] = STRESS.earners as [StressMember, StressMember];
  let house: Awaited<ReturnType<typeof stressHouse>>;
  beforeAll(async () => { house = await stressHouse(); }, 60_000);
  afterAll(() => house.close());
  afterEach(closeScreens);

  const family = (viewer: StressMember) => openScreen(house, viewer, async (me) => {
    const { Family } = await import('../client/src/screens/Family.tsx');
    return <Family me={me} go={none} justArchived={null} onAdded={none} />;
  });
  const profile = async (viewer: StressMember, subject: StressMember) => {
    const { slug } = (await house.get<AdminPerson[]>('/api/admin/people', parent)).find((p) => p.username === subject.username)!;
    const screen = await openScreen(house, viewer, async (me) => {
      const { Profile } = await import('../client/src/screens/Profile.tsx');
      return <Profile me={me} slug={slug} justAdded={false} go={none} onSelfSaved={none} onArchived={none} />;
    });
    await screen.settle(() => screen.all('.fc-facts').length > 0);
    return screen;
  };
  const amounts = (screen: { all: (s: string) => { textContent: string }[] }) => screen.all('.coin').map((el) => el.textContent);

  test('a parent sees every kid\'s, a kid only their own', async () => {
    const all = await family(parent);
    await all.settle(() => all.all('.coin').length > 0);
    expect(amounts(all)).toHaveLength(STRESS.earners.length);
    expect(amounts(all)).toContain('99999');
    await closeScreens();
    const own = await family(rich);
    await own.settle(() => own.all('.coin').length > 0);
    expect(amounts(own)).toEqual(['99999']);
  });

  test('a guest asks for no balance; a kid who earns shows one even at nothing, and one switched off only what is left', async () => {
    const { readBalances } = await import('../client/src/balances.ts');
    const fetchBefore = globalThis.fetch;
    let asked = 0;
    const reads = async (role: 'guest' | 'member', story: { earns: boolean; balance: number }) => {
      globalThis.fetch = (async () => { asked += 1; return Response.json(story); }) as unknown as typeof fetch;
      return [...await readBalances({ id: 'u1', role })];
    };
    try {
      expect(await reads('guest', { earns: true, balance: 5 })).toEqual([]);
      expect(asked).toBe(0);
      expect(await reads('member', { earns: true, balance: 0 })).toEqual([['u1', 0]]);
      expect(await reads('member', { earns: false, balance: 0 })).toEqual([]);
      expect(await reads('member', { earns: false, balance: 7 })).toEqual([['u1', 7]]);
      expect(await reads('member', { earns: false, balance: -3 })).toEqual([['u1', -3]]);
    } finally {
      globalThis.fetch = fetchBefore;
    }
  });

  test('the app says whether a kid earns beside their own balance', async () => {
    const story = (who: StressMember) => house.get<{ earns: boolean; balance: number }>('/api/m/tasks/koin', who);
    expect(await story(rich)).toMatchObject({ earns: true, balance: 99_999 });
    expect(await story(parent)).toMatchObject({ earns: false, balance: 0 });
  });

  test('the Profile page follows the same rule', async () => {
    expect(amounts(await profile(parent, rich))).toEqual(['99999']);
    await closeScreens();
    expect(amounts(await profile(rich, rich))).toEqual(['99999']);
    await closeScreens();
    expect(amounts(await profile(sibling, rich))).toEqual([]);
    await closeScreens();
    expect(amounts(await profile(parent, parent))).toEqual([]);
  });

  test('archiving a kid with asks waiting shows the coin by what they get back', async () => {
    const screen = await profile(parent, STRESS.earners[2]!);
    await screen.press('button[data-edit]');
    await screen.settle(() => screen.text().includes('get back the'));
    expect(screen.all('dialog .coin').map((el) => el.textContent)).toEqual(['Koin']);
  });
});
