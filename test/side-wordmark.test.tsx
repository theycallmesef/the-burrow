/**
 * The side menu's house name (#163): however long its longest word, it stays inside the menu,
 * and doors scrolled up the list never touch it.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { SIDE_WORDMARK_TRACKING, SideWordmark } from '../client/src/ui.tsx';
import { STRESS } from './fixtures/stress-family.ts';
import { installTinyDom, TinyElement } from './fixtures/tiny-dom.ts';

const css = readFileSync(new URL('../client/src/app.css', import.meta.url), 'utf8');

describe('the side menu’s house name (#163)', () => {
  test('starts at the stylesheet’s everyday tracking, and a cut name ends in an ellipsis', () => {
    const rule = /\.side \.wordmark \{([^}]*)\}/.exec(css)![1]!;
    expect(Number(/letter-spacing: ([\d.]+)em/.exec(rule)![1])).toBe(SIDE_WORDMARK_TRACKING[0]);
    expect(css).toMatch(/\.side \.wordmark\[data-cut="true"\] \{ overflow: hidden; text-overflow: ellipsis; \}/);
  });

  test('the gap under the name is taken from the first group, so the doors stand where they did', () => {
    expect(css).toMatch(/\.side \.wordmark \{[^}]*margin: 0 var\(--side-inset\) var\(--sp-3\);/);
    expect(css).toContain('.side > nav > .navgroup:first-child { margin-top: calc(var(--sp-4) - var(--sp-3)); }');
  });

  test('mounted: the everyday name keeps its tracking, the stress name closes up uncut, a wider word is cut, and a new width fits again', async () => {
    const dom = installTinyDom();
    // A stand-in for layout: 12 px capitals .8 em wide, in the menu's 181 px. The browser breaks a line after a space or a hyphen.
    let room = 181;
    const sizes: PropertyDescriptorMap = {
      clientWidth: { configurable: true, get: () => room },
      scrollWidth: {
        configurable: true,
        get(this: TinyElement) {
          const longest = Math.max(...String(this.textContent).split(/ |(?<=-)/).map((word) => word.length));
          return Math.max(room, longest * 12 * (.8 + parseFloat(String(this.style.letterSpacing))));
        },
      },
    };
    const before = Object.fromEntries(Object.keys(sizes).map((key) => [key, Object.getOwnPropertyDescriptor(TinyElement.prototype, key)]));
    const observerBefore = globalThis.ResizeObserver;
    let resize = () => {};
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');
    const root = createRoot(dom.container as unknown as HTMLElement);
    const read = () => {
      const mark = dom.container.querySelectorAll('.wordmark')[0]!;
      return { tracking: mark.style.letterSpacing, cut: mark.hasAttribute('data-cut') };
    };
    const draw = async (name: string) => {
      await act(async () => { root.render(<SideWordmark name={name} />); });
      return read();
    };
    try {
      Object.defineProperties(TinyElement.prototype, sizes);
      globalThis.ResizeObserver = class {
        constructor(told: () => void) { resize = told; }
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
      expect(await draw('The Burrow')).toEqual({ tracking: '0.34em', cut: false });
      expect(await draw(STRESS.houseName)).toEqual({ tracking: '0.02em', cut: false });
      expect(await draw(`The ${'W'.repeat(40)} House`)).toEqual({ tracking: '0em', cut: true });
      // A tablet turned on its side: the hidden menu gets its width, and the name is fitted to it.
      room = 1000;
      resize();
      expect(read()).toEqual({ tracking: '0.34em', cut: false });
    } finally {
      await act(async () => { root.unmount(); });
      for (const [key, was] of Object.entries(before)) {
        if (was) Object.defineProperty(TinyElement.prototype, key, was);
        else delete (TinyElement.prototype as unknown as Record<string, unknown>)[key];
      }
      globalThis.ResizeObserver = observerBefore;
      dom.restore();
    }
  });
});
