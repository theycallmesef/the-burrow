/**
 * A family card's name (#172): however long its longest word, it stays inside the card.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { FAMILY_NAME_STEPS, FamilyCardName } from '../client/src/screens/Family.tsx';
import { STRESS } from './fixtures/stress-family.ts';
import { fakeWordLayout, installTinyDom } from './fixtures/tiny-dom.ts';

const css = readFileSync(new URL('../client/src/app.css', import.meta.url), 'utf8');

describe('a family card’s name (#172)', () => {
  test('starts at the stylesheet’s everyday type, and a cut name ends in an ellipsis', () => {
    const rule = /\.fcard h3 \{([^}]*)\}/.exec(css)![1]!;
    expect(FAMILY_NAME_STEPS[0]).toEqual({
      size: Number(/font-size: (\d+)px/.exec(rule)![1]),
      tracking: Number(/letter-spacing: ([\d.]+)em/.exec(rule)![1]),
    });
    expect(css).toMatch(/\.fcard h3\[data-cut="true"\] \{ overflow: hidden; text-overflow: ellipsis; \}/);
  });

  test('mounted: an everyday name keeps its type, the stress name steps down uncut, a wider word is cut, and a new width fits again', async () => {
    const dom = installTinyDom();
    // Capitals .81 em wide (Mandalorian Covert's face) in a phone card's 316 px.
    const layout = fakeWordLayout({ room: 316, letterEm: .81 });
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');
    const root = createRoot(dom.container as unknown as HTMLElement);
    const read = () => {
      const name = dom.container.querySelectorAll('h3')[0]!;
      return { size: name.style.fontSize, tracking: name.style.letterSpacing, cut: name.hasAttribute('data-cut') };
    };
    const draw = async (name: string) => {
      await act(async () => { root.render(<FamilyCardName name={name} />); });
      return read();
    };
    const everyday = { size: '23px', tracking: '0.16em', cut: false };
    try {
      expect(await draw('Alex')).toEqual(everyday);
      expect(await draw(STRESS.parents[0]!.name)).toEqual({ size: '21px', tracking: '0.06em', cut: false });
      // The narrowest phone.
      layout.resize(246);
      expect(read().cut).toBe(false);
      expect(await draw('W'.repeat(40))).toEqual({ size: '16px', tracking: '0em', cut: true });
      // A phone turned on its side.
      layout.resize(1000);
      expect(read()).toEqual(everyday);
    } finally {
      await act(async () => { root.unmount(); });
      layout.restore();
      dom.restore();
    }
  });
});
