/**
 * A look's accents for the wall (#262): one token per block and per dock door, none set by default;
 * a block's draws a bar along its top, a door's is its fill, and the words on it stay readable.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { WALL_DOCK } from '../client/src/wall/contract.ts';
import { WALL_BLOCK_IDS } from '../client/src/wall/home/blocks.ts';
import { contrast, over, parseColor, resolveVars, type Rgb } from '../server/look-ground.ts';
import { sharedTokens, themeTokens, tokensCss, tokenThemes } from './fixtures/christmas-looks.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const BLOCKS = WALL_BLOCK_IDS.map((id) => `--wall-accent-${id}`);
const DOORS = WALL_DOCK.map((door) => `--wall-door-accent-${door.id}`);
const ACCENTS = [...BLOCKS, ...DOORS];
const SHARED = sharedTokens();

type Theme = Map<string, string>;

function colour(theme: Theme, name: string): { rgb: Rgb; alpha: number } {
  const found = parseColor(resolveVars(`var(${name})`, new Map([...SHARED, ...theme])) ?? '');
  if (!found) throw new Error(`${name} is not a colour this check can read`);
  return found;
}

/** The least contrast of a ground ink on an accented door: flat for Pat's; for the rest, under the light at its top and the shade at its foot. */
function leastOnDoor(theme: Theme, accent: string, ink: string): number {
  const fill = colour(theme, accent).rgb;
  const painted = accent === '--wall-door-accent-pat' ? [fill] : ['--wall-speck-1', '--wall-shade-4'].map((layer) => over(colour(theme, layer), fill));
  return Math.min(...painted.map((ground) => contrast(colour(theme, ink).rgb, ground)));
}

const accentsOf = (theme: Theme) => [...theme].filter(([name]) => /^--wall-(door-)?accent-/.test(name));

describe('the wall accents', () => {
  test('the shared tokens hold one per block and per dock door, each not set', () => {
    const declared = accentsOf(SHARED);
    expect(declared.map(([name]) => name).sort()).toEqual([...ACCENTS].sort());
    for (const [name, value] of declared) expect(value, name).toBe('initial');
  });

  test('each block and door reads its own, and falls back to what it draws without', () => {
    const css = read('client/src/wall/wall.css') + read('client/src/wall/wall-pat.css');
    for (const id of WALL_BLOCK_IDS) expect(css, id).toMatch(new RegExp(`\\n\\.wall-${id} \\{[^}]*--block-accent: var\\(--wall-accent-${id}\\);`));
    for (const { id } of WALL_DOCK.filter((door) => door.id !== 'pat')) expect(css, id).toContain(`.wall-door[data-wall-door="${id}"] { --door-accent: var(--wall-door-accent-${id}); }`);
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
        expect(colour(theme, name).alpha, `${id} ${name} is see-through`).toBe(1);
        for (const ink of ['--on-bg', '--on-bg-2']) expect(leastOnDoor(theme, name, ink), `${id} ${name} ${ink}`).toBeGreaterThanOrEqual(4.5);
        expect(leastOnDoor(theme, name, '--on-accent'), `${id} ${name} icon`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
