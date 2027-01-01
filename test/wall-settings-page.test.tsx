import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { capAsks, fillWords, clock12, type WallSettingView } from '../shared/wall-settings.ts';
import { DEFAULT_SKIN } from '../shared/skin.ts';
import { setSkin } from '../client/src/skin.ts';
import { groupsOf, rowOf, WallSettingsHub } from '../client/src/screens/wall-settings/WallSettings.tsx';
import { drawingOf, jumpTo, lightOf, lightedBy } from '../client/src/screens/wall-settings/WallDrawing.tsx';
import { WALL_BLOCKS, WALL_PLACES } from '../client/src/wall/home/places.ts';
import { wallBlockBoxes } from '../client/src/wall/home/blocks.ts';
import { installTinyDom } from './fixtures/tiny-dom.ts';
import { WALL_SETTINGS_SECTIONS, wallSettingsPage } from '../client/src/screens/wall-settings/sections.ts';

// Seam 2 (#49): the hub as a viewer gets it: rows per viewer, grouping by block, the extended address rules.
const view = (id: string, over: Partial<WallSettingView> = {}): WallSettingView => ({
  id, label: 'wallLabelFaces', icon: 'faces', block: 'today', status: { key: 'wallStatusFacesNone', values: {}, tone: 'normal' }, ...over,
});
const COIN = view('coin', { label: 'coinName', icon: 'coin', block: 'tasks', place: 'koin', status: { key: 'wallStatusAsks', values: { n: 3 }, tone: 'normal' } });
const FACES = view('faces', { status: { key: 'wallStatusFaces', values: { n: 4, m: 5 }, tone: 'normal' } });
const COUNTDOWNS = view('countdowns', { label: 'wallLabelCountdowns', icon: 'countdown', block: 'tasks', place: 'countdown', status: { key: 'wallStatusCountdowns', values: { n: 2, name: 'Beach trip', days: 12 }, tone: 'normal' } });
const DINNER = view('dinner', { label: 'wallLabelDinner', icon: 'dinner', place: 'dinner', status: { key: 'wallStatusDinner', values: { dish: 'Shepherd’s pie' }, tone: 'normal' } });
const EVENTS = view('calendar', { label: 'wallLabelEvents', icon: 'add-event', status: { key: 'wallStatusEventsCheck', values: {}, tone: 'warning' } });
const NOTE = view('note', { label: 'wallLabelNote', icon: 'note', block: 'photo', place: 'note', status: { key: 'wallStatusNoteBlank', values: {}, tone: 'normal' } });
const NIGHT = view('night', { label: 'wallLabelNight', icon: 'night', block: 'wall', status: { key: 'wallStatusNight', values: { from: '9 PM', to: '6 AM' }, tone: 'normal' } });
const PARENT = [COIN, FACES, COUNTDOWNS, DINNER, EVENTS, NOTE, NIGHT];
// The house's own setting (Blocks on the wall, #116): a page of its own, parents only.
const BLOCKS = view('blocks', { label: 'wallLabelBlocks', icon: 'menu', block: 'wall', status: { key: 'wallStatusBlocksAll', values: {}, tone: 'normal' } });

const hub = (settings: WallSettingView[], keeper = false) => renderToStaticMarkup(createElement(WallSettingsHub, { settings, keeper, go: () => {} }));
const rowIds = (html: string) => [...html.matchAll(/data-item="([^"]+)"/g)].map((m) => m[1]);
const groupIds = (html: string) => [...html.matchAll(/data-wall-group="([^"]+)"/g)].map((m) => m[1]);

describe('the hub', () => {
  test('a parent sees every row, grouped by block in the hub\'s order', () => {
    const html = hub(PARENT);
    expect(rowIds(html).sort()).toEqual(['calendar', 'coin', 'countdowns', 'dinner', 'faces', 'night', 'note']);
    expect(groupIds(html)).toEqual(['today', 'tasks', 'photo', 'wall']);
    const group = (block: string) => html.split(`data-wall-group="${block}"`)[1]!.split('</section>')[0]!;
    expect(rowIds(group('today'))).toEqual(['faces', 'dinner', 'calendar']);
    expect(rowIds(group('tasks'))).toEqual(['coin', 'countdowns']);
    expect(rowIds(group('photo'))).toEqual(['note']);
    expect(rowIds(group('wall'))).toEqual(['night']);
  });

  test('a keeper of tasks sees one row and one group', () => {
    const html = hub([COIN], true);
    expect(rowIds(html)).toEqual(['coin']);
    expect(groupIds(html)).toEqual(['tasks']);
    expect(html).toContain(DEFAULT_SKIN.wallSettingsKeeperSubline);
  });

  test('a row is label, live status and a link to its page', () => {
    const html = hub(PARENT);
    expect(html).toContain(DEFAULT_SKIN.coinName);
    expect(html).toContain('3 asks waiting');
    expect(html).toContain('4 of 5 faces set');
    expect(html).toContain('2 showing · next: Beach trip, 12 days');
    expect(html).toContain('Tonight: Shepherd’s pie');
    expect(html).toContain('Front page rests 9 PM – 6 AM');
    expect(html).toContain('data-href="/wall-settings/coin"');
  });

  test('the masthead is the skin\'s word for the kitchen wall, and the tasks group wears the tasks word', () => {
    expect(hub(PARENT)).toContain('The kitchen <span class="drop">wall</span>');
    setSkin({ navWall: 'The galley wall', tasks: 'Missions', coinName: 'Credits' });
    try {
      const html = hub(PARENT);
      expect(html).toContain('The galley <span class="drop">wall</span>');
      expect(html).toContain('Missions');
      expect(html).toContain('Credits');
    } finally {
      setSkin(null);
    }
  });

  test('the warning tone carries its class (and its mark, in CSS)', () => {
    expect(hub(PARENT)).toContain('home-m home-m-warn">On · wall account needs checking');
    expect(hub([COIN])).not.toContain('home-m-warn');
    expect(rowOf(EVENTS).tone).toBe('warning');
  });

  test('stress: a long dish, a long name, 99+ asks', () => {
    const long = 'Slow-roasted lamb shoulder with preserved lemon, olives and herbed couscous';
    const html = hub([view('dinner', { label: 'wallLabelDinner', status: { key: 'wallStatusDinner', values: { dish: long }, tone: 'normal' } }),
      view('coin', { label: 'coinName', block: 'tasks', status: { key: 'wallStatusAsks', values: { n: capAsks(120) }, tone: 'normal' } })]);
    expect(html).toContain(`Tonight: ${long}`);
    expect(html).toContain('99+ asks waiting');
  });

  test('an unknown block still gets a group rather than vanishing', () => {
    expect(groupsOf([view('x', { block: 'verse' })]).map((g) => g.block)).toEqual(['verse']);
  });
});

describe('the address rules', () => {
  const ALL = PARENT.map((s) => s.id);
  test('a parent opens the hub and every setting\'s page', () => {
    expect(wallSettingsPage('/wall-settings', ALL)).toBe('hub');
    for (const id of ['coin', 'faces', 'countdowns', 'dinner', 'calendar', 'note', 'night']) expect(wallSettingsPage(`/wall-settings/${id}`, ALL)).toBe(id);
  });
  test('a keeper of tasks opens the hub and the coin pages, and no other', () => {
    expect(wallSettingsPage('/wall-settings', ['coin'])).toBe('hub');
    expect(wallSettingsPage('/wall-settings/coin', ['coin'])).toBe('coin');
    expect(wallSettingsPage('/wall-settings/coin/shop', ['coin'])).toBe('coin');
    for (const id of ['faces', 'countdowns', 'dinner', 'calendar', 'note', 'night']) expect(wallSettingsPage(`/wall-settings/${id}`, ['coin'])).toBeNull();
  });
  test('someone with no visible setting gets the unknown address for the hub and for any setting', () => {
    for (const visible of [[], null, undefined]) {
      expect(wallSettingsPage('/wall-settings', visible)).toBeNull();
      expect(wallSettingsPage('/wall-settings/coin', visible)).toBeNull();
      expect(wallSettingsPage('/wall-settings/faces', visible)).toBeNull();
    }
  });
  test('an id no page answers to, and an address outside the area, are unknown', () => {
    expect(wallSettingsPage('/wall-settings/nothing', ALL)).toBeNull();
    expect(wallSettingsPage('/wall-settingsx', ALL)).toBeNull();
    expect(wallSettingsPage('/tasks', ALL)).toBeNull();
  });
  test('a section that is off is an unknown address', () => {
    const off = WALL_SETTINGS_SECTIONS.map((section) => (section.id === 'faces' ? { ...section, ready: false } : section));
    expect(wallSettingsPage('/wall-settings/faces', ALL, off)).toBeNull();
  });
});

describe('the words', () => {
  test('statuses fill their placeholders, and a missing value stays visible', () => {
    expect(fillWords('{n} of {m} faces set', { n: 1, m: 4 })).toBe('1 of 4 faces set');
    expect(fillWords('Tonight: {dish}', {})).toBe('Tonight: {dish}');
  });
  test('times read as a person says them', () => {
    expect(clock12('21:00')).toBe('9 PM');
    expect(clock12('06:15')).toBe('6:15 AM');
    expect(clock12('00:00')).toBe('12 AM');
    expect(clock12('12:30')).toBe('12:30 PM');
  });
  test('asks cap at 99+', () => {
    expect([capAsks(1), capAsks(99), capAsks(100), capAsks(5000)]).toEqual(['1', '99', '99+', '99+']);
  });
});

// Seam 2 (#50): the drawing, from the wall's own geometry.
describe('the drawing', () => {
  const lit = (html: string) => [...html.matchAll(/data-block="([^"]+)" class="wd-block wd-lit/g)].map((m) => m[1]);
  const boxes = (html: string) => [...html.matchAll(/data-place="([^"]+)"/g)].map((m) => m[1]);

  test('every block is outlined, from the wall\'s own boxes', () => {
    const html = hub(PARENT);
    for (const [id, box] of Object.entries(WALL_BLOCKS)) {
      expect(html).toContain(`data-block="${id}"`);
      if (id !== 'photo') expect(html).toContain(`x="${box.left}" y="${box.top}" width="${box.width}" height="${box.height}"`);
    }
    expect(drawingOf(PARENT).blocks.map((b) => b.id)).toEqual(Object.keys(WALL_BLOCKS));
  });

  test('a parent lights the blocks of visible settings, and the stage for night hours', () => {
    expect(lit(hub(PARENT)).sort()).toEqual(['photo', 'tasks', 'today']);
    expect(drawingOf(PARENT).stageLit).toBe(true);
    expect(hub(PARENT)).toContain('wd-stage wd-lit');
    expect(drawingOf([FACES]).stageLit).toBe(false);
  });

  test('a tasks keeper lights only the Tasks block', () => {
    const html = hub([COIN], true);
    expect(lit(html)).toEqual(['tasks']);
    expect(boxes(html)).toEqual([]);
    expect(html).not.toContain('wd-stage wd-lit');
    expect(html).toContain(DEFAULT_SKIN.wallDrawingCaptionKeeper);
  });

  test('exact boxes only for places with coordinates: the note and the dinner, not the koin or countdown', () => {
    expect(boxes(hub(PARENT)).sort()).toEqual(['dinner', 'note']);
    expect(drawingOf([COIN, COUNTDOWNS]).places).toEqual([]);
    const html = hub([DINNER]);
    const d = WALL_PLACES.dinner;
    expect(html).toContain(`x="${d.left}" y="${d.top}" width="${d.width}" height="${d.height}"`);
  });

  test('the note narrows the photo, as on the wall', () => {
    expect(drawingOf([NOTE]).blocks.find((b) => b.id === 'photo')!.box).toEqual(wallBlockBoxes([], ['note']).photo!);
    // The wall's own places say so, not whether this viewer may see the note's setting (#284).
    expect(drawingOf([FACES]).blocks.find((b) => b.id === 'photo')!.box).toEqual(wallBlockBoxes([], ['note']).photo!);
    expect(drawingOf([FACES], [], []).blocks.find((b) => b.id === 'photo')!.box).toEqual(WALL_BLOCKS.photo);
    expect(wallBlockBoxes([], ['note']).photo).not.toEqual(WALL_BLOCKS.photo);
  });

  test('a row lights its place, else its block, else the stage', () => {
    expect([lightOf(NOTE), lightOf(DINNER), lightOf(COIN), lightOf(FACES), lightOf(NIGHT)]).toEqual(['note', 'dinner', 'tasks', 'today', 'stage']);
  });

  test('the drawing is one labelled picture; its tap areas are HTML buttons the rows replace', () => {
    const html = hub(PARENT);
    expect(html).toContain('role="img" aria-label="Drawing of the kitchen wall. Lit: Today, Tasks, Photo, Dinner, Note, Whole wall."');
    expect(html.match(/<button[^>]*data-jump="[^"]+"[^>]*tabindex="-1" aria-hidden="true"/g)?.length).toBe(3);
    expect(html.indexOf('wall-drawing')).toBeLessThan(html.indexOf('wall-settings-group'));
  });

  test('its words come from the skin', () => {
    setSkin({ tasks: 'Missions', navWall: 'The galley wall' });
    try { expect(hub([COIN], true)).toContain('>Missions</text>'); } finally { setSkin(null); }
  });

  test('hovering or focusing a row lights its target; an unknown row lights nothing', () => {
    expect(lightedBy(PARENT, 'note')).toBe('note');
    expect(lightedBy(PARENT, 'night')).toBe('stage');
    expect(lightedBy(PARENT, 'coin')).toBe('tasks');
    expect(lightedBy(PARENT, null)).toBeNull();
    expect(lightedBy(PARENT, 'nope')).toBeNull();
  });

  test('a tap area sits over the block as drawn: the photo\'s narrowed box when the note shows', () => {
    const b = wallBlockBoxes([], ['note']).photo!;
    const html = hub([NOTE]);
    expect(html).toContain(`data-jump="photo" tabindex="-1" aria-hidden="true" style="left:${(b.left / 1920) * 100}%`);
  });

  test('every lit block has a row to jump to', () => {
    const html = hub(PARENT);
    for (const block of ['today', 'tasks', 'photo']) expect(html).toContain(`data-wall-group="${block}"`);
  });

  test('a tap on a block moves focus to the first row of its group', async () => {
    const dom = installTinyDom();
    try {
      const { createRoot } = await import('react-dom/client');
      const { act } = await import('react');
      const root = createRoot(dom.container as unknown as HTMLElement);
      await act(async () => { root.render(createElement(WallSettingsHub, { settings: PARENT, keeper: false, go: () => {} })); });
      const focused: string[] = [];
      for (const el of dom.container.querySelectorAll('[data-item]')) el.focus = () => { focused.push(el.getAttribute('data-item')!); };
      const rows = dom.container as unknown as ParentNode;
      expect(jumpTo(rows, 'today')?.getAttribute('data-item')).toBe('faces');
      expect(jumpTo(rows, 'tasks')?.getAttribute('data-item')).toBe('coin');
      expect(jumpTo(rows, 'photo')?.getAttribute('data-item')).toBe('note');
      expect(focused).toEqual(['faces', 'coin', 'note']);
      expect(jumpTo(rows, 'music')).toBeNull();
      expect(jumpTo(null, 'today')).toBeNull();
      await act(async () => { root.unmount(); });
    } finally { dom.restore(); }
  });

  test('stress: a long skin word, every setting and a keeper\'s one', () => {
    setSkin({ tasks: 'The Very Long Name Of The Household Missions Board', wallBlockPhoto: 'Photograph beside the note' });
    try {
      const html = hub([...PARENT, view('x', { block: 'music' }), view('y', { block: 'verse' }), view('z', { block: 'dock' })]);
      expect(html).toContain('>The Very Long Name Of The Household Missions Board</text>');
      expect(lit(html).sort()).toEqual(['dock', 'music', 'photo', 'tasks', 'today', 'verse']);
      expect(hub([], true)).toContain('wall-drawing');
    } finally { setSkin(null); }
  });
});

// Seam 2 (#51): the one shell every setting page wears.
import { SettingPage } from '../client/src/screens/wall-settings/WallSettings.tsx';
import { SettingShell } from '../client/src/screens/wall-settings/SettingShell.tsx';

describe('the setting shell', () => {
  const shell = (setting: WallSettingView, go = () => {}) =>
    renderToStaticMarkup(createElement(SettingShell, { setting, go, children: createElement('p', { className: 'the-body' }, 'body') }));

  test('each setting gets back link, title, live status, then its body', () => {
    for (const setting of PARENT) {
      const html = shell(setting);
      const parts = ['wall-shell-back', 'wall-shell-title', 'wall-shell-status', 'the-body'].map((c) => html.indexOf(c));
      expect(parts.every((at) => at >= 0)).toBe(true);
      expect([...parts].sort((a, b) => a - b)).toEqual(parts);
      expect(html).toContain(DEFAULT_SKIN.wallBack);
      expect(html).toContain(`data-setting="${setting.id}"`);
    }
  });

  test('the status is the hub row\'s line, and a warning carries its class', () => {
    expect(shell(COIN)).toContain('3 asks waiting');
    expect(shell(EVENTS)).toContain('wall-shell-warn');
    expect(shell(FACES)).not.toContain('wall-shell-warn');
  });

  test('the words come from the skin', () => {
    setSkin({ wallBack: 'Ship settings', coinName: 'Credits' });
    try {
      const html = shell(COIN);
      expect(html).toContain('Ship settings');
      expect(html).toContain('Credits');
    } finally {
      setSkin(null);
    }
  });

  test('every section renders inside the shell, with its own setting\'s title and status and no h1 of its own', () => {
    const settings = [COIN, FACES, COUNTDOWNS, DINNER, EVENTS, NOTE, NIGHT, BLOCKS];
    for (const section of WALL_SETTINGS_SECTIONS.filter((entry) => entry.ready)) {
      const html = renderToStaticMarkup(createElement(SettingPage, { id: section.id, settings, me: { id: 'u-sam', role: 'admin' } as never, go: () => {} }));
      expect(html, section.id).toContain(`data-setting="${section.setting}"`);
      expect(html, section.id).toContain('wall-shell-back');
      expect(html.match(/<h1/g), section.id).toHaveLength(1);
      expect(html.indexOf('wall-shell-back'), section.id).toBeLessThan(html.indexOf('wall-shell-body'));
    }
  });

  test('the coin setting opens the tab its address names, inside the shell, Asks for the bare address', () => {
    const at = (path: string) => renderToStaticMarkup(createElement(SettingPage, { id: 'coin', settings: [COIN], me: { id: 'u-sam', role: 'admin' } as never, go: () => {}, path }));
    expect(at('/wall-settings/coin')).toContain('id="coin-tab-asks" aria-selected="true"');
    const pay = at('/wall-settings/coin/pay');
    expect(pay).toContain('id="coin-tab-pay" aria-selected="true"');
    expect(pay).toContain('role="tabpanel" aria-labelledby="coin-tab-pay"');
    expect(pay).toContain('wall-shell-back');
  });

  test('the back link goes to Wall settings', () => {
    const went: string[] = [];
    const tree = SettingShell({ setting: COIN, go: (href) => went.push(href), children: null }) as any;
    const link = (function find(node: any): any {
      if (!node || typeof node !== 'object') return null;
      if (node.props?.className === 'wall-shell-back') return node;
      for (const child of [node.props?.children].flat()) { const hit = find(child); if (hit) return hit; }
      return null;
    })(tree);
    link.props.onClick({ preventDefault() {} });
    expect(went).toEqual(['/wall-settings']);
  });

  test('no page keeps its own bar or back button', () => {
    const { readFileSync } = require('node:fs') as typeof import('node:fs');
    const dir = 'client/src/screens/wall-settings';
    const files = ['CalendarSection.tsx', 'DinnerSection.tsx', 'NightHoursSection.tsx', 'NoteSection.tsx', 'FacesSection.tsx', 'CountdownsSection.tsx', 'koin/KoinParts.tsx'];
    for (const file of files) {
      const text = readFileSync(`${dir}/${file}`, 'utf8');
      // A page's own sub-views (a person's face, a new countdown) keep a way back to their list; the page itself does not.
      expect(text).not.toMatch(/dinner-bar|dinner-back|night-bar|night-back|ws-note-bar|ws-note-back|koin-back|Adding events at the wall<\/h1>|<h1>(Faces|Countdowns)</);
    }
  });
});
