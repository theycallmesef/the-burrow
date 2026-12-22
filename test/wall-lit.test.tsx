/**
 * The highlight ring (#134 for #46; approved mockup design/mockups/wall-ring.html): the home board,
 * mounted on made-up panels and a hand-moved clock, lights the dinner place for 15 seconds after a
 * recent save, once a save, and only while the board itself shows.
 */
import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import type { WallPanel } from '../client/src/wall/contract.ts';
import { HomeBoard } from '../client/src/wall/home/HomeBoard.tsx';
import type { RecentSave } from '../shared/wall-settings.ts';
import { installTinyDom } from './fixtures/tiny-dom.ts';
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
  pending: () => number;
};

async function wall(body: (wall: Wall) => Promise<void>): Promise<void> {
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
          onDoor: () => {}, onRing: () => {}, pat: null, places: ['dinner'], ...how,
        }));
      }),
      door: () => act(async () => { root.render(null); }),
      wait: (ms) => act(async () => { await clock.advance(ms); }),
      rings: () => rings().map((ring) => ring.getAttribute('data-lit')),
      styleOf: (name) => rings()[0]!.style[name],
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
    const [before, moving] = css.split('@media (prefers-reduced-motion: no-preference)');
    expect(before).not.toContain('animation');
    expect(moving).toContain('.wall-lit { animation: wall-lit-pulse 2.5s ease-in-out infinite; }');
    expect(css).toContain('@keyframes wall-lit-pulse { 50% { opacity: .82; } }');
  });
});
