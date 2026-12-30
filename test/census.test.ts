import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CENSUSES, countArtOutsideLooks, countFontFaces, countLookPhrases, countRawRadius, countTypedPageWords, countRawShadow, countSmallPortalInputs, judgeCensus, runCensus } from '../tools/census.ts';

const ZEROS = Object.fromEntries(CENSUSES.map((c) => [c.name, 0]));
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
  test('a custom property set to a face stack counts', () => {
    expect(countFontFaces("a{--display: 'Iowan Old Style', serif}")).toBe(1);
    expect(countFontFaces('a{--x: Georgia, serif}')).toBe(1);
    expect(countFontFaces('a{--body: Arial}')).toBe(1);
  });
  test('a custom property reading a look setting, a length or a colour does not', () => {
    expect(countFontFaces('a{--wall-face: var(--body)} b{--body: var(--x, Arial)} c{--gap: 12px; --ink: #000; --body: inherit}')).toBe(0);
  });
  test('measures a folder', () => {
    const { root, baselinePath } = fixture('a{font-family: Arial} b{font-family: Georgia}', { ...ZEROS, 'font-faces': 2 });
    expect(runCensus(root, baselinePath).failures).toEqual([]);
  });
});

describe('no face named in client code', () => {
  test('no face from any look token block appears in client source, comments included', () => {
    const faces = new Set<string>();
    const blocks = [join(ROOT, 'design', 'tokens.css'), ...readdirSync(join(ROOT, 'design', 'looks')).map((d) => join(ROOT, 'design', 'looks', d, 'tokens.css')).filter((f) => existsSync(f))];
    for (const f of blocks) {
      for (const m of readFileSync(f, 'utf8').matchAll(/^\s*--(?:display|body|mono|scripture|hand):\s*([^;]+);/gm)) {
        for (const part of m[1]!.split(',')) {
          const face = part.trim().replace(/^['"]|['"]$/g, '');
          if (face && !/^(serif|sans-serif|monospace|cursive|system-ui|ui-monospace)$/.test(face)) faces.add(face);
        }
      }
    }
    expect(faces.size).toBeGreaterThan(5);
    const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.(css|tsx?)$/.test(e.name) ? [join(dir, e.name)] : []));
    const hits: string[] = [];
    for (const file of walk(join(ROOT, 'client', 'src'))) {
      const text = readFileSync(file, 'utf8');
      for (const face of faces) if (text.includes(face)) hits.push(`${file}: ${face}`);
    }
    expect(hits).toEqual([]);
  });
});

describe('the wall type rule', () => {
  test('lists every season block of design/tokens.css, so none loses the Pi-safe stack', () => {
    const css = readFileSync(join(ROOT, 'design', 'tokens.css'), 'utf8');
    const rule = css.slice(css.indexOf("THE WALL'S TYPE"));
    const words = [...css.slice(0, css.indexOf("THE WALL'S TYPE")).matchAll(/^:root\[data-theme="([^"]+)"\]/gm)].map((m) => m[1]!);
    expect(words.length).toBeGreaterThan(3);
    for (const w of words) expect(rule, w).toContain(`:root[data-theme="${w}"]`);
  });
});

describe('raw radius census', () => {
  test('planted raw values count, shorthand and longhand', () => {
    expect(countRawRadius('a{border-radius: 8px} b{border-top-left-radius: 4px} c{border-radius: 4px 0}')).toBe(3);
  });
  test('a look setting, zero, inherit and a comment do not', () => {
    expect(countRawRadius('a{border-radius: var(--radius)} b{border-radius: calc(var(--radius) - 2px)} c{border-radius: 0} d{border-radius: inherit} e{border-radius: 0 0 0 0}')).toBe(0);
    expect(countRawRadius('/* a{border-radius: 8px} */ a{color: red}')).toBe(0);
  });
});

describe('raw shadow census', () => {
  test('a planted raw shadow counts', () => {
    expect(countRawShadow('a{box-shadow: 0 1px 2px red} b{box-shadow: inset 0 0 0 2px #000, 0 2px 4px #000}')).toBe(2);
  });
  test('a look setting, none, inherit and a comment do not', () => {
    expect(countRawShadow('a{box-shadow: var(--shadow)} b{box-shadow: none} c{box-shadow: inherit} d{box-shadow: 0 0 0 1px var(--line)}')).toBe(0);
    expect(countRawShadow('/* a{box-shadow: 0 1px red} */ a{color: red}')).toBe(0);
  });
});

describe('art outside looks census', () => {
  test('a planted url() counts', () => {
    expect(countArtOutsideLooks("a{background-image: url('/map/parchment.webp')} b{background: url(x.png) center}")).toBe(2);
  });
  test('a data URI, a fragment and a comment do not', () => {
    expect(countArtOutsideLooks("a{background: url('data:image/svg+xml;utf8,<svg/>')} b{filter: url(#f)} /* c{background: url(x.png)} */")).toBe(0);
  });
});

describe('small portal inputs census', () => {
  test('a planted small input, select and textarea count', () => {
    expect(countSmallPortalInputs('input{font-size: 14px} .a select{font-size: 12px} .b textarea{font: 13px/1.2 sans-serif}')).toBe(3);
    expect(countSmallPortalInputs('.a input, .a select{font-size: 0.75rem}')).toBe(2);
  });
  test('16 px or more, a non-input selector, a non-fixed size and a comment do not', () => {
    expect(countSmallPortalInputs('input{font-size: 16px} select{font-size: 1rem} textarea{font-size: var(--x)} input{font-size: inherit}')).toBe(0);
    expect(countSmallPortalInputs('.input{font-size: 12px} .a input .b{font-size: 12px} button{font-size: 12px}')).toBe(0);
    expect(countSmallPortalInputs('/* input{font-size: 12px} */ a{color: red}')).toBe(0);
  });
  test('a wall-only selector or file does not', () => {
    expect(countSmallPortalInputs('.panel input{font-size: 12px} .wall .x select{font-size: 12px}')).toBe(0);
    expect(countSmallPortalInputs('input{font-size: 12px}', '/repo/client/src/wall/note/n.css')).toBe(0);
  });
});

describe('look-phrases census', () => {
  test('a planted phrase in a string and a template counts', () => {
    expect(countLookPhrases("const a = \"She's mine\"; const b = `She will carry ${x}`;")).toBe(2);
  });
  test('a phrase split across JSX elements counts', () => {
    expect(countLookPhrases('const a = <p>You can <b>visit</b> her whenever</p>;')).toBe(1);
    expect(countLookPhrases('const a = <p>And her <i>name</i>?</p>;')).toBe(1);
  });
  test('case and a curly apostrophe do not hide a phrase', () => {
    expect(countLookPhrases("const a = 'HER NAME'; const b = 'She’s Mine';")).toBe(2);
  });
  test('a skin lookup and a comment do not', () => {
    expect(countLookPhrases("const a = word('her name'); // she's mine\n/* visit her */")).toBe(0);
  });
  test("an Owlery phrase in a string, a template piece or JSX text counts", () => {
    expect(countLookPhrases("const a = 'Break the seal';")).toBe(1);
    expect(countLookPhrases('const a = `The parchment is full — ${x}`;')).toBe(1);
    expect(countLookPhrases('const a = <p>It settles into your <b>keepsake chest</b>.</p>;')).toBe(1);
    expect(countLookPhrases('const a = <p>The treat jar is full</p>;')).toBe(1);
    expect(countLookPhrases("const a = <b>{busy ? 'Preening…' : 'Preen'}</b>;")).toBe(2);
    expect(countLookPhrases('const a = `your ${w} could not be preened`;')).toBe(1);
  });
  test('the same Owlery phrase in a comment or a skin key does not', () => {
    expect(countLookPhrases("const a = word('keepsake chest'); // break the seal\n/* the treat jar */")).toBe(0);
  });
  test('each perch line written back as a literal counts (#249)', () => {
    for (const source of [
      "const a = `Open ${x}; ${w ? 'something waits' : ''}`;",
      "const a = `Open ${x}; ${w ? '' : 'all is well'}`;",
      "const a = `1 ${word('letter')} waits in ${word('theOwlery')}`;",
      "const a = `${n} ${word('letters')} wait in ${word('theOwlery')}`;",
    ]) expect(countLookPhrases(source)).toBe(1);
    expect(countLookPhrases('const a = <p>Nothing waits. All is well.</p>;')).toBe(2);
    expect(countLookPhrases("const a = perchWords('perchEmpty', n); // nothing waits")).toBe(0);
  });
  test('it stands at 0 with no owner, so any new owl-flavoured literal fails verify-custom (#104)', () => {
    const baseline = JSON.parse(readFileSync(join(ROOT, 'tools', 'census-baseline.json'), 'utf8')) as Record<string, number>;
    expect(baseline['look-phrases']).toBe(0);
    expect(CENSUSES.find((c) => c.name === 'look-phrases')!.owner).toMatch(/^none\b/);
    const report = judgeCensus([{ name: 'look-phrases', owner: 'none', count: countLookPhrases("const a = 'Break the seal ❧';") }], baseline);
    expect(report.failures.some((f) => f.includes('"look-phrases" is 1, above its baseline 0'))).toBe(true);
  });
  test("the owl's care-state ids are not Owlery copy", () => {
    expect(countLookPhrases("type S = 'hungry' | 'ruffled' | 'hungry ruffled'; const p = '/api/m/owlery/owl/preen';")).toBe(0);
  });
});

describe('census baseline', () => {
  const m = (count: number) => [{ name: 'x', owner: '#9', count }];
  test('above baseline fails', () => {
    const r = judgeCensus(m(3), { x: 2 });
    expect(r.failures.length).toBe(1);
    expect(r.failures[0]).toContain('above its baseline 2');
  });
  test('below baseline warns without failing', () => {
    const r = judgeCensus(m(1), { x: 2 });
    expect(r.failures).toEqual([]);
    expect(r.warnings[0]).toContain('lower the baseline to 1');
  });
  test('at baseline is quiet', () => {
    const r = judgeCensus(m(2), { x: 2 });
    expect(r.failures).toEqual([]);
    expect(r.warnings).toEqual([]);
  });
  test('missing baseline fails', () => {
    expect(judgeCensus(m(0), {}).failures[0]).toContain('no baseline');
    const { root, baselinePath } = fixture('a{color:red}');
    expect(runCensus(root, baselinePath).failures[0]).toContain('font-faces');
  });
  test('a baseline that is not JSON fails', () => {
    const { root, baselinePath } = fixture('a{color:red}');
    writeFileSync(baselinePath, '{ nope');
    expect(runCensus(root, baselinePath).failures[0]).toContain('not valid JSON');
  });
  test('unknown census name fails', () => {
    expect(judgeCensus(m(0), { x: 0, ghost: 0 }).failures[0]).toContain('unknown census "ghost"');
  });
  test('every line prints count and owner', () => {
    const r = judgeCensus(m(0), { x: 0 });
    expect(r.lines[0]).toContain('owner #9');
  });
});

test('every census is listed in the rules page table', () => {
  const doc = readFileSync(join(ROOT, 'docs', 'UX-RULES.md'), 'utf8');
  for (const c of CENSUSES) expect(doc).toContain(`| \`${c.name}\` |`);
});

test('the real repo is at or below baseline', () => {
  const r = runCensus(ROOT);
  expect(r.failures).toEqual([]);
  expect(r.lines.length).toBe(CENSUSES.length);
});

describe('wall-settings-typed-words (#51)', () => {
  test('counts JSX text and plain label attributes, not skin reads', () => {
    expect(countTypedPageWords("const a = <p aria-label=\"Faces\">Reading the note.</p>;")).toBe(2);
    expect(countTypedPageWords("const a = <p aria-label={word('wallLabelFaces')}>{word('wallReadingNote')}</p>;")).toBe(0);
    expect(countTypedPageWords('const a = <b>{n}</b>;')).toBe(0);
  });
});
