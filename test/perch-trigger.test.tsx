/**
 * The perch's trigger and popover (#252, design/mockups/perch.html): the look's perch icon with a count while letters
 * wait, the icon alone when none do, and a popover that is a list of lines. The words themselves are perch-words.test.ts's.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PerchBell } from '../client/src/App.tsx';
import { setLookIcons } from '../client/src/look-icons.ts';
import { setSkin } from '../client/src/skin.ts';
import { LOOKS_DIR, loadLooks } from '../server/looks.ts';
import { resolveSkin } from '../shared/skin.ts';
import { STRESS } from './fixtures/stress-family.ts';

function perch(letters: number) {
  const html = renderToStaticMarkup(createElement(PerchBell, {
    data: { letters } as never, path: '/', onLetters: () => {}, className: 'perch-touch',
  }));
  const [trigger, popover] = html.split('</button><div') as [string, string];
  return { html, trigger, popover, count: trigger.match(/class="perch-count" aria-hidden="true">([^<]*)</)?.[1] ?? null };
}
const LOOKS = {
  base: () => {},
  starwars: () => {
    setSkin(resolveSkin(loadLooks(LOOKS_DIR).get('starwars')!.skin));
    setLookIcons(['perch', 'letters', 'go']);
  },
};

afterEach(() => { setSkin(null); setLookIcons(undefined); });

for (const [look, wear] of Object.entries(LOOKS)) {
  describe(`the perch under ${look}`, () => {
    test('quiet: the icon shows, muted, with no badge', () => {
      wear();
      const { html, trigger, count } = perch(0);
      expect(trigger).toContain('perch-icon');
      expect(html).toContain('perch-quiet');
      expect(count).toBeNull();
    });

    test('one and 99 show their number; past 99 the badge says 99+', () => {
      wear();
      expect([1, 99, 100, STRESS.letters].map((n) => perch(n).count)).toEqual(['1', '99', '99+', '99+']);
      expect(perch(1).trigger).toContain('perch-icon');
      expect(perch(1).html).toContain('perch-waiting');
    });

    test('the trigger wears the look\'s own perch icon', () => {
      wear();
      expect(perch(1).trigger.includes('look-icon')).toBe(look === 'starwars');
    });

    test('with letters, the popover is a list of one line: a button with the exact count, and no mascot', () => {
      wear();
      const { popover } = perch(STRESS.letters);
      expect(popover.match(/<li>/g)).toHaveLength(1);
      expect(popover).toMatch(/<li><button class="perch-line"/);
      expect(popover).toContain(`>${STRESS.letters} `);
      expect(popover).not.toContain('look-mascot');
    });

    test('with nothing waiting, it is the empty line beside the mascot, with nothing to press', () => {
      wear();
      const { popover } = perch(0);
      expect(popover).toMatch(/class="perch-empty"><span class="look-mascot" aria-hidden="true"><\/span><p/);
      expect(popover).not.toContain('<button');
    });
  });
}

test('the trigger opens its own popover, and is described by the exact count while letters wait', () => {
  const { trigger, popover } = perch(STRESS.letters);
  const id = trigger.match(/popoverTarget="([^"]+)"/i)![1]!;
  expect(popover).toContain(`id="${id}"`);
  expect(popover).toContain('popover="auto"');
  expect(trigger).toContain('aria-expanded="false"');
  expect(popover).toContain(`id="${trigger.match(/aria-describedby="([^"]+)"/)![1]}"`);
  expect(perch(0).trigger).not.toContain('aria-describedby');
  // Star Wars' label says the count itself, so it is not read twice.
  LOOKS.starwars();
  expect(perch(STRESS.letters).trigger).toContain(`${STRESS.letters} holo-messages`);
  expect(perch(STRESS.letters).trigger).not.toContain('aria-describedby');
});

test("the branch is the default look's own: its styles carry it, the client's and the other looks' do not", () => {
  const css = (path: string) => readFileSync(join(import.meta.dir, '..', path), 'utf8');
  const branch = /\.perch-trigger[^{}]*::(?:before|after)/;
  expect(branch.test(css('design/tokens.css'))).toBe(true);
  expect(branch.test(css('client/src/app.css'))).toBe(false);
  expect(branch.test(css('design/looks/starwars/tokens.css'))).toBe(false);
  // A season paints its own theme over any look, so a look that draws its own perch icon is left out there too.
  const tokens = css('design/tokens.css');
  const themes = [...tokens.matchAll(/^:root\[data-theme="([^"]+)"\]/gm)].map((m) => m[1]!);
  expect(themes.length).toBeGreaterThan(3);
  for (const rule of tokens.match(/[^{}]*\.perch-trigger[^{}]*\{/g)!) {
    expect(rule).toContain(':not(:has(.look-icon))');
    for (const theme of themes) expect(rule, theme).toContain(`[data-theme="${theme}"]`);
  }
});
