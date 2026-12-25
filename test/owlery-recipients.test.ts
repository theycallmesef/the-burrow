/**
 * Send a letter's "To whom?" (#169): a long name widens its own button and wraps or ends
 * in an ellipsis, never over its neighbour; a short one keeps the everyday width.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../client/src/${path}`, import.meta.url), 'utf8');
const css = read('app.css');
const rule = (selector: string) => {
  const at = css.indexOf(`\n${selector} {`);
  expect(at, selector).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf('}', at));
};

describe('the letter’s recipients (#169)', () => {
  test('a button grows with its name from the everyday 54 px, and two fit side by side on a phone', () => {
    const button = rule('.ow-recipient');
    expect(button).toContain('min-width: 54px;');
    expect(button).not.toMatch(/[^-]width: \d/);
    const gap = Number(/gap: (\d+)px/.exec(rule('.ow-recipients'))![1]);
    expect(button).toContain(`max-width: min(156px, calc(50% - ${gap / 2}px));`);
  });

  test('a word wider than its button is cut with an ellipsis at its side, never at the tails of its letters', () => {
    expect(read('screens/Owlery.tsx')).toContain('<span className="ow-recipient-name">{person.name}</span>');
    const name = rule('.ow-recipient-name');
    for (const line of ['max-width: 100%;', 'overflow-x: clip;', 'text-overflow: ellipsis;']) expect(name).toContain(line);
    expect(name).not.toMatch(/[^-]overflow(-y)?: /);
  });
});
