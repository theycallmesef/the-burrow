import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  FlyingMessenger,
  MESSENGER_FILES,
  MESSENGER_ROOT,
  MessengerPicker,
  MessengerPortrait,
  messengerArt,
} from '../client/src/screens/OwleryMessenger.tsx';

const PUBLIC = join(import.meta.dir, '..', 'client', 'public');

/** Each `<button …>…</button>` of the picker, in order. */
function buttons(html: string): string[] {
  return html.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
}

describe('the messenger picker', () => {
  test('the selected portrait carries the tick and aria-pressed="true"; the others carry neither', () => {
    const html = renderToStaticMarkup(<MessengerPicker selected={3} onChoose={() => {}} />);
    const picks = buttons(html);
    expect(picks).toHaveLength(4);
    picks.forEach((pick, index) => {
      const chosen = index + 1 === 3;
      expect(pick).toContain(`aria-pressed="${chosen}"`);
      expect(pick.includes('class="ow-tick"')).toBe(chosen);
    });
    expect(html.match(/class="ow-tick"/g)).toHaveLength(1);
  });

  test('with nothing chosen there is no tick and nothing pressed', () => {
    const html = renderToStaticMarkup(<MessengerPicker selected={null} onChoose={() => {}} />);
    expect(html).not.toContain('ow-tick');
    expect(html).not.toContain('aria-pressed="true"');
  });

  test('each portrait draws its own file from the messenger art', () => {
    const html = renderToStaticMarkup(<MessengerPicker selected={1} onChoose={() => {}} />);
    buttons(html).forEach((pick, index) => {
      expect(pick).toContain(`${MESSENGER_ROOT}/portrait-${index + 1}.svg`);
    });
  });
});

describe('the messenger art', () => {
  test('the default look ships all five files in client/public, as one-colour line art', () => {
    for (const file of MESSENGER_FILES) {
      const path = join(PUBLIC, `${MESSENGER_ROOT}/${file}.svg`);
      expect(existsSync(path), path).toBe(true);
      const svg = readFileSync(path, 'utf8');
      expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 (64 64|88 44)"/);
      expect(svg).toContain('stroke="currentColor"');
      expect(svg).not.toMatch(/<script|on\w+=|href=/i);
    }
  });

  test('the portrait and the flying messenger are masks over currentColor, hidden from assistive tech', () => {
    expect(messengerArt(2)).toBe('/owlery/messenger/portrait-2.svg');
    expect(messengerArt('flying')).toBe('/owlery/messenger/flying.svg');
    const portrait = renderToStaticMarkup(<MessengerPortrait portrait={2} />);
    expect(portrait).toContain('class="ow-art ow-portrait"');
    expect(portrait).toContain('mask-image:url(&quot;/owlery/messenger/portrait-2.svg&quot;)');
    expect(portrait).toContain('aria-hidden="true"');
    const flying = renderToStaticMarkup(<FlyingMessenger />);
    expect(flying).toContain('class="ow-art ow-fly"');
    expect(flying).toContain('/owlery/messenger/flying.svg');
  });
});
