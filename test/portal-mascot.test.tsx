/**
 * The look's mascot on the portal (#227): beside the finished day on Home and the task list, the empty perch and an
 * empty task list, and nowhere else. The slot is in every look; a look's tokens.css decides whether it shows.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PerchBell } from '../client/src/App.tsx';
import type { TaskItem, TasksToday } from '../client/src/api.ts';
import { planDay } from '../client/src/home-plan.ts';
import { HomeUpNext } from '../client/src/screens/Home.tsx';
import { TasksListView } from '../client/src/screens/TaskList.tsx';

const NOOP = () => {};
const MASCOT = '<span class="look-mascot" aria-hidden="true"></span>';
const mascots = (html: string) => html.split(MASCOT).length - 1;

const item = (id: string, done: boolean): TaskItem => ({
  id, name: `Task ${id}`, picture: '', part: 'morning', day: '2026-11-21', done, state: done ? 'done' : 'to_do',
  steps: [], note: null, habit: false, your_turn: false, repeat: 'daily', streak: null,
} as unknown as TaskItem);
const today = (...done: boolean[]): TasksToday => ({
  day: '2026-11-21', current_part: 'morning', read_aloud: false, items: done.map((d, i) => item(String(i), d)),
} as unknown as TasksToday);

const list = (...done: boolean[]) => renderToStaticMarkup(createElement(TasksListView, { today: today(...done), actions: { onMark: NOOP, onHear: NOOP } }));
/** Home's day is made of the other modules' lines, not her tasks: here, her verses. */
const upNext = (waiting: number) => {
  const plan = planDay({ role: 'member', userId: 'kid', widgets: { scriptorium: { mode: 'study', decks: 1, waiting, href: '/remembrall' } }, now: new Date('2026-11-21T10:00:00') });
  return { plan, html: renderToStaticMarkup(createElement(HomeUpNext, { plan, go: NOOP })) };
};
const perch = (letters: number) => renderToStaticMarkup(createElement(PerchBell, {
  data: { letters } as never, path: '/', onLetters: NOOP, className: 'perch-desk',
}));

describe('the mascot on the task list', () => {
  test('a finished day has one beside its words', () => {
    expect(list(true, true)).toContain('All done for today.');
    expect(mascots(list(true, true))).toBe(1);
  });
  test('an empty list has one', () => expect(mascots(list())).toBe(1));
  test('a day in progress has none', () => expect(mascots(list(true, false))).toBe(0));
});

describe('the mascot on Home', () => {
  test('a finished day has one beside its words', () => {
    const { plan, html } = upNext(0);
    expect(plan.done.length).toBeGreaterThan(0);
    expect(html).toContain('All done for today.');
    expect(mascots(html)).toBe(1);
  });
  test('a day in progress has none', () => {
    const { plan, html } = upNext(3);
    expect(plan.next).toBeTruthy();
    expect(mascots(html)).toBe(0);
  });
});

describe('the mascot on the perch', () => {
  test('an empty perch has one, in its popover, beside "Nothing waits"', () => {
    expect(perch(0)).toContain('Nothing waits. All is well.');
    expect(mascots(perch(0))).toBe(1);
  });
  test('a waiting letter has none', () => expect(mascots(perch(2))).toBe(0));
  test('a closed perch shows none: the browser hides a popover until it opens', () => {
    const [closed, popover] = perch(0).split('popover="auto"') as [string, string];
    expect(mascots(closed)).toBe(0);
    expect(mascots(popover)).toBe(1);
  });
});

test('no portal stylesheet turns the mascot on: only a look does', () => {
  for (const file of ['app.css', 'home.css', 'tasks.css']) {
    const css = readFileSync(join(import.meta.dir, '..', 'client/src', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = css.match(/[^{}]*\.look-mascot[^{}]*\{[^}]*\}/g) ?? [];
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) expect(rule).not.toContain('display');
  }
});
