/**
 * The starwars pack's helper droid and the day-complete cheer (issue #6). The wall already had a finished-day moment
 * (the gold ring); this holds that the words come from the skin, the mascot is drawn in every pack but shown by one,
 * and the default look keeps its words.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TasksBoard } from '../client/src/api.ts';
import { setSkin } from '../client/src/skin.ts';
import { TasksBlock } from '../client/src/wall/home/TasksBlock.tsx';
import { taskRings } from '../client/src/wall/home/tasks.ts';
import { LOOKS_DIR, loadLooks } from '../server/looks.ts';
import { resolveSkin } from '../shared/skin.ts';

type Item = TasksBoard['lists'][number]['items'][number];
const item = (id: string, done: boolean): Item => ({
  id, name: `task ${id}`, picture: '', part: 'morning', day: '2026-11-21', done, state: done ? 'done' : 'to_do',
  steps: [], note: null, habit: false, your_turn: false, repeat: 'daily', flame: false,
});
const board = (marks: Record<string, boolean[]>): TasksBoard => ({
  day: '2026-11-21', current_part: 'afternoon',
  lists: Object.entries(marks).map(([id, m]) => ({ id, name: id, glyph: '', items: m.map((d, i) => item(`${id}${i}`, d)) })),
});
const BOARD = board({ done: [true, true], part: [true, false], none: [] });
const html = () => renderToStaticMarkup(createElement(TasksBlock, { board: BOARD, onRing: () => {} }));
const pack = join(LOOKS_DIR, 'starwars');

afterEach(() => setSkin(null));

describe('day-complete and empty words', () => {
  test('the default look keeps its words', () => {
    expect(taskRings(BOARD).map((r) => r.words)).toEqual(['All done!', '1 of 2', 'Nothing today']);
  });

  test('starwars says them in its own words', () => {
    setSkin(loadLooks(LOOKS_DIR).get('starwars')!.skin);
    const words = taskRings(BOARD).map((r) => r.words);
    expect(words[0]).toMatch(/mission/i);
    expect(words[2]).toMatch(/mission/i);
    const s = resolveSkin(loadLooks(LOOKS_DIR).get('starwars')!.skin);
    expect(s.tasksDoneCheer).toBe('All missions done, {name}. This is the way.');
    expect(s.tasksEmpty).toBe('No missions. Nap time.');
  });
});

describe('the mascot on the home board', () => {
  test('a finished day and an empty list each carry one; a day in progress does not', () => {
    const rings = html().split('data-wall-ring=').slice(1);
    expect(rings.map((r) => r.includes('look-mascot'))).toEqual([true, false, true]);
  });

  test('undoing the last mark takes the cheer and the droid away', () => {
    const one = (done: boolean) => renderToStaticMarkup(createElement(TasksBlock, { board: board({ kid: [true, done] }), onRing: () => {} }));
    expect(one(true)).toContain('look-mascot');
    expect(one(true)).toContain('data-done="true"');
    expect(one(false)).not.toContain('look-mascot');
    expect(one(false)).toContain('data-done="false"');
  });

  test('it is decoration: hidden from readers, and the ring is named in words', () => {
    expect(html()).toContain('class="look-mascot" aria-hidden="true"');
    expect(html()).toContain('aria-label="done: All done!. Open her list');
  });
});

describe('the droid art', () => {
  test('it lives in the starwars pack and is a plain SVG', () => {
    const file = join(pack, 'art', 'look', 'droid.svg');
    expect(existsSync(file)).toBe(true);
    const svg = readFileSync(file, 'utf8');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).not.toMatch(/<script|href=|https?:\/\/(?!www\.w3\.org)/);
  });

  test('only starwars turns the mascot on; every other pack hides it', () => {
    expect(readFileSync(join(pack, 'tokens.css'), 'utf8')).toMatch(/data-theme="starwars"\] \.look-mascot \{ display: block; background: url\('\/look\/droid\.svg'\)/);
    expect(readFileSync(join(import.meta.dir, '..', 'client/src/wall/mascot/mascot.css'), 'utf8')).toMatch(/\.look-mascot \{ display: none;/);
  });
});
