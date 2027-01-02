/**
 * The highlight ring (#134, #135 for #46; approved mockup design/mockups/wall-ring.html): the home board,
 * mounted on made-up panels and a hand-moved clock, lights what a recent save changed (a place, a
 * child's balance or a block) for 15 seconds, once a save, and only while the board itself shows.
 */
import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import type { WallPanel } from '../client/src/wall/contract.ts';
import { HomeBoard } from '../client/src/wall/home/HomeBoard.tsx';
import type { RecentSave } from '../shared/wall-settings.ts';
import type { WallPlaceId } from '../client/src/wall/home/places.ts';
import { installTinyDom, type TinyElement } from './fixtures/tiny-dom.ts';
import { fakeClock, source } from './wall-note-rig.ts';

/** 5:18 PM in the house on a made-up Sunday. */
const NOW = new Date('2026-11-22T23:18:00Z');
const TONIGHT = [{ day: '2026-11-22', dish: 'Made-up stew' }];
const dinner = (id: number): RecentSave => ({ setting: 'dinner', id });

/** Music and the photo are hidden, so nothing on the board reaches for the network. */
const panelOf = (recentSaves: RecentSave[] | undefined, dishes: { day: string; dish: string }[] | null = TONIGHT, hidden = ['music', 'photo']) => ({
  today: NOW.toISOString(), hidden, recentSaves, blocks: { grocery: dishes ? { needs: 0, dinner: dishes } : { needs: 0 } },
} as unknown as WallPanel);

type Shown = { under?: boolean; covered?: boolean };
type Wall = {
  show: (panel: WallPanel | null, how?: Shown) => Promise<void>;
  /** A door opens: the board leaves the stage. */
  door: () => Promise<void>;
  wait: (ms: number) => Promise<void>;
  rings: () => (string | null)[];
  styleOf: (name: string) => unknown;
  /** Each ring: what it lights and its box, as left, top, width, height. */
  boxes: () => [string | null, ...unknown[]][];
  /** The elements a selector finds, to place by hand: this DOM has no layout. */
  find: (selector: string) => TinyElement[];
  pending: () => number;
};

async function wall(body: (wall: Wall) => Promise<void>, places: WallPlaceId[] = ['dinner']): Promise<void> {
  const clock = fakeClock();
  const dom = installTinyDom({ setTimeout: clock.schedule, clearTimeout: clock.cancel, setInterval: () => 0, clearInterval: () => {} });
  try {
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');
    const root = createRoot(dom.container as unknown as HTMLElement);
    const rings = () => dom.container.findAll('data-lit');
    await body({
      show: (panel, how = {}) => act(async () => {
        root.render(createElement(HomeBoard, {
          panel, now: NOW, lost: null, music: { busy: false, problem: '', onMedia: () => {} },
          onDoor: () => {}, onRing: () => {}, pat: null, places, ...how,
        }));
      }),
      door: () => act(async () => { root.render(null); }),
      wait: (ms) => act(async () => { await clock.advance(ms); }),
      rings: () => rings().map((ring) => ring.getAttribute('data-lit')),
      styleOf: (name) => rings()[0]!.style[name],
      boxes: () => rings().map((ring) => [ring.getAttribute('data-lit'), ...['left', 'top', 'width', 'height'].map((name) => ring.style[name])]),
      find: (selector) => dom.container.querySelectorAll(selector),
      pending: clock.pending,
    });
    await act(async () => { root.unmount(); });
    expect(clock.pending(), 'no timer outlives the board').toBe(0);
  } finally {
    dom.restore();
  }
}

describe('the ring on the home board', () => {
  test('a new save lights the dinner place, and the ring is gone after 15 seconds', () => wall(async (w) => {
    await w.show(panelOf([]));
    expect(w.rings()).toEqual([]);
    await w.show(panelOf([dinner(7)]));
    expect(w.rings()).toEqual(['dinner']);
    await w.wait(14_900);
    expect(w.rings()).toEqual(['dinner']);
    await w.wait(100);
    expect(w.rings()).toEqual([]);
  }));

  test('nothing lights at start, for a save the first panel already carries', () => wall(async (w) => {
    await w.show(null);
    await w.show(panelOf([dinner(7)]));
    await w.show(panelOf([dinner(7)]));
    expect(w.rings()).toEqual([]);
    // The next one does.
    await w.show(panelOf([dinner(7), dinner(9)]));
    expect(w.rings()).toEqual(['dinner']);
  }));

  test('a save lights once: later panels that still carry it, or no longer do, leave its 15 seconds alone', () => wall(async (w) => {
    await w.show(panelOf([]));
    await w.show(panelOf([dinner(7)]));
    await w.wait(5_000);
    await w.show(panelOf([dinner(7)]));
    await w.wait(5_000);
    await w.show(panelOf([]));
    expect(w.rings()).toEqual(['dinner']);
    await w.wait(5_000);
    expect(w.rings()).toEqual([]);
    await w.show(panelOf([dinner(7)]));
    expect(w.rings()).toEqual([]);
  }));

  test('a repeat save restarts the 15 seconds', () => wall(async (w) => {
    await w.show(panelOf([]));
    await w.show(panelOf([dinner(7)]));
    await w.wait(10_000);
    await w.show(panelOf([dinner(7), dinner(8)]));
    await w.wait(14_900);
    expect(w.rings()).toEqual(['dinner']);
    await w.wait(100);
    expect(w.rings()).toEqual([]);
  }));

  test('no dinner tonight, or Today hidden: nothing lights, then or when the dinner comes back', () => wall(async (w) => {
    await w.show(panelOf([], null));
    await w.show(panelOf([dinner(6)], null));
    expect(w.rings()).toEqual([]);
    await w.show(panelOf([dinner(6), dinner(7)], [{ day: '2026-11-23', dish: 'Tomorrow soup' }]));
    expect(w.rings()).toEqual([]);
    await w.show(panelOf([dinner(7), dinner(8)], TONIGHT, ['today']));
    expect(w.rings()).toEqual([]);
    await w.show(panelOf([dinner(7), dinner(8)]));
    expect(w.rings()).toEqual([]);
  }));

  test('a save that lands under the front page or Memories is skipped, not queued', () => wall(async (w) => {
    await w.show(panelOf([]));
    for (const [id, how] of [[7, { covered: true }], [8, { under: true }]] as const) {
      await w.show(panelOf([dinner(id)]), how);
      expect(w.rings()).toEqual([]);
      await w.show(panelOf([dinner(id)]));
      expect(w.rings()).toEqual([]);
    }
  }));

  test('a ring already lit is not drawn over by a layer', () => wall(async (w) => {
    await w.show(panelOf([]));
    await w.show(panelOf([dinner(7)]));
    await w.show(panelOf([dinner(7)]), { covered: true });
    expect(w.rings()).toEqual([]);
  }));

  test('a save that lands behind a door is skipped when the board comes back', () => wall(async (w) => {
    await w.show(panelOf([]));
    await w.door();
    await w.show(panelOf([dinner(7)]));
    expect(w.rings()).toEqual([]);
  }));

  test('a setting the wall has no ring for lights nothing', () => wall(async (w) => {
    await w.show(panelOf([]));
    await w.show(panelOf([{ setting: 'night', id: 7 }, { setting: 'constructor', id: 8 }]));
    expect(w.rings()).toEqual([]);
    expect(w.pending()).toBe(0);
  }));

  test('the ring stands round the dinner as the approved mockup draws it, and follows a grown Today', () => wall(async (w) => {
    // The mockup: the dinner at 76, 460 (636 by 66), the ring 8 px out at the sides, 4 below, 7 in at the top.
    await w.show(panelOf([], TONIGHT, ['photo']));
    await w.show(panelOf([dinner(7)], TONIGHT, ['photo']));
    expect([w.styleOf('left'), w.styleOf('top'), w.styleOf('width'), w.styleOf('height')]).toEqual(['68px', '467px', '652px', '63px']);
    // Music hidden: Today runs to 840, so its foot and the dinner drop by 288.
    await w.show(panelOf([dinner(7)]));
    expect(w.styleOf('top')).toBe('755px');
  }));
});

describe('each wall setting lights what it changed (#135)', () => {
  const save = (setting: string, id: number, child?: string): RecentSave => ({ setting, id, ...(child ? { child } : {}) });
  const DAY = '2026-11-22';
  const event = (id: string, title: string, hours: number) => ({
    id: `family:${id}`, feed: 'family', title, location: null, all_day: false, days: [DAY], start_date: null, end_date: null, start_label: 'x', end_label: null,
    start: new Date(NOW.getTime() + hours * 3_600_000).toISOString(), end: new Date(NOW.getTime() + hours * 3_600_000 + 1_800_000).toISOString(),
  });
  const list = (id: string, name: string, koin: boolean) => ({ id, name, glyph: '', items: [], ...(koin ? { koin: { balance: 12, waiting: 0, newest: null } } : {}) });
  const blocks = {
    grocery: { needs: 0, dinner: TONIGHT },
    calendar: {
      date: DAY, stale: false, synced_at: null, pill: null, feeds: [], events: [event('a', 'Maya: made-up swim', 1), event('b', 'Leo: made-up piano', 2)],
      countdowns: [{ id: 'cd1', label: 'Made-up trip', date: '2026-12-04', days_left: 12, words: '12 days' }],
    },
    pensieve: { status: 'not_connected', asOf: null, slides: [], people: [{ id: 'u-maya', name: 'Maya', names: ['Maya'], face: '/made-up' }] },
    // Nora's list is on the board, and she does not earn.
    tasks: { day: DAY, current_part: 'anytime', lists: [list('u-maya', 'Maya', true), list('u-leo', 'Leo', true), list('u-nora', 'Nora', false)] },
  };
  type Blocks = Partial<Record<keyof typeof blocks, unknown>>;
  const full = (recentSaves: RecentSave[], { hidden = [], ...change }: Blocks & { hidden?: string[] } = {}) =>
    ({ today: NOW.toISOString(), hidden, recentSaves, blocks: { ...blocks, ...change } }) as unknown as WallPanel;
  const ALL: WallPlaceId[] = ['note', 'dinner', 'countdown', 'koin', 'people'];
  const board = (body: (w: Wall) => Promise<void>) => wall(body, ALL);
  /** Lays the drawn board out by hand, as a browser might: the balances and faces inside their blocks. */
  const layOut = (w: Wall) => {
    const put = (element: TinyElement, left: number, top: number, width: number, height: number) => { element.layout = { left, top, width, height }; };
    put(w.find('.wall-home')[0]!, 5000, 5000, 1920, 1080);
    put(w.find('.wall-today')[0]!, 44, 152, 700, 400);
    put(w.find('.wall-tasks')[0]!, 772, 152, 540, 688);
    w.find('.wall-koin').forEach((pill, at) => put(pill, 50 + at * 165, 260, 110, 52));
    w.find('[data-place="people"]').forEach((place, at) => put(place, 224, 90 + at * 100, 120, 54));
    put(w.find('[data-place="countdown"]')[0]!, 22, 606, 496, 62);
  };

  test('each place, its own ring where the mockup draws it, gone after 15 seconds', () => board(async (w) => {
    await w.show(full([]));
    layOut(w);
    const each: [RecentSave, unknown[][]][] = [
      [save('faces', 1), [['people', '266px', '240px', '124px', '58px'], ['people', '266px', '340px', '124px', '58px']]],
      [save('countdowns', 2), [['countdown', '791px', '756px', '502px', '66px']]],
      [save('note', 3), [['note', '1342px', '182px', '228px', '270px']]],
      [save('calendar', 4), [['today', '44px', '152px', '700px', '400px']]],
      [save('coin', 5, 'u-leo'), [['koin', '990px', '415px', '104px', '46px']]],
      [save('coin', 6), [['koin', '825px', '415px', '104px', '46px'], ['koin', '990px', '415px', '104px', '46px']]],
    ];
    for (const [one, rings] of each) {
      await w.show(full([one]));
      expect(w.boxes(), one.setting).toEqual(rings as never);
      await w.wait(14_900);
      expect(w.rings(), one.setting).toHaveLength(rings.length);
      await w.wait(100);
      expect(w.rings(), one.setting).toEqual([]);
    }
  }));

  test('the tilt of the note is its ring\'s too, and a ring inside a block has none', () => board(async (w) => {
    await w.show(full([]));
    await w.show(full([save('note', 1)]));
    expect(w.styleOf('transform')).toBe('rotate(-2.4deg)');
    await w.wait(15_000);
    await w.show(full([save('dinner', 2)]));
    expect(w.styleOf('transform')).toBeUndefined();
  }));

  test('a ring follows what it lights when the board draws it elsewhere', () => board(async (w) => {
    await w.show(full([]));
    layOut(w);
    await w.show(full([save('countdowns', 1)]));
    w.find('[data-place="countdown"]')[0]!.layout!.top = 500;
    await w.show(full([save('countdowns', 1)]));
    expect(w.boxes()).toEqual([['countdown', '791px', '650px', '502px', '66px']]);
  }));

  test('several saves light on separate timers, two children\'s among them', () => board(async (w) => {
    await w.show(full([]));
    await w.show(full([save('dinner', 1), save('coin', 2, 'u-maya')]));
    expect(w.rings()).toEqual(['dinner', 'koin']);
    await w.wait(5_000);
    await w.show(full([save('dinner', 1), save('coin', 2, 'u-maya'), save('coin', 3, 'u-leo')]));
    expect(w.rings()).toEqual(['dinner', 'koin', 'koin']);
    await w.wait(5_000);
    await w.show(full([save('countdowns', 4)]));
    expect(w.rings()).toEqual(['dinner', 'koin', 'koin', 'countdown']);
    await w.wait(5_000);
    expect(w.rings()).toEqual(['koin', 'countdown']);
    await w.wait(5_000);
    expect(w.rings()).toEqual(['countdown']);
    await w.wait(5_000);
    expect(w.rings()).toEqual([]);
  }));

  test('a household coin save starts a lit child\'s time again, and she has one ring', () => board(async (w) => {
    await w.show(full([]));
    await w.show(full([save('coin', 1, 'u-maya')]));
    await w.wait(10_000);
    await w.show(full([save('coin', 2)]));
    expect(w.rings()).toEqual(['koin', 'koin']);
    await w.wait(14_900);
    expect(w.rings()).toEqual(['koin', 'koin']);
    await w.wait(100);
    expect(w.rings()).toEqual([]);
  }));

  test('a coin save for a child with no balance on the board lights nobody', () => board(async (w) => {
    await w.show(full([]));
    await w.show(full([save('coin', 1, 'u-nora'), save('coin', 2, 'u-elsewhere')]));
    expect(w.rings()).toEqual([]);
    expect(w.pending()).toBe(0);
  }));

  test('a hidden block\'s settings light nothing; the note, pinned on the stage, still does with the Photo hidden', () => board(async (w) => {
    await w.show(full([], { hidden: ['today', 'photo'] }));
    await w.show(full([save('faces', 1), save('dinner', 2), save('calendar', 3)], { hidden: ['today', 'photo'] }));
    expect(w.rings()).toEqual([]);
    await w.show(full([save('note', 4)], { hidden: ['today', 'photo'] }));
    expect(w.rings()).toEqual(['note']);
  }));

  test('with Tasks hidden a coin or countdown save lights nothing, then or once Tasks is back (#284)', () => board(async (w) => {
    const saves = [save('coin', 1), save('coin', 2, 'u-maya'), save('countdowns', 3)];
    await w.show(full([], { hidden: ['tasks'] }));
    await w.show(full(saves, { hidden: ['tasks'] }));
    expect(w.rings()).toEqual([]);
    expect(w.pending()).toBe(0);
    await w.show(full(saves));
    expect(w.rings()).toEqual([]);
  }));

  test('hiding Tasks lights the blocks that widened; the ring of a Verse stepped round the note is its outline (#284)', () => board(async (w) => {
    await w.show(full([]));
    await w.show(full([save('blocks', 1)], { hidden: ['tasks'] }));
    // The photo beside the note does not widen, nor the verse under it.
    expect(w.boxes()).toEqual([['today', '44px', '152px', '1268px', '400px'], ['music', '44px', '580px', '1268px', '260px']]);
    await w.wait(15_000);
    // The dinner's ring runs the wide Today's dinner.
    await w.show(full([save('dinner', 2)], { hidden: ['tasks'] }));
    expect(w.boxes()).toEqual([['dinner', '68px', '467px', '1220px', '63px']]);
    await w.wait(15_000);
    await w.show(full([save('blocks', 3)], { hidden: ['tasks', 'photo'] }));
    expect(w.boxes()).toEqual([['verse', '1092px', '152px', '784px', '688px']]);
    expect(w.find('.wall-lit-step path')).toHaveLength(2);
  }));

  test('with the left column hidden a dinner or faces save lights nothing, then or once it is back (#285)', () => board(async (w) => {
    const saves = [save('dinner', 1), save('faces', 2), save('calendar', 3)];
    await w.show(full([], { hidden: ['today', 'music'] }));
    await w.show(full(saves, { hidden: ['today', 'music'] }));
    expect(w.rings()).toEqual([]);
    expect(w.pending()).toBe(0);
    await w.show(full(saves));
    expect(w.rings()).toEqual([]);
  }));

  test('hiding a side column lights the blocks that widened, a stepped Tasks by its outline (#285)', () => board(async (w) => {
    await w.show(full([]));
    await w.show(full([save('blocks', 1)], { hidden: ['today', 'music'] }));
    expect(w.boxes()).toEqual([['tasks', '44px', '152px', '1268px', '688px']]);
    await w.wait(15_000);
    await w.show(full([]));
    await w.show(full([save('blocks', 2)], { hidden: ['photo', 'verse'] }));
    expect(w.boxes()).toEqual([['today', '44px', '152px', '832px', '400px'], ['music', '44px', '580px', '832px', '260px'], ['tasks', '904px', '152px', '972px', '688px']]);
    expect(w.find('.wall-lit-step path')).toHaveLength(2);
  }));

  test('a place that is not on the board today lights nothing, and neither do the night hours', () => board(async (w) => {
    const bare = { calendar: { ...blocks.calendar, events: [], countdowns: [] }, tasks: null };
    await w.show(full([], bare));
    await w.show(full([save('faces', 1), save('countdowns', 2), save('coin', 3), save('night', 4)], bare));
    expect(w.rings()).toEqual([]);
    // Nor when the places come back.
    await w.show(full([save('faces', 1), save('countdowns', 2), save('coin', 3), save('night', 4)]));
    expect(w.rings()).toEqual([]);
  }));

  test('Blocks on the wall lights the block that grew, and only that one', () => board(async (w) => {
    await w.show(full([]));
    await w.show(full([save('blocks', 1)], { hidden: ['music'] }));
    expect(w.boxes()).toEqual([['today', '44px', '152px', '700px', '688px']]);
    await w.wait(15_000);
    // Music was hidden already: hiding the photo grows Verse, beside the note.
    await w.show(full([save('blocks', 2)], { hidden: ['music', 'photo'] }));
    expect(w.boxes()).toEqual([['verse', '1584px', '152px', '292px', '688px']]);
    await w.wait(15_000);
    // One swapped for its partner: the one shown again takes the column.
    await w.show(full([save('blocks', 3)], { hidden: ['today', 'photo'] }));
    expect(w.rings()).toEqual(['music']);
    await w.wait(15_000);
    // Shown again, or saved with nothing changed: nothing grew.
    await w.show(full([save('blocks', 4)], { hidden: ['today'] }));
    await w.show(full([save('blocks', 5)], { hidden: ['today'] }));
    expect(w.rings()).toEqual([]);
  }));

  test('a block that grew under a layer is not lit by a later save', () => board(async (w) => {
    await w.show(full([]));
    await w.show(full([save('blocks', 1)], { hidden: ['music'] }), { covered: true });
    await w.show(full([save('blocks', 1), save('blocks', 2)], { hidden: ['music', 'verse'] }));
    expect(w.rings()).toEqual(['photo']);
    expect(w.styleOf('transform')).toBe('rotate(0.8deg)');
  }));
});

describe('how the ring is drawn', () => {
  const css = source('client/src/wall/wall-lit.css').replace(/\/\*[\s\S]*?\*\//g, '');
  test('the accent, a shadow only, no taps, no transition; it pulses only for those who have not asked for less motion', () => {
    const rule = /^\.wall-lit \{([^}]*)\}/m.exec(css)![1]!;
    expect(rule).toContain('position: absolute');
    expect(rule).toContain('pointer-events: none');
    // The corner comes from the look (UX rule 9); 10px, as the mockup draws it, on the default 4px.
    expect(rule).toContain('border-radius: calc(var(--radius) + 6px)');
    expect(rule).toMatch(/box-shadow: 0 0 0 5px var\(--accent\)/);
    expect(rule).not.toContain('animation');
    expect(css).not.toMatch(/transition|background|border:|outline/);
    // The faces and the balances are round; a balance has no soft edge, its neighbour stands too near.
    expect(css).toContain('.wall-lit[data-lit="people"] { border-radius: var(--radius-pill); }');
    expect(css).toContain('.wall-lit-pill { border-radius: var(--radius-pill); box-shadow: 0 0 0 5px var(--accent); }');
    // Where cream meets the ground: a band inside in the accent, one outside in the ground's accent, at the block's corner (8px) or the slip's (6px) on the default 4px.
    expect(css).toContain('.wall-lit-edge { border-radius: calc(var(--radius) + 4px); box-shadow: inset 0 0 0 5px var(--accent), 0 0 0 5px var(--on-accent); }');
    expect(css).toContain('.wall-lit-edge[data-lit="note"] { border-radius: calc(var(--radius) + 2px); }');
    const [before, moving] = css.split('@media (prefers-reduced-motion: no-preference)');
    expect(before).not.toContain('animation');
    expect(moving).toContain('.wall-lit { animation: wall-lit-pulse 2.5s ease-in-out infinite; }');
    expect(css).toContain('@keyframes wall-lit-pulse { 50% { opacity: .82; } }');
  });
});
