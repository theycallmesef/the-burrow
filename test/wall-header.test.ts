/**
 * The wall's header (run ISA burrow-wall-command-center, F1: ISC-27, ISC-92):
 * the house's own date and time whatever zone the device is in, and a plain
 * line when the Burrow has not answered for five minutes.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { houseClock, houseLostLine, HOUSE_TZ, LOST_AFTER_MS, CLOCK_TICK_MS } from '../client/src/wall/home/header.ts';
import { WallHeader } from '../client/src/wall/home/WallHeader.tsx';
import { HOUSE_NAME_STEPS, pickLineStep } from '../client/src/wall/home/fit.ts';
import { wallBlockBox } from '../client/src/wall/home/blocks.ts';
import { createPanelReader } from '../client/src/wall/home/reader.ts';
import { setSkin } from '../client/src/skin.ts';
import { WALL_DOCK } from '../client/src/wall/contract.ts';
import { WALL_VIEW_TITLE } from '../client/src/wall/views/WallViewBar.tsx';
import { STRESS } from './fixtures/stress-family.ts';
import { installTinyDom, TinyElement } from './fixtures/tiny-dom.ts';

describe('wall header · clock', () => {
  test('the clock and the date are the house\'s, America/Chicago, whatever zone the device is in', () => {
    expect(HOUSE_TZ).toBe('America/Chicago');
    // 20:34 UTC is 2:34 PM in Pine Ridge in November (CST, UTC-6).
    expect(houseClock(new Date('2026-11-21T20:34:10Z'))).toEqual({ time: '2:34', half: 'PM', date: 'Saturday 21 November' });
    // Just past midnight UTC is still Saturday evening at the house.
    expect(houseClock(new Date('2026-11-22T01:05:00Z'))).toEqual({ time: '7:05', half: 'PM', date: 'Saturday 21 November' });
    // Summer time: 13:00 UTC is 8 AM CDT.
    expect(houseClock(new Date('2026-07-04T13:00:00Z')).time).toBe('8:00');
  });

  test('the clock is read again often enough to be never more than 60 seconds behind', () => {
    expect(CLOCK_TICK_MS).toBeLessThanOrEqual(15_000);
    const html = renderToStaticMarkup(createElement(WallHeader, { now: new Date('2026-11-21T20:34:10Z'), lost: null }));
    expect(html).toContain('data-wall-block="header"');
    expect(html).toContain('THE BURROW');
    expect(html).toContain('2:34');
    expect(html).toContain('Saturday 21 November');
  });
});

describe('wall header · the skin', () => {
  test('the house word and the dock lines come from the skin, so a look renames them', () => {
    setSkin({ houseName: 'Clan Oak', tasks: 'Missions', theMapShort: 'Schematics', spells: 'protocols' });
    try {
      const html = renderToStaticMarkup(createElement(WallHeader, { now: new Date('2026-11-21T20:34:10Z'), lost: null }));
      expect(html).toContain('CLAN OAK');
      expect(html).not.toContain('THE BURROW');
      expect(WALL_DOCK.find((d) => d.id === 'family')!.sub).toBe('missions · verses');
      expect(WALL_VIEW_TITLE.family.sub).toBe('missions · verses');
      expect(WALL_DOCK.find((d) => d.id === 'house')!.sub).toBe('Schematics · lights · protocols');
    } finally {
      setSkin(null);
    }
  });
});

describe('wall header · lost', () => {
  test('five minutes with no answer: a line in words, which clears on the next good read', async () => {
    expect(LOST_AFTER_MS).toBe(5 * 60_000);
    const opened = Date.parse('2026-11-21T20:00:00Z');
    let clock = opened;
    let failing = false;
    const reader = createPanelReader({
      load: async () => { if (failing) throw new Error('offline'); return { today: '2026-11-21T20:00:00Z', blocks: {} } as never; },
      apply: () => {},
      now: () => clock,
    });
    await reader.read();
    expect(houseLostLine(reader.heardAt(), opened, clock)).toBeNull();
    failing = true;
    for (let minute = 1; minute <= 4; minute++) {
      clock += 60_000;
      await reader.read();
      expect(houseLostLine(reader.heardAt(), opened, clock), `minute ${minute}`).toBeNull();
    }
    clock += 60_000;
    await reader.read();
    expect(houseLostLine(reader.heardAt(), opened, clock)).toBe('Lost the house · last heard 2:00 PM');
    const html = renderToStaticMarkup(createElement(WallHeader, { now: new Date(clock), lost: houseLostLine(reader.heardAt(), opened, clock) }));
    expect(html).toContain('role="alert"');
    expect(html).toContain('Lost the house · last heard 2:00 PM');
    failing = false;
    clock += 60_000;
    await reader.read();
    expect(houseLostLine(reader.heardAt(), opened, clock)).toBeNull();
  });
});

describe('wall header · a long house name (#154)', () => {
  test('the everyday type first, one line before two, never under 20 px, and cut only past the last step', () => {
    expect(HOUSE_NAME_STEPS[0]).toEqual({ size: 46, lines: 1 });
    const sizes = HOUSE_NAME_STEPS.map((step) => step.size);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(20);
    expect(pickLineStep(HOUSE_NAME_STEPS, () => true)).toEqual({ size: 46, lines: 1, cut: false });
    expect(pickLineStep(HOUSE_NAME_STEPS, (step) => step.lines === 2)).toEqual({ size: 30, lines: 2, cut: false });
    expect(pickLineStep(HOUSE_NAME_STEPS, () => false)).toEqual({ size: 22, lines: 2, cut: true });
  });

  test('two lines and the lost-the-house line under them fit the header', () => {
    const tallest = Math.max(...HOUSE_NAME_STEPS.filter((step) => step.lines === 2).map((step) => step.size));
    // wall.css: the name's line height 1.1, the small line's 6 px margin, the lost mark's 30 px.
    expect(tallest * 1.1 * 2 + 6 + 30).toBeLessThanOrEqual(wallBlockBox('header').height);
  });

  test('the name gives way and nothing else in the row does; beside the timers it is capped', () => {
    const css = ['wall.css', 'wall-timers.css'].map((file) => readFileSync(new URL(`../client/src/wall/${file}`, import.meta.url), 'utf8')).join('\n');
    expect(css).toContain('.wall-header > .wall-word { flex: 0 1 auto; min-width: 0; }');
    expect(css).toContain('.wall-header > .wall-when { flex: none; }');
    expect(css).toMatch(/\.wall-header:has\(> \.wall-timer-pills\) > \.wall-word \{ max-width: \d+px; \}/);
    // The two-line step's box is two lines of the name's 1.1 line height, so a third line shows in the height.
    expect(css).toMatch(/\.wall-word-name\[data-lines="2"\] \{ max-height: 2\.2em; overflow: hidden; white-space: normal;/);
    expect(css).toMatch(/\.wall-word-name\[data-cut="true"\] \{[^}]*-webkit-line-clamp: 2;/);
  });

  test('mounted: the stress name steps down to two lines, and goes back to the everyday type when it is short again', async () => {
    const dom = installTinyDom();
    // A stand-in for layout: 518 px of room, a letter .72 em wide with its line's tracking.
    const room = 518;
    const wide = (el: TinyElement) => String(el.textContent).length * parseFloat(String(el.style.fontSize)) * (el.getAttribute('data-lines') === '2' ? .82 : 1.06);
    const sizes: PropertyDescriptorMap = {
      clientWidth: { configurable: true, get: () => room },
      scrollWidth: { configurable: true, get(this: TinyElement) { return this.getAttribute('data-lines') === '2' ? room : Math.max(room, wide(this)); } },
      clientHeight: { configurable: true, get: () => 100 },
      scrollHeight: { configurable: true, get(this: TinyElement) { return Math.ceil(wide(this) / room) * 50; } },
    };
    const before = Object.fromEntries(Object.keys(sizes).map((key) => [key, Object.getOwnPropertyDescriptor(TinyElement.prototype, key)]));
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');
    const root = createRoot(dom.container as unknown as HTMLElement);
    const draw = async (houseName: string) => {
      setSkin({ houseName });
      await act(async () => { root.render(createElement(WallHeader, { now: new Date('2026-11-21T20:34:10Z'), lost: null })); });
      const name = dom.container.querySelectorAll('.wall-word-name')[0]!;
      return { size: name.style.fontSize, lines: name.getAttribute('data-lines'), cut: name.hasAttribute('data-cut') };
    };
    try {
      Object.defineProperties(TinyElement.prototype, sizes);
      expect(await draw(STRESS.houseName)).toEqual({ size: '30px', lines: '2', cut: false });
      expect(await draw(`${STRESS.houseName} ${STRESS.houseName}`)).toEqual({ size: '22px', lines: '2', cut: true });
      expect(await draw('The Burrow')).toEqual({ size: '46px', lines: '1', cut: false });
    } finally {
      await act(async () => { root.unmount(); });
      for (const [key, was] of Object.entries(before)) {
        if (was) Object.defineProperty(TinyElement.prototype, key, was);
        else delete (TinyElement.prototype as unknown as Record<string, unknown>)[key];
      }
      setSkin(null);
      dom.restore();
    }
  });
});
