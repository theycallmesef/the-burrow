/** A look redraws an icon by role (#229): the look reader, what verify-custom says, the served list, and the icon itself. */
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Icon } from '../client/src/icons.tsx';
import { setLookIcons } from '../client/src/look-icons.ts';
import { Dock } from '../client/src/wall/home/Dock.tsx';
import { WallMemoriesView } from '../client/src/wall/memories/Memories.tsx';
import { WallViewBar } from '../client/src/wall/views/WallViewBar.tsx';
import { createApp } from '../server/app.ts';
import { COOKIE, createUser } from '../server/auth.ts';
import { LOOKS_DIR, loadLooks, lookIssues, setLooksDir } from '../server/looks.ts';
import { ICON_ROLE_NAMES, type IconRole } from '../shared/icon-roles.ts';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000"><path d="M4 4h16v16H4z"/></svg>';
const savedTheme = process.env.BURROW_THEME;
let dir: string;

/** The pack `p` with these files under art/look/icons/. */
function icons(files: Record<string, string>): void {
  mkdirSync(join(dir, 'p'), { recursive: true });
  writeFileSync(join(dir, 'p', 'look.json'), '{"title":"P"}');
  for (const [name, svg] of Object.entries(files)) {
    const file = join(dir, 'p', 'art/look/icons', name);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, svg);
  }
}
const read = () => loadLooks(dir).get('p')!;
/** What verify-custom would say of the icon files. */
const issues = () => lookIssues(dir).filter((issue) => issue.includes('/look/icons/'));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'burrow-look-icons-'));
  setLooksDir(dir);
  delete process.env.BURROW_THEME;
});
afterEach(() => {
  setLookIcons(null);
  setLooksDir();
  if (savedTheme === undefined) delete process.env.BURROW_THEME;
  else process.env.BURROW_THEME = savedTheme;
  rmSync(dir, { recursive: true, force: true });
});

describe('the look reader', () => {
  test('a pack\'s icon files become its icon list, and are served', () => {
    icons({ 'wall-status.svg': SVG, 'home.svg': `<?xml version="1.0"?>\n${SVG.replace('0 0 24 24', '0, 0, 24, 24')}` });
    expect(read().icons).toEqual(['home', 'wall-status']);
    expect(read().art.has('/look/icons/home.svg')).toBe(true);
    expect(issues()).toEqual([]);
  });

  test('a pack with no icon files redraws none', () => {
    icons({});
    expect(read().icons).toEqual([]);
  });

  const refused: [string, string, string, RegExp][] = [
    ['a name that is not a role', 'owl.svg', SVG, /"owl" is not an icon role/],
    ['a name every object has', 'constructor.svg', SVG, /"constructor" is not an icon role/],
    ['a file in a folder', 'more/home.svg', SVG, /single \.svg file directly under/],
    ['a picture that is not an svg', 'home.png', 'png', /single \.svg file directly under/],
    ['a wrong viewBox', 'home.svg', SVG.replace('0 0 24 24', '0 0 32 32'), /viewBox must be "0 0 24 24"/],
    ['no viewBox', 'home.svg', SVG.replace(' viewBox="0 0 24 24"', ''), /must be an <svg> with a viewBox/],
    ['a viewBox browsers ignore', 'home.svg', SVG.replace('viewBox', 'viewbox'), /viewBox must be "0 0 24 24"/],
    ['a right viewBox that is only on an inner svg', 'home.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${SVG}</svg>`, /viewBox must be "0 0 24 24"/],
    ['a bare root around an svg with the right viewBox', 'home.svg', `<svg>${SVG}</svg>`, /must be an <svg> with a viewBox/],
    ['a script', 'home.svg', SVG.replace('<path', '<script>x</script><path'), /may not/],
    ['a handler', 'home.svg', SVG.replace('<path', '<path onload="x()"'), /may not/],
    ['an outside reference', 'home.svg', SVG.replace('<path', '<use href="https://example.com/a.svg#b"/><path'), /may not/],
  ];
  for (const [what, name, svg, says] of refused) {
    test(`${what} is refused: off the list, not served, and named by verify-custom; the good one beside it stays`, () => {
      icons({ [name]: svg, 'map.svg': SVG });
      expect(read().icons).toEqual(['map']);
      expect([...read().art.keys()]).toEqual(['/look/icons/map.svg']);
      const found = issues();
      expect(found.length).toBeGreaterThan(0);
      for (const issue of found) expect(issue).toStartWith(`looks/p/art/look/icons/${name}: `);
      expect(found.join('\n')).toMatch(says);
    });
  }
});

describe('the session and panel answers', () => {
  test('both carry the chosen look\'s icon list, and no field when it redraws none', async () => {
    icons({ 'home.svg': SVG, 'owl.svg': SVG });
    const app = createApp(':memory:');
    const user = createUser(app.db, { name: 'Ada', username: 'ada', role: 'member', auth_kind: 'password', glyph: '🧭' });
    app.db.query('INSERT INTO sessions(id,user_id,created_at,expires_at) VALUES(?,?,?,?)')
      .run(createHash('sha256').update('raw').digest('hex'), user.id, new Date().toISOString(), '2999-01-01T00:00:00.000Z');
    const answer = async (path: string) =>
      (await (await app.fetch(new Request(`http://localhost${path}`, { headers: { cookie: `${COOKIE}=raw` } }))).json()) as { user?: unknown; icons?: string[] };
    expect((await answer('/api/session')).user).toBeTruthy();
    expect('icons' in (await answer('/api/session'))).toBe(false);
    expect('icons' in (await answer('/api/panel'))).toBe(false);
    process.env.BURROW_THEME = 'p';
    expect((await answer('/api/session')).icons).toEqual(['home']);
    expect((await answer('/api/panel')).icons).toEqual(['home']);
  });
});

describe('the icon component', () => {
  const draw = (name: 'home' | 'map', className?: string) => renderToStaticMarkup(createElement(Icon, { name, className }));

  test('a listed role is a mask of the look\'s file, in the same box and classes; any other role keeps its drawing', () => {
    const builtIn = draw('map');
    setLookIcons(['home']);
    const redrawn = draw('home', 'i ico');
    expect(redrawn).toContain('class="i ico look-icon"');
    expect(redrawn).toContain('/look/icons/home.svg');
    expect(redrawn).toContain('mask-image');
    expect(redrawn).toContain('aria-hidden="true"');
    expect(redrawn).not.toContain('<path');
    expect(draw('map')).toBe(builtIn);
    expect(builtIn).toContain('<path');
    expect(builtIn).not.toContain('mask');
  });

  test('a look with no list, or a name that is not a role, redraws nothing', () => {
    const builtIn = draw('home');
    setLookIcons(['home']);
    setLookIcons(undefined);
    expect(draw('home')).toBe(builtIn);
    setLookIcons(['owl', 7]);
    expect(draw('home')).toBe(builtIn);
  });

  test('the mask is filled with the current colour', async () => {
    const css = await Bun.file(join(import.meta.dir, '..', 'client/src/app.css')).text();
    expect(css.match(/svg\.look-icon \{([^}]*)\}/)?.[1]).toContain('background-color: currentColor');
  });
});

describe('the wall\'s doors (#261)', () => {
  const DOORS = ['day', 'family', 'house'] as const;
  const ROLES: IconRole[] = [...DOORS.map((door) => `wall-${door}` as const), 'wall-home'];
  const icon = (name: IconRole) => renderToStaticMarkup(createElement(Icon, { name, className: 'wall-door-icon' }));
  const dock = () => renderToStaticMarkup(createElement(Dock, { onDoor: () => {}, pat: null }));
  const bar = (door: (typeof DOORS)[number]) => renderToStaticMarkup(createElement(WallViewBar, { door, onHome: () => {} }));

  test('each door, and HOME behind it, is an icon role', () => {
    expect(ICON_ROLE_NAMES).toEqual(expect.arrayContaining(ROLES));
  });

  test('the dock and the bar behind a door draw the same icon through the component', () => {
    for (const door of DOORS) {
      expect(dock()).toContain(`data-wall-door="${door}">${icon(`wall-${door}`)}`);
      expect(bar(door)).toContain(`<div class="wall-view-name">${icon(`wall-${door}`)}`);
      expect(bar(door)).toContain(`${icon('wall-home')}<span>HOME</span>`);
    }
  });

  test('a look that redraws them redraws every one, on the dock and on the bar', () => {
    setLookIcons(ROLES);
    for (const door of DOORS) {
      expect(dock()).toContain(`/look/icons/wall-${door}.svg`);
      expect(bar(door)).toContain(`/look/icons/wall-${door}.svg`);
    }
    expect(bar('day')).toContain('/look/icons/wall-home.svg');
    expect(dock() + bar('day')).not.toContain('<path');
  });

  test('Star Wars redraws every one', () => {
    expect(loadLooks(LOOKS_DIR).get('starwars')!.icons).toEqual(expect.arrayContaining(ROLES));
  });

  test('CLOSE on the photo viewer draws the HOME icon, redrawn or not', () => {
    const viewer = () => renderToStaticMarkup(createElement(WallMemoriesView, {
      set: { source: 'day', date: null, years: [] }, currentId: null, sizes: new Map(), failed: new Set<string>(),
      onClose: () => {}, onShow: () => {}, onSize: () => {}, onFailed: () => {},
    }));
    expect(viewer()).toContain(`${icon('wall-home')}<span>CLOSE</span>`);
    setLookIcons(ROLES);
    expect(viewer()).toContain(`${icon('wall-home')}<span>CLOSE</span>`);
    expect(viewer()).toContain('/look/icons/wall-home.svg');
  });

  test('a redrawn icon takes the same colour as a built-in one: the rule sets the colour and strokes with it', async () => {
    const css = await Bun.file(join(import.meta.dir, '..', 'client/src/wall/wall.css')).text();
    const rule = css.match(/\.wall-door-icon \{([^}]*)\}/)?.[1];
    expect(rule).toContain('color: var(--on-accent)');
    expect(rule).toContain('stroke: currentColor');
  });
});
