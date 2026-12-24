/**
 * The Map's title frame (#161): "Map of <the house>" fits between the line over it and the
 * flourish under it, however long the house's name is, and "Draw it again" fits it anew.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { MapPanelBlock } from '../client/src/api.ts';
import { setSkin } from '../client/src/skin.ts';
import { WallMap } from '../client/src/wall/map/WallMap.tsx';
import { STRESS } from './fixtures/stress-family.ts';
import { installTinyDom, TinyElement } from './fixtures/tiny-dom.ts';

const css = readFileSync(new URL('../client/src/wall/map/wall-map.css', import.meta.url), 'utf8');
const rule = /\.wall-map-l2 \{([^}]*)\}/.exec(css)![1]!;
const px = (name: string) => Number(new RegExp(`(?:^|[ ;])${name}: (\\d+)px`).exec(rule)?.[1]);

/** An empty house: the title needs none of it. */
const EMPTY = { floors: [], devices: [], spells: [], dogs: null } as unknown as MapPanelBlock;

function sheet(round: number) {
  const nothing = () => {};
  return (
    <WallMap state={EMPTY} busy={new Set()} ink="rest" round={round} onReplay={nothing} spellBusy={null} onCast={nothing}
      onLamp={nothing} onSwitch={nothing} onCamera={nothing} onMedia={nothing} card={null} cardPlace={null} lostLine="" refusalLine="" />
  );
}

describe('the Map’s title frame · a long house name (#161)', () => {
  test('the box ends where the flourish starts and keeps the everyday 52 px on one line', () => {
    expect(px('font-size')).toBe(52);
    expect(px('height')).toBeGreaterThanOrEqual(52 * 1.05 + 3);
    // The letters drop 3 px as they are written in; the padding holds it, so it never reads as overflow.
    expect(px('padding-bottom')).toBe(3);
    expect(css).toContain('@keyframes wall-map-write { from { opacity: 0; transform: translateY(3px); }');
    // The flourish starts at y 116 of the frame (its crest is a little higher), the line under it at 124.
    expect(px('top') + px('height')).toBeLessThanOrEqual(116);
    // Inside the frame's inner line, which stands 26 px in.
    expect(px('left')).toBeGreaterThan(26);
    expect(px('right')).toBeGreaterThan(26);
    expect(css).toMatch(/\.wall-map-l2\[data-cut="true"\] \{ display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden;/);
  });

  test('mounted: the everyday name keeps its type, the stress name steps down uncut, a longer one is cut; a redraw fits again', async () => {
    const dom = installTinyDom();
    // A stand-in for layout: the title's own box, a letter .45 em wide, lines filled by the letter.
    const room = 424;
    const isTitle = (el: TinyElement) => el.className === 'wall-map-l2';
    const type = (el: TinyElement) => parseFloat(String(el.style.fontSize));
    const sizes: PropertyDescriptorMap = {
      clientWidth: { configurable: true, get: () => room },
      scrollWidth: { configurable: true, get: () => room },
      clientHeight: { configurable: true, get: () => 58 },
      scrollHeight: {
        configurable: true,
        get(this: TinyElement) {
          return isTitle(this) ? Math.ceil(String(this.textContent).length * type(this) * .45 / room) * type(this) * 1.05 + 3 : 0;
        },
      },
    };
    const before = Object.fromEntries(Object.keys(sizes).map((key) => [key, Object.getOwnPropertyDescriptor(TinyElement.prototype, key)]));
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');
    const root = createRoot(dom.container as unknown as HTMLElement);
    const draw = async (houseName: string, round: number) => {
      setSkin({ houseName });
      await act(async () => { root.render(sheet(round)); });
      const title = dom.container.querySelectorAll('.wall-map-l2')[0]!;
      const last = title.querySelectorAll('.wall-map-ch').at(-1)!;
      expect(parseFloat((last.style.getPropertyValue as (name: string) => string)('--d'))).toBeLessThanOrEqual(1.85);
      return { size: title.style.fontSize, cut: title.hasAttribute('data-cut') };
    };
    try {
      Object.defineProperties(TinyElement.prototype, sizes);
      expect(await draw('The Burrow', 0)).toEqual({ size: '52px', cut: false });
      expect(await draw(STRESS.houseName, 0)).toEqual({ size: '26px', cut: false });
      // "Draw it again" draws a new title element.
      expect(await draw(STRESS.houseName, 1)).toEqual({ size: '26px', cut: false });
      expect(await draw(`${STRESS.houseName} ${STRESS.houseName} ${STRESS.houseName}`, 1)).toEqual({ size: '20px', cut: true });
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
