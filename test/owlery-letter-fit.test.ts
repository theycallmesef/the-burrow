// Reading a letter (#170): every text box is whole and clear of the others, on a page as tall as the words need.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Letter } from '../client/src/api.ts';
import { layOutLetter } from '../client/src/screens/owlery-letter-fit.ts';
import { LayeredLetter } from '../client/src/screens/Owlery.tsx';
import { STRESS } from './fixtures/stress-family.ts';
import { patchElements, installTinyDom, type TinyElement } from './fixtures/tiny-dom.ts';

const box = (top: number, height: number, left = 0, right = 500) => ({ top, height, left, right });

describe('laying out a letter being read', () => {
  test('a letter whose boxes fit keeps the places and the page its writer gave it', () => {
    expect(layOutLetter([box(5, 28), box(60, 56), box(120, 28)], 154, 15)).toEqual({ shifts: [0, 0, 0], pageHeight: null });
  });

  test('a box under a longer one moves down to clear it, and pushes the next', () => {
    expect(layOutLetter([box(10, 100), box(40, 100), box(70, 28)], 400, 15)).toEqual({ shifts: [0, 70, 140], pageHeight: null });
  });

  test('boxes side by side stay side by side', () => {
    expect(layOutLetter([box(10, 28, 0, 90), box(12, 28, 300, 390)], 154, 15)).toEqual({ shifts: [0, 0], pageHeight: null });
  });

  test('the page grows to hold the last words, with its margin under them', () => {
    expect(layOutLetter([box(10, 300), box(30, 300)], 154, 15)).toEqual({ shifts: [0, 280], pageHeight: 625 });
  });

  test('a long box beside a short last one still sets the page', () => {
    expect(layOutLetter([box(10, 300, 0, 90), box(100, 28, 300, 390)], 154, 15)).toEqual({ shifts: [0, 0], pageHeight: 325 });
  });

  test('a page rounding of a pixel is not an overlap', () => {
    expect(layOutLetter([box(10, 28), box(37.4, 28)], 154, 15)).toEqual({ shifts: [0, 0], pageHeight: null });
  });
});

describe('the letter page', () => {
  /** Eight text boxes down the page, each of `words`. */
  const letterOf = (words: string): Letter => ({
    id: 'ow-full', sender: 'someone', audience: 'reader', body_text: 'compat', ink: null, stamps: null,
    objects: { objects: Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, type: 'text' as const, x: 500, y: 30 + i * 90, text: `${i + 1} ${words}` })) },
    voice: null, carried_by: 'owl', sent_at: '2026-08-03T10:00:00.000Z', deliver_at: '2026-08-03T10:02:00.000Z',
  });

  test('the boxes sit on a sheet of their own, so a taller page moves no stamp or drawing', () => {
    const html = renderToStaticMarkup(createElement(LayeredLetter, { letter: letterOf('page'), from: STRESS.longestName }));
    expect(html).toMatch(/ow-positioned-reader"><div class="ow-letter-sheet">.*1 page.*8 page.*<\/div><\/div>$/);
  });

  test('mounted: a full letter moves its boxes and grows, a narrower page lays it out again, and only the reading screen does it', async () => {
    const dom = installTinyDom();
    // A stand-in for layout: a page 154 px tall inside a 1 px border, 28 px lines of 10 px letters in boxes 70% across.
    let room = 700;
    const height = (el: TinyElement) => (el.className === 'ow-positioned-reader-text'
      ? Math.ceil((String(el.textContent).length * 10) / (room * .7)) * 28 : 156);
    const restoreLayout = patchElements({
      clientWidth: { configurable: true, get: () => room },
      clientHeight: { configurable: true, get: () => 154 },
      offsetHeight: { configurable: true, get(this: TinyElement) { return height(this); } },
      offsetTop: { configurable: true, get(this: TinyElement) { return (parseFloat(String(this.style.top)) / 100) * 154; } },
    });
    Object.assign(dom.document, {
      createRange: () => ({ selectNodeContents() {}, getBoundingClientRect: () => ({ left: 0, right: room * .7 }) }),
    });
    const observerBefore = globalThis.ResizeObserver;
    let resize = () => {};
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');
    const root = createRoot(dom.container as unknown as HTMLElement);
    const read = () => {
      const page = dom.container.querySelector('.ow-positioned-reader')!;
      const boxes = dom.container.querySelectorAll('.ow-positioned-reader-text').map((el) => {
        const top = (parseFloat(String(el.style.top)) / 100) * 154 + (parseFloat(String(el.style.marginTop)) || 0);
        return { top, bottom: top + height(el) };
      });
      return {
        overlaps: boxes.filter(({ top }, i) => i > 0 && top < boxes[i - 1]!.bottom - 1).length,
        foot: boxes.at(-1)!.bottom,
        grown: parseFloat(String(page.style.minHeight)) || null,
      };
    };
    const draw = async (words: string, grows: boolean) => {
      await act(async () => {
        root.render(createElement(LayeredLetter, { letter: letterOf(words), from: STRESS.longestName, grows }));
      });
      return read();
    };
    try {
      globalThis.ResizeObserver = class {
        constructor(told: () => void) { resize = told; }
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
      const wide = await draw('W'.repeat(1998), true);
      expect(wide.overlaps).toBe(0);
      expect(wide.grown!).toBeGreaterThanOrEqual(wide.foot);
      room = 350;
      resize();
      const narrow = read();
      expect(narrow.overlaps).toBe(0);
      expect(narrow.foot).toBeGreaterThan(wide.foot);
      expect(narrow.grown!).toBeGreaterThanOrEqual(narrow.foot);
      const kept = await draw('W'.repeat(1998), false);
      expect(kept.grown).toBeNull();
      expect(kept.overlaps).toBe(7);
    } finally {
      await act(async () => { root.unmount(); });
      restoreLayout();
      globalThis.ResizeObserver = observerBefore;
      dom.restore();
    }
  });

  test('the opened letter is the one that grows', () => {
    const owlery = readFileSync(new URL('../client/src/screens/Owlery.tsx', import.meta.url), 'utf8');
    expect(owlery).toMatch(/<LayeredLetter letter=\{opened\}[^>]* grows \/>/);
  });
});

describe('the postmark under an opened letter', () => {
  const css = readFileSync(new URL('../client/src/app.css', import.meta.url), 'utf8');
  const number = (rule: RegExp) => Number(rule.exec(css)![1]);

  test('its tilt stays inside the space around it, however wide the letter', () => {
    const tilt = number(/\n\.ow-postmark \{[^}]*rotate\(-([\d.]+)deg\)/);
    const gap = number(/\n\.ow-open-letter \{[^}]*\n  gap: ([\d.]+)px/);
    const share = number(/\.ow-open-letter \.ow-postmark \{ margin-block: max\(0px, ([\d.]+)% - [\d.]+px\)/);
    const less = number(/\.ow-open-letter \.ow-postmark \{ margin-block: max\(0px, [\d.]+% - ([\d.]+)px\)/);
    for (let width = 240; width <= 1600; width += 10) {
      const lift = (width / 2) * Math.sin((tilt * Math.PI) / 180);
      expect(gap + Math.max(0, (width * share) / 100 - less)).toBeGreaterThan(lift);
    }
  });
});
