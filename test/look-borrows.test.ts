/** What a look borrows from the default look (#230): the kit folder against its list, the borrow lines, and the contact sheet. */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { kitFiles } from '../client/src/wall/kit/kit.ts';
import { loadLooks, LOOKS_DIR } from '../server/looks.ts';
import { ICON_ROLE_NAMES } from '../shared/icon-roles.ts';
import { contactSheet, writeContactSheets } from '../tools/contact-sheet.tsx';
import { lookBorrowLines } from '../tools/look-borrows.ts';

const KIT_DIR = join(import.meta.dir, '..', 'client', 'public', 'wall', 'kit');
const OWN_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1 2h3"/></svg>';
const OWN_BED = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><path d="M5 6h7"/></svg>';
const dataUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
let dir: string;

function put(path: string, text: string): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

/** Two looks beside the default: `bare` ships nothing, `some` its own Home icon and surface-side bed picture. */
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'burrow-look-borrows-'));
  put('base/look.json', '{"title":"The Burrow"}');
  put('bare/look.json', '{"title":"Bare"}');
  put('some/look.json', '{"title":"Some <b>"}');
  put('some/art/look/icons/home.svg', OWN_ICON);
  put('some/art/wall/kit/task/bed.svg', OWN_BED);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('the wall\'s picture kit', () => {
  const listed = kitFiles();
  const onDisk = readdirSync(KIT_DIR, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile() && !file.name.startsWith('.'))
    .map((file) => join(file.parentPath, file.name).slice(KIT_DIR.length + 1));

  test('every picture on the list has its surface file, and its ground file when it has one', () => {
    expect(listed.filter((file) => !onDisk.includes(file))).toEqual([]);
  });

  test('every file in the folder is on the list, once', () => {
    expect(onDisk.filter((file) => !listed.includes(file))).toEqual([]);
    expect(new Set(listed).size).toBe(listed.length);
  });
});

describe('the borrow lines', () => {
  test('one line per look but the default, counting what it borrows', () => {
    const kit = kitFiles().length;
    const icons = ICON_ROLE_NAMES.length;
    expect(lookBorrowLines(dir)).toEqual([
      `look bare: borrows ${kit} of ${kit} kit pictures and ${icons} of ${icons} icons from the default look`,
      `look some: borrows ${kit - 1} of ${kit} kit pictures and ${icons - 1} of ${icons} icons from the default look`,
    ]);
  });

  test('verify-custom prints them, never as an issue', () => {
    const run = Bun.spawnSync([process.execPath, 'tools/verify-custom.ts', '--no-tsc'], { cwd: join(import.meta.dir, '..') });
    const printed = run.stdout.toString().split('\n');
    const lines = lookBorrowLines();
    expect(lines.length).toBeGreaterThan(0);
    expect(printed.filter((line) => lines.includes(line))).toEqual(lines);
    expect(run.stderr.toString()).not.toContain('borrows');
  }, 30_000);

  test('an icon file the checks refuse is still borrowed', () => {
    put('bare/art/look/icons/home.svg', OWN_ICON.replace('0 0 24 24', '0 0 32 32'));
    expect(lookBorrowLines(dir)[0]).toContain(`${ICON_ROLE_NAMES.length} of ${ICON_ROLE_NAMES.length} icons`);
  });
});

describe('the contact sheet', () => {
  const names = [...ICON_ROLE_NAMES, ...kitFiles()].sort();
  /** One ground's tiles: name → its markup. */
  const tiles = (html: string, ground: 'portal' | 'wall') => {
    const section = html.split(`data-sheet="${ground}"`)[1]!.split('</section>')[0]!;
    return new Map([...section.matchAll(/<figure[^>]*data-name="([^"]*)"[\s\S]*?<\/figure>/g)].map((m) => [m[1]!, m[0]] as const));
  };
  const sheet = (id: string) => contactSheet(loadLooks(dir).get(id)!, dir);

  test('shows every icon and kit picture on both grounds, and marks exactly the borrowed ones', () => {
    const html = sheet('some');
    for (const ground of ['portal', 'wall'] as const) {
      const shown = tiles(html, ground);
      expect([...shown.keys()].sort()).toEqual(names);
      expect([...shown].filter(([, tile]) => !tile.includes('>borrowed<')).map(([name]) => name).sort()).toEqual(['home', 'task/bed.svg']);
      expect(shown.get('home')).toContain(dataUri(OWN_ICON));
      expect(shown.get('task/bed.svg')).toContain(dataUri(OWN_BED));
      expect(shown.get('map')).toContain('<path');
      expect(shown.get('task/bed.ground.svg')).toContain(dataUri(readFileSync(join(KIT_DIR, 'task/bed.ground.svg'), 'utf8')));
    }
    expect(html).toContain('Some &lt;b&gt;');
  });

  test('the default look borrows nothing, and drawing one look leaves the next its own icons', () => {
    sheet('some');
    const html = sheet('base');
    expect(html).not.toContain('>borrowed<');
    expect(tiles(html, 'wall').get('home')).toContain('<path');
  });

  test('the page needs nothing beside it: no picture, font or style is fetched', () => {
    const html = contactSheet(loadLooks().get('starwars')!, LOOKS_DIR);
    expect(html).toContain('data-theme="starwars"');
    expect(html).toContain('data:font/woff2;base64,');
    expect(html.match(/(?:src="|url\((?:&quot;|["'])?)\/[^)"']{0,80}/g)).toBeNull();
    expect(html).not.toContain('<link');
  });

  test('a look\'s stylesheet cannot close the style element, in any case', () => {
    put('some/tokens.css', '/* </STYLE><script>x()</script> */');
    const html = sheet('some');
    expect(html.match(/<\/style/gi)).toHaveLength(1);
  });

  test('one page per look is written', () => {
    const out = join(dir, '.out');
    const files = writeContactSheets(out, dir);
    expect(files.map((file) => file.slice(out.length + 1))).toEqual(['bare.html', 'base.html', 'some.html']);
    expect(files.every((file) => existsSync(file))).toBe(true);
  });
});
