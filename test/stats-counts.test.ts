/**
 * How it is going's three counts (#173): a face too wide for one row wraps them, never runs them out of the panel.
 */
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const source = (path: string) => readFileSync(new URL(`../client/src/${path}`, import.meta.url), 'utf8');

test('the last four weeks’ counts wrap to a second line, each label whole', () => {
  const css = source('app.css');
  expect(css).toMatch(/\n\.stats-counts \{[^}]*flex-wrap: wrap;/);
  expect(css).toMatch(/\n\.stats-page \.num small \{ white-space: nowrap; \}/);

  const row = source('screens/Stats.tsx').split('<div className="row stats-counts">')[1]?.split('className="divider"')[0] ?? '';
  expect(row.match(/className="num"/g)).toHaveLength(3);
  // An empty spacer would wrap to a line of its own and leave a gap under the counts.
  expect(row).not.toContain('grow');
});
