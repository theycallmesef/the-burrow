/**
 * The perch speaks the look's words (#249): under the default skin each line reads as it always has, byte for
 * byte; under starwars, in that look's voice, with the count on the trigger's label.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PerchBell } from '../client/src/App.tsx';
import { mapDrawerNotice } from '../client/src/screens/KeeperMap.tsx';
import { setSkin } from '../client/src/skin.ts';
import { LOOKS_DIR, loadLooks } from '../server/looks.ts';
import { LOOK_PHRASES, resolveSkin } from '../shared/skin.ts';

/** The open perch with this many letters: the trigger's label and the one line in the popover. */
function perch(letters: number) {
  const html = renderToStaticMarkup(createElement(PerchBell, {
    data: { letters } as never, open: true, onToggle: () => {}, onLetters: () => {}, className: 'perch-desk',
  }));
  return { label: html.match(/aria-label="([^"]*)"/)![1]!, line: html.match(/class="perch-line[^>]*>([^<]*)</)![1]! };
}

afterEach(() => setSkin(null));

describe("the perch speaks the look's words (#249)", () => {
  test("under the default skin it shows today's lines byte for byte", () => {
    expect(perch(0)).toEqual({ label: 'Open The Perch; all is well', line: 'Nothing waits. All is well.' });
    expect(perch(1)).toEqual({ label: 'Open The Perch; something waits', line: '1 letter waits in the Owlery' });
    expect(perch(120)).toEqual({ label: 'Open The Perch; something waits', line: '120 letters wait in the Owlery' });
  });

  test('under the starwars skin it shows its own lines and no look phrase', () => {
    setSkin(resolveSkin(loadLooks(LOOKS_DIR).get('starwars')!.skin));
    expect(perch(0)).toEqual({ label: 'Open the Comm Deck; all channels clear', line: 'No signals. All channels clear.' });
    expect(perch(1)).toEqual({ label: 'Open the Comm Deck; 1 holo-message incoming', line: '1 holo-message incoming on Comms' });
    expect(perch(120)).toEqual({ label: 'Open the Comm Deck; 120 holo-messages incoming', line: '120 holo-messages incoming on Comms' });
    const text = [0, 1, 120].flatMap((n) => Object.values(perch(n))).join('\n').toLowerCase();
    for (const phrase of LOOK_PHRASES) expect(text).not.toContain(phrase);
  });

  test('a look that renames only the nouns keeps the default lines around its words', () => {
    setSkin({ letter: 'scroll', letters: 'scrolls', theOwlery: 'the Post Box', thePerch: 'the Nook' });
    expect(perch(1)).toEqual({ label: 'Open The Nook; something waits', line: '1 scroll waits in the Post Box' });
    expect(perch(2).line).toBe('2 scrolls wait in the Post Box');
  });
});

describe("the map drawer's notice, a skin key because it says \"waits in\" (#249)", () => {
  test('the default reads as it always has; starwars says it its own way', () => {
    expect(mapDrawerNotice({ display_name: 'Hall lamp' })).toBe('Hall lamp waits in the drawer.');
    setSkin(resolveSkin(loadLooks(LOOKS_DIR).get('starwars')!.skin));
    expect(mapDrawerNotice({ display_name: 'Hall lamp' })).toBe('Hall lamp is stowed in the drawer.');
  });
});
