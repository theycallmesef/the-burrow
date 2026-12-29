import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, everydayOf, houseSeason, stampTheme, staticFile } from '../server/app.ts';
import { activeLook, chooseLook, LOOKS_DIR, loadLooks, lookIssues, setLooksDir } from '../server/looks.ts';
import { cssFiles, groundIssues, namesTheWall } from '../server/look-ground.ts';
import { readSkin } from '../server/seed.ts';
import type { BurrowModule } from '../server/module.ts';
import { guideSettingIssues, KNOWN_GROUND_ISSUES, verifyLooks } from '../tools/verify-custom.ts';
import { ICON_ROLE_NAMES } from '../shared/icon-roles.ts';
import { LOOK_SETTINGS, LOOK_SETTING_NAMES, lookSettingsGuide, TYPE_ROLES } from '../shared/look-settings.ts';
import { DEFAULT_SKIN, skinDelta } from '../shared/skin.ts';
import { pathToFileURL } from 'node:url';
import { roleBlock } from './fixtures/type-roles.ts';
import { themeBlock, tokenThemes, tokensCss } from './fixtures/christmas-looks.ts';

/** The base block's token names, so a test pack can carry a complete block. */
const SOUND: Record<string, string> = { '--bg': '#101010', '--ground-peak': '#303030', '--wall-ground-peak': '#303030' };
const tokenValue = (name: string) => SOUND[name] ?? (LOOK_SETTINGS.find((s) => s.name === name)?.onGround ? '#ffffff' : '#000000');
const tokenBlock = (override: Record<string, string> = {}, drop: string[] = []) =>
  '\n  ' + LOOK_SETTING_NAMES.filter((name) => !drop.includes(name)).map((name) => `${name}: ${override[name] ?? tokenValue(name)};`).join(' ');
const BASE_TOKENS = tokenBlock();

let dir: string;
let publicDir: string;
let tokensPath: string;
const savedTheme = process.env.BURROW_THEME;

/** A pack folder in the temp packs dir. `files` maps a path under the pack to its text. */
function pack(id: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    const file = join(dir, id, path);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, text);
  }
}

const MANIFEST = JSON.stringify({ title: 'Test look' });
const block = (id: string) => `:root[data-theme="${id}"] {${BASE_TOKENS}\n}\n`;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'burrow-looks-'));
  publicDir = mkdtempSync(join(tmpdir(), 'burrow-public-'));
  tokensPath = join(publicDir, 'tokens.css');
  writeFileSync(tokensPath, `:root[data-theme="base"] {${BASE_TOKENS}${roleBlock()}\n}\n`);
  setLooksDir(dir);
  delete process.env.BURROW_THEME;
});

afterEach(() => {
  setLooksDir();
  if (savedTheme === undefined) delete process.env.BURROW_THEME;
  else process.env.BURROW_THEME = savedTheme;
  rmSync(dir, { recursive: true, force: true });
  rmSync(publicDir, { recursive: true, force: true });
});

describe('look packs are found by their folder', () => {
  test('a folder with a manifest is a pack: its skin and art come with it, nothing else needs registering', () => {
    pack('minimal', {
      'look.json': JSON.stringify({ title: 'Minimal', description: 'A test look' }),
      'skin.json': JSON.stringify({ coinName: 'Chips', theOwlery: 'Comms' }),
      'tokens.css': block('minimal'),
      'art/map/parchment.webp': 'pack-parchment',
    });
    const looks = loadLooks(dir);
    const look = looks.get('minimal')!;
    expect(look.title).toBe('Minimal');
    expect(look.skin).toEqual({ coinName: 'Chips', theOwlery: 'Comms' });
    expect(look.theme).toBe('minimal');
    expect([...look.art.keys()]).toEqual(['/map/parchment.webp']);
    expect(looks.has('base')).toBe(true);
  });

  test('a pack\'s page or script is never served in place of the app\'s own', () => {
    pack('minimal', { 'look.json': MANIFEST, 'art/index.html': '<html>', 'art/assets/app.js': 'x', 'art/map/a.svg': '<svg/>' });
    expect([...loadLooks(dir).get('minimal')!.art.keys()]).toEqual(['/map/a.svg']);
  });

  test('a pack with no tokens.css paints base, since a data-theme word with no block paints no colours', () => {
    pack('words-only', { 'look.json': MANIFEST, 'skin.json': JSON.stringify({ coinName: 'Chips' }) });
    expect(loadLooks(dir).get('words-only')!.theme).toBe('base');
  });

  test('a folder that is not a theme word, or has no readable manifest, is not a pack', () => {
    pack('Bad_Name', { 'look.json': MANIFEST });
    pack('no-manifest', { 'skin.json': '{}' });
    pack('broken', { 'look.json': '{ nope' });
    const quiet = console.error;
    console.error = () => {};
    try {
      expect([...loadLooks(dir).keys()]).toEqual(['base']);
    } finally {
      console.error = quiet;
    }
  });
});

describe('BURROW_THEME chooses the everyday look', () => {
  const warnings = () => {
    const seen: string[] = [];
    return { seen, warn: (m: string) => void seen.push(m) };
  };

  test('unset or empty is the default look, silently', () => {
    pack('minimal', { 'look.json': MANIFEST });
    const looks = loadLooks(dir);
    const { seen, warn } = warnings();
    expect(chooseLook(undefined, looks, warn).id).toBe('base');
    expect(chooseLook('  ', looks, warn).id).toBe('base');
    expect(seen).toEqual([]);
  });

  test('a known pack is chosen', () => {
    pack('minimal', { 'look.json': MANIFEST, 'tokens.css': block('minimal') });
    expect(chooseLook('minimal', loadLooks(dir)).theme).toBe('minimal');
  });

  test('an unknown or unsafe value falls back to the default with a warning, once per value', () => {
    pack('minimal', { 'look.json': MANIFEST });
    const looks = loadLooks(dir);
    const { seen, warn } = warnings();
    expect(chooseLook('nope-once', looks, warn).id).toBe('base');
    expect(chooseLook('nope-once', looks, warn).id).toBe('base');
    expect(seen).toHaveLength(1);
    expect(chooseLook('"><script>alert(1)</script>', looks, warn).id).toBe('base');
    expect(chooseLook('../../etc', looks, warn).id).toBe('base');
    expect(seen).toHaveLength(3);
    expect(seen.join('\n')).not.toContain('<script>');
  });

  test('the house is in the chosen look; a season answer still wins', () => {
    pack('minimal', { 'look.json': MANIFEST, 'tokens.css': block('minimal') });
    process.env.BURROW_THEME = 'minimal';
    const db = createApp(':memory:').db;
    const viewer = { userId: null, family: true, today: new Date('2026-12-11T12:00:00Z') };
    expect(houseSeason(db, viewer, [])).toEqual({ name: 'base', theme: 'minimal' });
    const seasonal = { id: 'x', season: () => ({ name: 'christmas', look: 'christmas-evergreen' }) } as unknown as BurrowModule;
    expect(houseSeason(db, viewer, [seasonal])).toEqual({ name: 'christmas', theme: 'christmas-evergreen' });
    const broken = { id: 'y', season: () => ({ name: '"><x' }) } as unknown as BurrowModule;
    const quiet = console.error;
    console.error = () => {};
    try {
      expect(houseSeason(db, viewer, [broken])).toEqual({ name: 'base', theme: 'minimal' });
    } finally {
      console.error = quiet;
    }
  });

  test('with BURROW_THEME unset the house is Everyday, as before', () => {
    expect(everydayOf()).toEqual({ name: 'base', theme: 'base' });
    expect(stampTheme('<!doctype html><html data-theme="base"><head></head></html>', 'nonsense!')).toContain('data-theme="base"');
  });
});

describe('the chosen look is served', () => {
  test('its skin goes over the default one, and the family branding words still win', () => {
    pack('minimal', { 'look.json': MANIFEST, 'skin.json': JSON.stringify({ coinName: 'Chips', theOwlery: 'Comms', pensieve: '' }) });
    expect(skinDelta(readSkin())).toEqual({});
    process.env.BURROW_THEME = 'minimal';
    const skin = readSkin();
    expect(skin.theOwlery).toBe('Comms');
    expect(skin.pensieve).toBe(DEFAULT_SKIN.pensieve);
    expect(skin.thePensieve).toBe(DEFAULT_SKIN.thePensieve);
    expect(skinDelta(skin).theOwlery).toBe('Comms');
    delete process.env.BURROW_THEME;
    expect(skinDelta(readSkin())).toEqual({});
  });

  test("a look's {surname} is the family's surname, else the last word of its house name", () => {
    pack('clan', { 'look.json': MANIFEST, 'skin.json': JSON.stringify({ houseName: 'Clan {surname}' }) });
    process.env.BURROW_THEME = 'clan';
    const config = (extra: object) => {
      const file = join(dir, `family-${Math.random()}.json`);
      writeFileSync(file, JSON.stringify({ members: [], ...extra }));
      return file;
    };
    // The shipped default is not a choice: the look's house name shows over it.
    expect(readSkin(config({ houseName: 'The Burrow' })).houseName).toBe('Clan Burrow');
    expect(readSkin(config({ surname: 'Rouggly' })).houseName).toBe('Clan Rouggly');
    expect(readSkin(config({ houseName: 'Oak Hollow' })).houseName).toBe('Oak Hollow');
    expect(readSkin(config({ houseName: 'Oak Hollow', surname: 'Hollow' })).houseName).toBe('Oak Hollow');
  });

  test('/api/panel carries the look: its theme and its skin', async () => {
    pack('minimal', { 'look.json': MANIFEST, 'tokens.css': block('minimal'), 'skin.json': JSON.stringify({ theOwlery: 'Comms' }) });
    const app = createApp(':memory:');
    const read = async () => (await (await app.fetch(new Request('http://localhost/api/panel'))).json()) as { season: { name: string; theme: string }; skin?: Record<string, string> };
    const before = await read();
    expect(before.season).toEqual({ name: 'base', theme: 'base' });
    expect(before.skin).toBeUndefined();
    process.env.BURROW_THEME = 'minimal';
    const after = await read();
    expect(after.season).toEqual({ name: 'base', theme: 'minimal' });
    expect(after.skin?.theOwlery).toBe('Comms');
  });

  describe('art, one file at a time', () => {
    let dist: string;
    beforeEach(() => {
      dist = mkdtempSync(join(tmpdir(), 'burrow-dist-'));
      mkdirSync(join(dist, 'map'));
      writeFileSync(join(dist, 'index.html'), '<!doctype html><html data-theme="base"><head></head><body></body></html>');
      writeFileSync(join(dist, 'map', 'parchment.webp'), 'default-parchment');
      writeFileSync(join(dist, 'map', 'other.webp'), 'default-other');
      pack('minimal', {
        'look.json': MANIFEST,
        'tokens.css': block('minimal'),
        'art/map/parchment.webp': 'pack-parchment',
        'art/look/fonts/display.woff2': 'pack-font',
      });
      process.env.BURROW_THEME = 'minimal';
    });
    afterEach(() => rmSync(dist, { recursive: true, force: true }));

    const text = async (path: string) => (await staticFile(path, dist).text());

    test('a file the pack has replaces the default; a file it lacks falls back; a file only the pack has is served', async () => {
      expect(await text('/map/parchment.webp')).toBe('pack-parchment');
      expect(await text('/map/other.webp')).toBe('default-other');
      expect(await text('/look/fonts/display.woff2')).toBe('pack-font');
      expect(staticFile('/look/fonts/display.woff2', dist).headers.get('content-type')).toBe('font/woff2');
    });

    test('with no look chosen the default art is served and the pack\'s own files are not', async () => {
      delete process.env.BURROW_THEME;
      expect(await text('/map/parchment.webp')).toBe('default-parchment');
      expect(await text('/look/fonts/display.woff2')).toContain('<html');
    });

    test('the page is stamped with the look, and nothing outside a pack\'s art is reachable through it', async () => {
      expect(await text('/panel')).toContain('data-theme="minimal"');
      expect(await text('/look/../../etc/passwd')).toContain('<html');
      expect(await text('/look/fonts/')).toContain('<html');
    });
  });
});

describe('verify-custom checks every pack', () => {
  const issues = () => lookIssues(dir, { publicDir, tokensPath, clientCssDir: join(dir, '..', 'no-client-css') });
  const good = { 'look.json': MANIFEST, 'tokens.css': block('good'), 'skin.json': JSON.stringify({ coinName: 'Chips' }) };

  beforeEach(() => pack('base', { 'look.json': MANIFEST }));

  test('a sound pack has no issues', () => {
    pack('good', good);
    expect(issues()).toEqual([]);
  });

  test('a missing default pack, manifest or title is named', () => {
    rmSync(join(dir, 'base'), { recursive: true });
    expect(issues().join('\n')).toContain('default pack "base" is missing');
    pack('base', { 'look.json': MANIFEST });
    pack('notitle', { 'look.json': '{"title": ""}' });
    pack('nomanifest', { 'skin.json': '{}' });
    pack('stray', { 'look.json': JSON.stringify({ title: 'x', extra: 1 }) });
    const all = issues().join('\n');
    expect(all).toContain('looks/notitle/look.json: "title"');
    expect(all).toContain('looks/nomanifest/look.json: the manifest is missing');
    expect(all).toContain('looks/stray/look.json: unknown key "extra"');
  });

  test('an unknown skin key or a non-string value is named', () => {
    pack('good', { ...good, 'skin.json': JSON.stringify({ theOwlry: 'x', coinName: 5, coin: ' ' }) });
    const all = issues().join('\n');
    expect(all).toContain('unknown skin key "theOwlry"');
    expect(all).toContain('"coinName" must be a non-empty string');
    expect(all).toContain('"coin" must be a non-empty string');
  });

  test('a pack named for a season is named, and the server will not load it', () => {
    pack('christmas', good);
    pack('halloween', { 'look.json': MANIFEST });
    const all = issues().join('\n');
    expect(all).toContain('looks/christmas: "christmas" belongs to a season');
    expect(all).toContain('looks/halloween: "halloween" belongs to a season');
    const quiet = console.error;
    console.error = () => {};
    try {
      expect([...loadLooks(dir).keys()]).toEqual(['base']);
    } finally {
      console.error = quiet;
    }
  });

  test('a folder name that is not a theme word is named', () => {
    pack('Bad Name', { 'look.json': MANIFEST });
    expect(issues().join('\n')).toContain('looks/Bad Name: the folder name must be');
  });

  test('a token block that is missing, for another theme, or short of tokens is named', () => {
    pack('good', { ...good, 'tokens.css': ':root { --bg: #000000; }\n' });
    expect(issues().join('\n')).toContain('no `:root[data-theme="good"]');
    pack('good', { ...good, 'tokens.css': `${block('good')}${block('other')}` });
    expect(issues().join('\n')).toContain('selector for "other"');
    pack('good', { ...good, 'tokens.css': ':root[data-theme="good"] {\n  --bg: #000000;\n}\n' });
    expect(issues()).toContain('looks/good/tokens.css: the look "good" is missing the setting --ink.');
  });

  test('a look missing a listed setting is named, one sentence per setting', () => {
    const short = block('good').replace('--ink-2: #000000;', '');
    pack('good', { ...good, 'tokens.css': short });
    expect(issues()).toEqual(['looks/good/tokens.css: the look "good" is missing the setting --ink-2.']);
  });

  test('the base block in design/tokens.css is checked too', () => {
    writeFileSync(tokensPath, ':root[data-theme="base"] {\n  --bg: #000;\n}\n');
    expect(issues()).toContain('design/tokens.css: the look "base" is missing the setting --surface.');
  });

  test('a base look missing a type role is named; a non-base look missing every role passes', () => {
    for (const { name } of TYPE_ROLES) {
      writeFileSync(tokensPath, `:root[data-theme="base"] {${BASE_TOKENS}${roleBlock([name])}\n}\n`);
      expect(issues()).toEqual([`design/tokens.css: the look "base" leaves the type role ${name} unset.`]);
    }
    writeFileSync(tokensPath, `:root[data-theme="base"] {${BASE_TOKENS}\n}\n`);
    expect(issues()).toHaveLength(TYPE_ROLES.length);
    writeFileSync(tokensPath, `:root[data-theme="base"] {${BASE_TOKENS}${roleBlock()}\n}\n`);
    pack('good', good);
    expect(issues()).toEqual([]);
  });

  test('a role set in the shared :root block counts for the base look', () => {
    writeFileSync(tokensPath, `:root {${roleBlock()}\n}\n\n:root[data-theme="base"] {${BASE_TOKENS}\n}\n`);
    expect(issues()).toEqual([]);
  });

  test('an art file with no extension is named as such', () => {
    pack('good', { ...good, 'art/look/Makefile': 'x' });
    expect(issues().join('\n')).toContain('art/look/Makefile: no extension is not an art file type');
  });

  test('art must replace a file in client/public, or live under art/look/', () => {
    mkdirSync(join(publicDir, 'map'));
    writeFileSync(join(publicDir, 'map', 'parchment.webp'), 'x');
    pack('good', {
      ...good,
      'art/map/parchment.webp': 'x',
      'art/map/typo.webp': 'x',
      'art/look/own.svg': '<svg/>',
      'art/look/page.html': '<html>',
      'art/look/x.css': 'a{}',
    });
    const all = issues().join('\n');
    expect(all).toContain('art/map/typo.webp: nothing in client/public to replace');
    expect(all).toContain('art/look/page.html: .html is not an art file type');
    expect(all).toContain('art/look/x.css: .css is not an art file type');
    expect(all).not.toContain('parchment');
    expect(all).not.toContain('own.svg');
  });

  test('a url() in the pack tokens must resolve', () => {
    pack('good', { ...good, 'tokens.css': block('good').replace('--bg: #101010;', "--bg: #101010; --font: url('/look/missing.woff2');") });
    expect(issues().join('\n')).toContain('url(/look/missing.woff2)');
  });
});

describe('the typed list of look settings', () => {
  test('names are unique and on-ground text settings are the --on-* scale', () => {
    expect(new Set(LOOK_SETTING_NAMES).size).toBe(LOOK_SETTING_NAMES.length);
    for (const s of LOOK_SETTINGS) expect(s.onGround).toBe(/^--on-/.test(s.name));
  });

  test('the add-a-look guide lists exactly the typed list', () => {
    const guide = readFileSync(join(import.meta.dir, '..', 'docs', 'ADD-A-LOOK.md'), 'utf8');
    expect(guideSettingIssues(guide)).toEqual([]);
    expect(guideSettingIssues(guide.replace('`--ink-2`, ', ''))[0]).toContain('differs');
    expect(guideSettingIssues(guide.replace('`--ink-2`', '`--ink-2`, `--nope`'))[0]).toContain('differs');
    expect(guideSettingIssues('no markers')[0]).toContain('missing');
    expect(TYPE_ROLES.map((r) => r.name)).toEqual(['--display', '--body', '--mono', '--scripture', '--hand']);
    expect(guideSettingIssues(guide.replaceAll('`--scripture`', '`--scrip`'))).toEqual(['docs/ADD-A-LOOK.md: the type role --scripture is not listed under Type roles']);
    expect(lookSettingsGuide()).toContain('**calendar (text on the ground)**: `--on-cal-family`');
  });
});

describe('the icon roles', () => {
  test('each name can be a file name', () => {
    for (const role of ICON_ROLE_NAMES) expect(role).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  test('the add-a-look guide lists exactly the typed roles', () => {
    const guide = readFileSync(join(import.meta.dir, '..', 'docs', 'ADD-A-LOOK.md'), 'utf8');
    expect(guideSettingIssues(guide)).toEqual([]);
    for (const drifted of [guide.replace(/^- `perch`: .*\n/m, ''), guide.replace('- `perch`:', '- `owl`:'), guide.replace('<!-- icon-roles:start -->', '')]) {
      expect(guideSettingIssues(drifted).join()).toContain('the list of icon roles');
    }
  });
});

describe('the packs in the repo', () => {
  test('every one passes the checker, with the known ground issues list empty, and the default pack is among them', () => {
    setLooksDir();
    expect(KNOWN_GROUND_ISSUES).toEqual([]);
    expect(lookIssues(LOOKS_DIR)).toEqual([]);
    expect(verifyLooks()).toEqual([]);
    expect(loadLooks(LOOKS_DIR).get('base')?.theme).toBe('base');
    expect(activeLook({}).id).toBe('base');
  });

  test('a pack dropped in as a folder joins the swept themes, its block readable by the sweeps', () => {
    pack('minimal', { 'look.json': MANIFEST, 'tokens.css': block('minimal') });
    const css = tokensCss(pathToFileURL(`${dir}/`));
    expect(tokenThemes(css)).toContain('minimal');
    expect(themeBlock('minimal', css)).toContain('--bg: #101010');
  });

  test('every pack that paints its own colours is among the swept themes', () => {
    const themes = tokenThemes();
    for (const look of loadLooks(LOOKS_DIR).values()) expect(themes).toContain(look.theme);
  });
});

describe('the portal ground hook', () => {
  const read = (...parts: string[]) => readFileSync(join(import.meta.dir, '..', ...parts), 'utf8');

  test('client CSS only places the hook: no colour, no weave class', () => {
    const css = cssFiles(join(import.meta.dir, '..', 'client', 'src')).map((f) => readFileSync(f, 'utf8')).join('\n');
    const rule = css.match(/\[data-ground\]\s*\{([^}]*)\}/)?.[1];
    expect(rule).toBeDefined();
    expect(rule).not.toMatch(/background|rgba?\(|#[0-9a-f]{3,8}\b|var\(/i);
    expect(css).not.toContain('.weave');
  });

  test('the lattice is the unscoped fallback in the base tokens, so a look with no ground of its own wears it', () => {
    const tokens = read('design', 'tokens.css');
    const rule = tokens.match(/(?:^|\n)\[data-ground\]\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('repeating-linear-gradient(60deg');
    expect(rule).toContain('var(--glow)');
    expect(tokens).not.toMatch(/data-theme="[\w-]+"\]\s*\[data-ground\]/);
  });
});

describe('the ground checks', () => {
  const issues = () => lookIssues(dir, { publicDir, tokensPath, clientCssDir: join(dir, '..', 'no-client-css') });
  const withBlock = (override: Record<string, string>, drop: string[] = [], extra = '') =>
    pack('g', { 'look.json': MANIFEST, 'tokens.css': `:root[data-theme="g"] {${tokenBlock(override, drop)}\n}\n${extra}` });
  const stars = (colour: string, selector = '.app') => `:root[data-theme="g"] ${selector} { background-color: var(--bg); background-image: radial-gradient(circle at 10% 10%, ${colour} 0 1px, transparent 2px); }\n`;

  beforeEach(() => {
    pack('base', { 'look.json': MANIFEST });
    writeFileSync(tokensPath, `:root[data-theme="base"] {${tokenBlock()}${roleBlock()}\n}\n`);
  });

  test('a look that declares a sound peak has no issues', () => {
    withBlock({}, [], stars('rgba(255,255,255,.1)'));
    expect(issues()).toEqual([]);
  });

  test('a missing ground peak is named', () => {
    withBlock({}, ['--ground-peak']);
    expect(issues()).toEqual(['looks/g/tokens.css: the look "g" declares no ground peak (--ground-peak): the brightest colour its ground pattern paints.']);
  });

  test('a missing wall ground peak is named', () => {
    withBlock({}, ['--wall-ground-peak']);
    expect(issues()).toEqual(['looks/g/tokens.css: the look "g" declares no wall ground peak (--wall-ground-peak): the brightest colour its wall ground pattern paints.']);
  });

  test('a wall-only ground rule is held to the wall peak, a ground-hook rule to the portal peak', () => {
    for (const selector of ['.wall', '.app.panel', '.wall-front', '.app.panel.wall, .wall-front']) {
      withBlock({}, [], stars('#808080', selector));
      expect(issues().join('\n')).toContain('declares a wall ground peak of #303030, darker than a stop its wall ground CSS paints (#808080)');
      expect(issues().join('\n')).not.toContain('declares a ground peak');
    }
    withBlock({}, [], `:root[data-theme="g"] [data-ground] { background-image: radial-gradient(circle, #808080 0 1px, transparent 2px); }\n`);
    expect(issues().join('\n')).toContain('declares a ground peak of #303030, darker than a stop its ground CSS paints (#808080)');
    expect(issues().join('\n')).not.toContain('wall ground peak');
  });

  test('a bright wall star does not break a quiet portal peak', () => {
    withBlock({ '--wall-ground-peak': '#606060' }, [], `${stars('#606060', '.app.panel.wall')}:root[data-theme="g"] [data-ground] { background-image: radial-gradient(circle, rgba(255,255,255,.1) 0 1px, transparent 2px); }\n`);
    expect(issues()).toEqual([]);
  });

  test('a rule with mixed wall and non-wall selectors counts as the portal\'s', () => {
    withBlock({}, [], `:root[data-theme="g"] .wall, :root[data-theme="g"] .app { background-color: var(--bg); background-image: radial-gradient(circle, #808080 0 1px, transparent 2px); }\n`);
    expect(issues().join('\n')).toContain('declares a ground peak of #303030, darker than a stop its ground CSS paints (#808080)');
    expect(issues().join('\n')).not.toContain('wall ground peak');
  });

  test('which selectors name the wall', () => {
    const sel = (css: string) => {
      const m = css.match(/^(.*?)\s*\{/)![1]!;
      return m.split(',').map((one) => one.trim().split(/[\s.]+/).filter(Boolean).map((name) => ({ type: 'class', name })));
    };
    expect(namesTheWall(sel('.panel {'))).toBe(true);
    expect(namesTheWall(sel('.wall-front, .wall {'))).toBe(true);
    expect(namesTheWall(sel('.app {'))).toBe(false);
    expect(namesTheWall(sel('.wall, .app {'))).toBe(false);
    expect(namesTheWall(sel('.wallpaper {'))).toBe(false);
    expect(namesTheWall([])).toBe(false);
  });

  test('a wall rule in the client CSS is held to the wall peak', () => {
    const clientDir = join(dir, '..', 'client-wall-fixture');
    mkdirSync(clientDir, { recursive: true });
    try {
      withBlock({});
      writeFileSync(join(clientDir, 'wall.css'), '.app.panel { background-color: var(--bg); background-image: radial-gradient(#ffffff, transparent); }\n');
      const all = lookIssues(dir, { publicDir, tokensPath, clientCssDir: clientDir }).join('\n');
      expect(all).toContain('declares a wall ground peak of #303030, darker than a stop its wall ground CSS paints (#ffffff)');
      expect(all).not.toContain('declares a ground peak');
    } finally {
      rmSync(clientDir, { recursive: true, force: true });
    }
  });

  test('text that fails only the wall peak is caught', () => {
    withBlock({ '--on-bg-2': '#a0a0a0', '--wall-ground-peak': '#707070' }, [], stars('#707070', '.wall'));
    const all = issues();
    expect(all.some((m) => m.includes('--on-bg-2') && m.includes('on the wall ground peak #707070'))).toBe(true);
    expect(all.some((m) => m.includes('--on-bg-2') && m.includes('flat ground'))).toBe(false);
    expect(all.some((m) => m.includes('--on-bg-2') && m.includes('on the ground peak'))).toBe(false);
  });

  test('a peak darker than a colour stop of the ground CSS is named, with the stop it undercuts', () => {
    withBlock({}, [], stars('#808080'));
    expect(issues().join('\n')).toContain('declares a ground peak of #303030, darker than a stop its ground CSS paints (#808080)');
  });

  test('a stop is read as laid over the flat ground, through var() and relative colours', () => {
    withBlock({ '--glow': 'rgba(255,255,255,.5)' }, [], `:root[data-theme="g"] .app { background-color: var(--bg); background: radial-gradient(var(--glow), transparent); }\n`);
    expect(issues().join('\n')).toContain('darker than a stop its ground CSS paints (#888888)');
    withBlock({}, [], `:root[data-theme="g"] .app { background-color: var(--bg); background-image: linear-gradient(oklch(from var(--bg) calc(l + .5) c h), var(--bg)); }\n`);
    expect(issues().join('\n')).toContain('darker than a stop');
  });

  test('the portal\'s ground hook is a ground rule, whatever it paints on', () => {
    withBlock({}, [], `:root[data-theme="g"] [data-ground] { background-image: radial-gradient(circle, #808080 0 1px, transparent 2px); }\n`);
    expect(issues().join('\n')).toContain('darker than a stop its ground CSS paints (#808080)');
    withBlock({}, [], `:root[data-theme="g"] [data-ground] { background-image: radial-gradient(circle, rgba(255,255,255,.1) 0 1px, transparent 2px); }\n`);
    expect(issues()).toEqual([]);
  });

  test('a stop on another look\'s ground rule, or on something that is not the ground, is not counted', () => {
    withBlock({}, [], `:root[data-theme="g"] .card { background-color: #fff; background-image: linear-gradient(#fff, #eee); }\n`);
    expect(issues()).toEqual([]);
  });

  test('on-ground text under 4.5:1 on the flat ground is named', () => {
    withBlock({ '--on-bg': '#404040' });
    expect(issues().join('\n')).toContain('--on-bg at 1.');
    expect(issues().join('\n')).toContain('on the flat ground #101010, under 4.5:1');
  });

  test('text that passes the flat ground but fails the peak is caught', () => {
    withBlock({ '--on-bg-2': '#808080', '--ground-peak': '#707070' }, [], stars('#707070'));
    const all = issues();
    expect(all.some((m) => m.includes('--on-bg-2') && m.includes('on the ground peak #707070'))).toBe(true);
    expect(all.some((m) => m.includes('--on-bg-2') && m.includes('flat ground'))).toBe(false);
  });

  test('a setting marked large-text-only needs 3:1 only', () => {
    const values = new Map([['--bg', '#101010'], ['--bg-2', '#0a0a0a'], ['--ground-peak', '#303030'], ['--wall-ground-peak', '#303030'], ['--on-bg', '#808080']]);
    const css = { client: '', own: '' };
    const small = { name: '--on-bg', kind: 'ground', onGround: true } as const;
    expect(groundIssues('g', 'f', values, css, [small]).join()).toContain('under 4.5:1');
    expect(groundIssues('g', 'f', values, css, [{ ...small, largeTextOnly: true }])).toEqual([]);
    expect(groundIssues('g', 'f', new Map([...values, ['--on-bg', '#5a5a5a']]), css, [{ ...small, largeTextOnly: true }]).join()).toContain('under 3:1');
  });

  test('on-ground text under 4.5:1 on the scrim fill (--bg-2) is named; a large-text-only one needs 3:1', () => {
    const values = new Map([['--bg', '#101010'], ['--bg-2', '#303030'], ['--ground-peak', '#141414'], ['--wall-ground-peak', '#141414'], ['--on-bg', '#808080']]);
    const css = { client: '', own: '' };
    const small = { name: '--on-bg', kind: 'ground', onGround: true } as const;
    const found = groundIssues('g', 'f', values, css, [small]);
    expect(found).toEqual(['f: the look "g" has --on-bg at 3.34:1 on the scrim fill #303030, under 4.5:1.']);
    expect(groundIssues('g', 'f', values, css, [{ ...small, largeTextOnly: true }])).toEqual([]);
    expect(groundIssues('g', 'f', new Map([...values, ['--bg-2', '#707070']]), css, [{ ...small, largeTextOnly: true }]).join()).toContain('on the scrim fill #707070, under 3:1');
  });

  test('a look with no readable --bg-2 is named', () => {
    withBlock({ '--bg-2': 'nonsense' });
    expect(issues().join('\n')).toContain('--bg-2');
  });

  test('the client\'s own ground rules count, except those another theme scopes', () => {
    const clientDir = join(dir, '..', 'client-css-fixture');
    mkdirSync(clientDir, { recursive: true });
    try {
      const rule = (selector: string) => `${selector} { background-color: var(--bg); background-image: radial-gradient(#ffffff, transparent); }\n`;
      withBlock({});
      writeFileSync(join(clientDir, 'ground.css'), rule(':root[data-theme="christmas"] .app'));
      expect(lookIssues(dir, { publicDir, tokensPath, clientCssDir: clientDir })).toEqual([]);
      writeFileSync(join(clientDir, 'ground.css'), rule('.app'));
      expect(lookIssues(dir, { publicDir, tokensPath, clientCssDir: clientDir }).join('\n')).toContain('declares a ground peak of #303030, darker than a stop its ground CSS paints (#ffffff)');
    } finally {
      rmSync(clientDir, { recursive: true, force: true });
    }
  });

  test('a known failure that no longer happens is reported for removal', () => {
    const stale = 'looks/gone/tokens.css: a failure that was fixed.';
    expect(verifyLooks(LOOKS_DIR, [...KNOWN_GROUND_ISSUES, stale]).map((i) => i.message)).toEqual([`no longer happens, remove it from KNOWN_GROUND_ISSUES: ${stale}`]);
  });

  test('a stop the checker cannot read is named, never skipped', () => {
    withBlock({}, [], `:root[data-theme="g"] .app { background-color: var(--bg); background-image: linear-gradient(var(--nowhere), transparent); }\n`);
    expect(issues().join('\n')).toContain('background-image uses a var() with no value');
  });
});
