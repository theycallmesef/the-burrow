import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CENSUSES, countFontFaces, judgeCensus, runCensus } from '../tools/census.ts';

const ROOT = join(import.meta.dir, '..');
const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

/** A throwaway repo root with one client stylesheet and an optional baseline. */
function fixture(css: string, baseline?: unknown) {
  const root = mkdtempSync(join(tmpdir(), 'census-'));
  dirs.push(root);
  mkdirSync(join(root, 'client', 'src'), { recursive: true });
  writeFileSync(join(root, 'client', 'src', 'a.css'), css);
  const baselinePath = join(root, 'baseline.json');
  if (baseline !== undefined) writeFileSync(baselinePath, JSON.stringify(baseline));
  return { root, baselinePath };
}

describe('font-face census', () => {
  test('a planted face name counts', () => {
    expect(countFontFaces('a{font-family: Georgia, serif}')).toBe(1);
    expect(countFontFaces("a{font-family: 'Comic Sans MS'}")).toBe(1);
    expect(countFontFaces('a{font: 12px Arial}')).toBe(1);
  });
  test('a look setting, inherit and a comment do not', () => {
    expect(countFontFaces('a{font-family: var(--body)} b{font-family: var(--x, Arial)} c{font: 12px var(--display)}')).toBe(0);
    expect(countFontFaces('a{font-family: inherit} b{font: inherit}')).toBe(0);
    expect(countFontFaces('/* a{font-family: Arial} */ a{color: red}')).toBe(0);
  });
  test('a face named beside a look setting still counts', () => {
    expect(countFontFaces('b{font-family: var(--x), Arial}')).toBe(1);
  });
  test('a shorthand with a look setting is not miscounted for style words', () => {
    expect(countFontFaces('a{font: italic 600 50px/1.05 var(--display)}')).toBe(0);
  });
  test('measures a folder', () => {
    const { root, baselinePath } = fixture('a{font-family: Arial} b{font-family: Georgia}', { 'font-faces': 2 });
    expect(runCensus(root, baselinePath).failures).toEqual([]);
  });
});

describe('census baseline', () => {
  const owners = { x: '#9' };
  test('above baseline fails', () => {
    const r = judgeCensus({ x: 3 }, owners, { x: 2 });
    expect(r.failures.length).toBe(1);
    expect(r.failures[0]).toContain('above its baseline 2');
  });
  test('below baseline warns without failing', () => {
    const r = judgeCensus({ x: 1 }, owners, { x: 2 });
    expect(r.failures).toEqual([]);
    expect(r.warnings[0]).toContain('lower the baseline to 1');
  });
  test('at baseline is quiet', () => {
    const r = judgeCensus({ x: 2 }, owners, { x: 2 });
    expect(r.failures).toEqual([]);
    expect(r.warnings).toEqual([]);
  });
  test('missing baseline fails', () => {
    expect(judgeCensus({ x: 0 }, owners, {}).failures[0]).toContain('no baseline');
    const { root, baselinePath } = fixture('a{color:red}');
    expect(runCensus(root, baselinePath).failures[0]).toContain('font-faces');
  });
  test('a baseline that is not JSON fails', () => {
    const { root, baselinePath } = fixture('a{color:red}');
    writeFileSync(baselinePath, '{ nope');
    expect(runCensus(root, baselinePath).failures[0]).toContain('not valid JSON');
  });
  test('unknown census name fails', () => {
    expect(judgeCensus({ x: 0 }, owners, { x: 0, ghost: 0 }).failures[0]).toContain('unknown census "ghost"');
  });
  test('every line prints count and owner', () => {
    const r = judgeCensus({ x: 0 }, owners, { x: 0 });
    expect(r.lines[0]).toContain('owner #9');
  });
});

test('the real repo is at or below baseline', () => {
  const r = runCensus(ROOT);
  expect(r.failures).toEqual([]);
  expect(r.lines.length).toBe(CENSUSES.length);
});
