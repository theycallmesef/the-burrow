/**
 * The head of each person's panel on Family lists (#167): a long name and title take a line each,
 * and the done count is never broken. What a browser lays out was measured by hand
 * with the stress and demo families, in every look, at 320, 390 and 1280 px.
 */
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TasksFamilyView } from '../client/src/screens/TasksFamily.tsx';
import type { TasksFamilyPayload } from '../client/src/api.ts';
import { STRESS } from './fixtures/stress-family.ts';

const css = readFileSync(new URL('../client/src/tasks.css', import.meta.url), 'utf8');
const rule = (selector: string) => css.split('\n').find((line) => line.startsWith(`${selector} {`)) ?? '';

function head(name: string, title: string | null): string {
  const family = {
    day: '2026-10-24', current_part: 'morning',
    lists: [{ id: 'one', name, glyph: '🦊', title, total: 9, done: 0, habits: [], zones: [], open: [] }],
  } as unknown as TasksFamilyPayload;
  const html = renderToStaticMarkup(createElement(TasksFamilyView, { family, go: () => {} }));
  return /<a class="tasks-family-person".*?<\/a>/s.exec(html)![0];
}

test('the name, title and count share one box beside the glyph, whole', () => {
  const words = /<div class="tasks-family-who">(.*)<\/div><\/a>$/s.exec(head(STRESS.longestName, STRESS.longestTitle))![1]!;
  expect(words).toContain(`<h2>${STRESS.longestName}</h2>`);
  expect(words).toContain(STRESS.longestTitle);
  expect(words).toContain('0 of 9 done');
});

test('a person with no title keeps just the name and the count', () => {
  const words = head('Maya', null);
  expect(words).toContain('<h2>Maya</h2>');
  expect(words).toContain('0 of 9 done');
  expect(words).not.toContain('person-title');
});

test('what does not fit beside the name moves to its own line, and the count stays in one piece', () => {
  for (const part of ['display: flex;', 'flex-wrap: wrap;', 'flex: 1;', 'min-width: 0;']) expect(rule('.tasks-family-who')).toContain(part);
  expect(rule('.tasks-family-count')).toContain('white-space: nowrap;');
  expect(rule('.tasks-family-count')).toContain('margin-left: auto;');
});
