/**
 * A look's accents for the wall (#262): one token per block and per dock door, none set by default;
 * a block's draws a bar along its top, a door's is its ground, and the words on it stay readable.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { WALL_DOCK } from '../client/src/wall/contract.ts';
import { WALL_BLOCK_IDS } from '../client/src/wall/home/blocks.ts';
import { themeTokens, tokensCss, tokenThemes } from './fixtures/christmas-looks.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const BLOCKS = WALL_BLOCK_IDS.map((id) => `--wall-accent-${id}`);
const DOORS = WALL_DOCK.map((door) => `--wall-door-accent-${door.id}`);
const ACCENTS = [...BLOCKS, ...DOORS];
const SHARED = read('design/tokens.css');

type Rgb = [number, number, number];
type Theme = Map<string, string>;

/** A token's colour in a theme, following var() and the shared :root values. */
function colour(theme: Theme, name: string): { rgb: Rgb; alpha: number } {
  const value = theme.get(name) ?? SHARED.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1]?.trim() ?? '';
  const other = value.match(/^var\((--[\w-]+)\)$/)?.[1];
  if (other) return colour(theme, other);
  if (/^#[0-9a-f]{6}$/i.test(value)) return { rgb: [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as Rgb, alpha: 1 };
  const rgba = value.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/);
  if (!rgba) throw new Error(`${name} is not a colour this check can read: "${value}"`);
  return { rgb: [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])], alpha: Number(rgba[4]) };
}

const luminance = (rgb: Rgb) => rgb
  .map((v) => v / 255)
  .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** The least contrast of a ground ink on a door: its accent under the light at its top and the shade at its foot. */
function leastOnDoor(theme: Theme, accent: string, ink: string): number {
  const ground = colour(theme, accent).rgb;
  return Math.min(...['--wall-speck-1', '--wall-shade-4'].map((name) => {
    const over = colour(theme, name);
    return contrast(colour(theme, ink).rgb, ground.map((v, i) => over.rgb[i]! * over.alpha + v * (1 - over.alpha)) as Rgb);
  }));
}

const accentsOf = (theme: Theme) => [...theme].filter(([name]) => /^--wall-(door-)?accent-/.test(name));

describe('the wall accents', () => {
  test('the shared tokens hold one per block and per dock door, each not set', () => {
    const declared = [...SHARED.matchAll(/(--wall-(?:door-)?accent-[\w-]+):\s*([^;]+);/g)];
    expect(declared.map((m) => m[1]!).sort()).toEqual([...ACCENTS].sort());
    for (const [, name, value] of declared) expect(value, name).toBe('initial');
  });

  test('the wall reads every one, and falls back to what it draws without', () => {
    const css = read('client/src/wall/wall.css') + read('client/src/wall/wall-pat.css');
    for (const name of ACCENTS) expect(css, name).toMatch(new RegExp(`var\\(${name}[,)]`));
    expect(css).toContain('background: var(--block-accent, none)');
    expect(css).toContain('var(--door-accent, var(--bg-2))');
    expect(css).toContain('var(--wall-door-accent-pat, transparent)');
  });

  test('the look guide lists every one', () => {
    const guide = read('docs/ADD-A-LOOK.md');
    for (const name of ACCENTS) expect(guide, name).toContain(`\`${name}\``);
  });

  test('the default look sets none; Star Wars sets clone blue on Tasks and the FAMILY door alone', () => {
    expect(accentsOf(themeTokens('base'))).toEqual([]);
    expect(accentsOf(themeTokens('starwars'))).toEqual([
      ['--wall-accent-tasks', 'var(--accent-2)'],
      ['--wall-door-accent-family', 'var(--accent-2)'],
    ]);
  });

  test('every accent a look sets is a real one, and a door in it keeps its words at 4.5:1 and its icon at 3:1', () => {
    const tokens = tokensCss();
    for (const id of tokenThemes(tokens)) {
      const theme = themeTokens(id, tokens);
      for (const [name] of accentsOf(theme)) {
        expect(ACCENTS, `${id} ${name}`).toContain(name);
        if (!DOORS.includes(name)) continue;
        for (const ink of ['--on-bg', '--on-bg-2']) expect(leastOnDoor(theme, name, ink), `${id} ${name} ${ink}`).toBeGreaterThanOrEqual(4.5);
        expect(leastOnDoor(theme, name, '--on-accent'), `${id} ${name} icon`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
