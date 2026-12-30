/**
 * Two lines on the kitchen wall speak the look's words (#259): the one under the house name in the header, and the
 * one before what a child earned today on her list. Under the default skin each reads as it always has, byte for byte.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TaskItem, TasksToday } from '../client/src/api.ts';
import { TasksWallList } from '../client/src/screens/TasksWallList.tsx';
import { setSkin } from '../client/src/skin.ts';
import { WallHeader } from '../client/src/wall/home/WallHeader.tsx';
import { initialTimersState } from '../client/src/wall/timers/model.ts';
import { TimersShow } from '../client/src/wall/timers/Timers.tsx';
import { LOOKS_DIR, loadLooks } from '../server/looks.ts';
import { resolveSkin } from '../shared/skin.ts';
import { countLookPhrases } from '../tools/census.ts';

const NOW = new Date('2026-11-22T20:34:10Z');
const LOST = 'Lost the house · last heard 3:12 PM';
const NOOP = () => {};

/** The line under the house name: with `timer`, one runs beside the weather, so the date moves there. */
function headerLine({ lost = null, timer = false }: { lost?: string | null; timer?: boolean } = {}) {
  const at = NOW.getTime();
  const state = { ...initialTimersState(at), timers: timer ? [{ id: 't1', name: 'pasta', totalSeconds: 600, endsAt: at + 300_000 }] : [] };
  const html = renderToStaticMarkup(createElement(TimersShow, { state }, createElement(WallHeader, { now: NOW, lost, places: ['weather'] })));
  return html.match(/<small.*?<\/small>/)![0];
}

/** The earned line on the list of a child with one done task that pays 2. */
function earnedLine() {
  const item: TaskItem = { id: 'a1', name: 'Feed the dogs', picture: 'dogs', part: 'afternoon', day: '2026-11-22', done: true, state: 'done', steps: [], note: null, habit: false, streak: null, your_turn: false, repeat: 'every day', pays: 2 };
  const today: TasksToday = { day: '2026-11-22', current_part: 'afternoon', user_id: 'p-cora', read_aloud: false, items: [item] };
  const html = renderToStaticMarkup(createElement(TasksWallList, {
    person: { id: 'p-cora', name: 'Cora', glyph: 'C' }, today, koin: { balance: 43, waiting: 0, newest: null }, saving: () => false, onMark: NOOP, onHear: NOOP, onShop: NOOP,
  }));
  return html.match(/<p class="twl-earned">.*?<\/p>/)![0];
}

const wearStarwars = () => setSkin(resolveSkin(loadLooks(LOOKS_DIR).get('starwars')!.skin));

afterEach(() => setSkin(null));

describe("the wall's header line and earned line speak the look's words (#259)", () => {
  test("under the default skin both show today's words byte for byte", () => {
    expect(headerLine()).toBe('<small>FAMILY PORTAL</small>');
    expect(earnedLine()).toBe('<p class="twl-earned">earned today <b>2</b></p>');
  });

  test('under the starwars skin each shows its own words', () => {
    wearStarwars();
    expect(headerLine()).toBe('<small>COVERT COMMAND</small>');
    expect(earnedLine()).toBe('<p class="twl-earned">bounty today <b>2</b></p>');
  });

  test('in either look the header line still yields to the date and to the lost-connection notice', () => {
    for (const wear of [() => setSkin(null), wearStarwars]) {
      wear();
      expect(headerLine({ timer: true })).toBe('<small>Sunday 22 November</small>');
      for (const timer of [false, true]) {
        const lost = headerLine({ lost: LOST, timer });
        expect(lost).toContain('role="alert"');
        expect(lost).toContain(LOST);
        expect(lost).not.toMatch(/FAMILY PORTAL|COVERT COMMAND/);
      }
    }
  });

  test('either line written back as a literal counts in the look-phrases census', () => {
    expect(countLookPhrases("const a = <small>{under ? date : 'FAMILY PORTAL'}</small>;")).toBe(1);
    expect(countLookPhrases('const a = <p>earned today <b>{earned}</b></p>;')).toBe(1);
  });
});
