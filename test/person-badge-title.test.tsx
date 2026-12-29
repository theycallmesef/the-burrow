import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createUser, updateUser } from '../server/auth.ts';
import { openDb } from '../server/db.ts';
import { collectExport, writeExport } from '../server/export.ts';
import { loadLooks, lookIssues, LOOKS_DIR } from '../server/looks.ts';
import { allMigrations } from '../server/modules/index.ts';
import { restore } from '../server/restore-drill.ts';
import { GROUND_PEAK_NAMES, LOOK_SETTING_NAMES } from '../shared/look-settings.ts';
import { setBadges } from '../client/src/badges.ts';
import { Avatar, PersonGlyph } from '../client/src/ui.tsx';
import { roleBlock } from './fixtures/type-roles.ts';
import { verifyFamilyJson } from '../tools/verify-custom.ts';

const cleanups: (() => void)[] = [];
afterEach(() => { setBadges(null); for (const c of cleanups.splice(0)) c(); });
function scratch(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const html = (node: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(node);

describe('PersonGlyph', () => {
  test('an emoji draws as today, hidden from readers', () => {
    expect(html(createElement(PersonGlyph, { glyph: '🧭' }))).toBe('<span aria-hidden="true">🧭</span>');
    expect(html(createElement(Avatar, { glyph: '🧭' }))).toContain('🧭');
  });
  test('a badge the look ships draws its picture with its label', () => {
    setBadges({ clone: 'Trooper helmet' });
    const out = html(createElement(PersonGlyph, { glyph: 'badge:clone' }));
    expect(out).toContain('src="/look/badges/clone.svg"');
    expect(out).toContain('alt="Trooper helmet"');
    expect(out).not.toContain('badge:clone');
  });
  test('a badge the look lacks draws the neutral default mark, still labelled', () => {
    setBadges({ clone: 'Trooper helmet' });
    const out = html(createElement(PersonGlyph, { glyph: 'badge:nope' }));
    expect(out).toContain('data-badge-default');
    expect(out).toContain('aria-label="Badge"');
    expect(out).not.toContain('badge:nope');
  });
  test('Avatar wears a badge too', () => {
    setBadges({ clone: 'Trooper helmet' });
    expect(html(createElement(Avatar, { glyph: 'badge:clone' }))).toContain('alt="Trooper helmet"');
  });
});

describe('the starwars pack badges', () => {
  const look = () => loadLooks(LOOKS_DIR).get('starwars')!;
  test('it ships about eight, each with a label, and verify-custom finds nothing wrong', () => {
    const ids = Object.keys(look().badges);
    expect(ids.length).toBeGreaterThanOrEqual(8);
    expect(ids).toContain('helper-droid');
    expect(ids.every((id) => look().art.has(`/look/badges/${id}.svg`))).toBe(true);
    expect(lookIssues(LOOKS_DIR).filter((m) => m.includes('badge'))).toEqual([]);
  });
  test('the base look ships none, so any badge falls back', () => {
    expect(loadLooks(LOOKS_DIR).get('base')!.badges).toEqual({});
  });
});

describe('verify-custom checks a pack\'s badges', () => {
  function pack(files: Record<string, string>): string[] {
    const dir = scratch('burrow-badge-looks-');
    const pub = scratch('burrow-badge-public-');
    const tokens = join(pub, 'tokens.css');
    writeFileSync(tokens, `:root[data-theme="base"] {\n${LOOK_SETTING_NAMES.map((name) => `  ${name}: ${name === '--bg' ? '#101010' : GROUND_PEAK_NAMES.includes(name) ? '#303030' : name.startsWith('--on-') ? '#fff' : '#000'};`).join('\n')}${roleBlock()}\n}\n`);
    for (const [path, text] of Object.entries({ 'base/look.json': '{"title":"B"}', 'p/look.json': '{"title":"P"}', ...files })) {
      const file = join(dir, path);
      mkdirSync(join(file, '..'), { recursive: true });
      writeFileSync(file, text);
    }
    return lookIssues(dir, { publicDir: pub, tokensPath: tokens, clientCssDir: join(dir, 'no-client-css') });
  }
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="3"/></svg>';
  test('a sound badge passes', () => {
    expect(pack({ 'p/badges.json': '{"ok":"Okay"}', 'p/art/look/badges/ok.svg': SVG })).toEqual([]);
  });
  test('a picture without a label, and a label without a picture, are refused', () => {
    expect(pack({ 'p/badges.json': '{"a":"A"}', 'p/art/look/badges/b.svg': SVG }).join('\n')).toMatch(/"a" has no art[\s\S]*b\.svg: needs a label/);
  });
  test('an empty label, a bad id, a missing viewBox and a script are refused', () => {
    expect(pack({ 'p/badges.json': '{"ok":" "}', 'p/art/look/badges/ok.svg': SVG }).join('\n')).toMatch(/non-empty label/);
    expect(pack({ 'p/badges.json': '{"Bad Id":"x"}' }).join('\n')).toMatch(/not a badge id/);
    expect(pack({ 'p/badges.json': '{"ok":"Okay"}', 'p/art/look/badges/ok.svg': '<svg><circle/></svg>' }).join('\n')).toMatch(/viewBox/);
    // The root's own viewBox counts, not one on an <svg> inside it.
    expect(pack({ 'p/badges.json': '{"ok":"Okay"}', 'p/art/look/badges/ok.svg': `<svg>${SVG}</svg>` }).join('\n')).toMatch(/viewBox/);
    expect(pack({ 'p/badges.json': '{"ok":"Okay"}', 'p/art/look/badges/ok.svg': SVG.replace('<circle', '<script>x</script><circle') }).join('\n')).toMatch(/may not/);
  });
});

describe('titles and badge glyphs on a person', () => {
  function db() {
    const d = openDb(join(scratch('burrow-title-'), 'db.sqlite'), allMigrations());
    cleanups.push(() => d.close());
    return d;
  }
  const base = { name: 'Rey Pilot', username: 'rey', role: 'member' as const, auth_kind: 'password' as const, glyph: 'badge:pilot' };

  test('a title is trimmed, optional and stored; no title is null', () => {
    const d = db();
    expect(createUser(d, { ...base, title: '  Commander ' }).title).toBe('Commander');
    expect(createUser(d, { ...base, name: 'No Title', username: 'nt' }).title).toBeNull();
  });
  test('a bad title or badge glyph is refused, on create and on edit', () => {
    const d = db();
    expect(() => createUser(d, { ...base, title: 'a\nb' })).toThrow(/one line/);
    expect(() => createUser(d, { ...base, title: 'x'.repeat(40) })).toThrow(/at most/);
    expect(() => createUser(d, { ...base, glyph: 'badge:Not Ok' })).toThrow(/badge/);
    const p = createUser(d, base);
    expect(() => updateUser(d, p.id, { title: 5 as unknown as string })).toThrow(/text/);
    expect(updateUser(d, p.id, { title: 'Bounty Hunter' }).user.title).toBe('Bounty Hunter');
    expect(updateUser(d, p.id, { title: '' }).user.title).toBeNull();
  });
  test('the title and a badge glyph survive export and restore', () => {
    const d = db();
    createUser(d, { ...base, title: 'Commander' });
    const people = collectExport(d).find((f) => f.path === 'people.md')!.content!;
    expect(people).toContain('<!-- title: "Commander" -->');
    expect(people).toContain('<!-- glyph: "badge:pilot" -->');
    const out = scratch('burrow-title-export-');
    writeExport(d, out);
    const target = join(scratch('burrow-title-restore-'), 'restored.sqlite');
    restore(out, target);
    const back = openDb(target, allMigrations());
    try {
      expect(back.query('SELECT glyph, title FROM users WHERE username = ?').get('rey')).toEqual({ glyph: 'badge:pilot', title: 'Commander' });
    } finally {
      back.close();
    }
  });
});

describe('the family roster file', () => {
  function roster(member: Record<string, unknown>): string[] {
    const dir = scratch('burrow-family-');
    const file = join(dir, 'family.json');
    writeFileSync(file, JSON.stringify({ houseName: 'H', dailyTitle: 'D', coinName: 'C', members: [{ name: 'A', username: 'a', role: 'admin', glyph: '🧭', ...member }] }));
    return verifyFamilyJson(file).map((i) => i.message);
  }
  test('a badge glyph and a title are accepted', () => {
    expect(roster({ glyph: 'badge:t-visor', title: 'Commander' })).toEqual([]);
  });
  test('a malformed badge, or a bad title, is rejected', () => {
    expect(roster({ glyph: 'badge:No Way' }).join()).toMatch(/badge/);
    expect(roster({ title: 7 }).join()).toMatch(/title/);
    expect(roster({ title: 'a\nb' }).join()).toMatch(/one line/);
    expect(roster({ title: 'x'.repeat(40) }).join()).toMatch(/at most/);
    expect(roster({ title: null })).toEqual([]);
  });
});

describe('seeding reads the title', () => {
  test('readFamilyConfig carries a title and a badge glyph; a member without one has none', async () => {
    const { readFamilyConfig } = await import('../server/seed.ts');
    const dir = scratch('burrow-seed-title-');
    const file = join(dir, 'family.json');
    writeFileSync(file, JSON.stringify({ members: [
      { name: 'A', username: 'a', role: 'admin', glyph: 'badge:clone', title: ' Commander ' },
      { name: 'B', username: 'b', role: 'member', glyph: '🌿' },
      { name: 'C', username: 'c', role: 'member', glyph: '🌿', title: '   ' },
    ] }));
    const [a, b, c] = readFamilyConfig(file).members;
    expect(a).toMatchObject({ glyph: 'badge:clone', title: 'Commander' });
    expect('title' in b!).toBe(false);
    expect('title' in c!).toBe(false);
  });
});

describe('a title on the wall', () => {
  test('the home tasks block draws it under the name; a person without one is as before', async () => {
    const { TasksBlock } = await import('../client/src/wall/home/TasksBlock.tsx');
    const board = (titled: boolean) => ({
      day: '2026-11-21', current_part: 'afternoon' as const,
      lists: [
        { id: 'a', name: 'Maya', glyph: 'badge:clone', ...(titled ? { title: 'Commander' } : {}), items: [] },
        { id: 'b', name: 'Nora', glyph: '🌿', items: [] },
      ],
    });
    const withTitle = html(createElement(TasksBlock, { board: board(true), onRing: () => {} }));
    expect(withTitle).toContain('<span class="wall-person-title">Commander</span>');
    expect(withTitle.match(/wall-person-title/g)).toHaveLength(1);
    expect(withTitle).not.toContain('badge:clone');
    expect(html(createElement(TasksBlock, { board: board(false), onRing: () => {} }))).not.toContain('wall-person-title');
  });
  test('the wall title is at least 20px and never wraps', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(join(import.meta.dir, '..', 'client/src/wall/wall.css'), 'utf8');
    const rule = css.match(/\.wall-person-title \{([^}]*)\}/)![1]!;
    expect(Number(rule.match(/font-size: (\d+)px/)![1])).toBeGreaterThanOrEqual(20);
    expect(rule).toContain('white-space: nowrap');
  });
});

describe('the badge art is served', () => {
  test('/look/badges/<id>.svg answers from the pack as an svg; a badge the pack lacks is not served', async () => {
    const { staticFile } = await import('../server/app.ts');
    const art = loadLooks(LOOKS_DIR).get('starwars')!.art;
    const dist = scratch('burrow-badge-dist-');
    writeFileSync(join(dist, 'index.html'), '<!doctype html>');
    const ok = staticFile('/look/badges/clone.svg', dist, () => 'starwars', (p) => art.get(p));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toContain('svg');
    expect(await ok.text()).toContain('<svg');
    expect(staticFile('/look/badges/nope.svg', dist, () => 'starwars', (p) => art.get(p)).headers.get('content-type')).not.toContain('svg');
  });
});
