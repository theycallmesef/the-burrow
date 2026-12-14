/**
 * The census: counts of rule violations in client code that may only go down.
 * Each census has a name, an owner issue (the one that brings it to zero) and a
 * measure. Today's counts are committed in tools/census-baseline.json; a count
 * above its baseline fails, one below warns to lower the baseline.
 * CSS is parsed with lightningcss, never matched with regex.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { LOOK_PHRASES } from '../shared/skin.ts';
import { findSkinLiterals } from './skin-literals.ts';
import ts from 'typescript';
import { transform, type Declaration, type Selector, type TokenOrValue, type Visitor } from 'lightningcss';

export const BASELINE_PATH = resolve(import.meta.dir, 'census-baseline.json');

export interface Census {
  readonly name: string;
  /** The issue that brings the count to zero. */
  readonly owner: string;
  readonly measure: (clientDir: string) => number;
}

function filesWhere(dir: string, match: (name: string) => boolean, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) filesWhere(full, match, out);
    else if (entry.isFile() && match(entry.name)) out.push(full);
  }
  return out;
}

const cssFiles = (dir: string) => filesWhere(dir, (n) => n.endsWith('.css'));
const sourceFiles = (dir: string) => filesWhere(dir, (n) => /\.tsx?$/.test(n) && !n.endsWith('.d.ts'));

/** Parse `css` with lightningcss (errors recovered) and walk it with `visitor`. */
function parse(css: string, filename: string, visitor: Visitor<{}>): void {
  transform({ filename, code: Buffer.from(css), errorRecovery: true, visitor });
}

const KEYWORDS = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);

/** A family list that is only a CSS-wide keyword (`inherit`): it names no face. */
function isKeywordList(family: string[]): boolean {
  return family.length === 1 && KEYWORDS.has(family[0]!);
}

/** True when raw tokens name a face: a quoted string or an ident that is not a CSS-wide keyword. */
function namesAFace(tokens: TokenOrValue[]): boolean {
  return tokens.some((t) => t.type === 'token' && (t.value.type === 'string' || (t.value.type === 'ident' && !KEYWORDS.has(t.value.value))));
}

const GENERIC_FAMILIES = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'emoji', 'fangsong']);
const TYPE_ROLES = new Set(['--display', '--body', '--mono', '--scripture', '--hand']);

/** A custom property holds a face stack when it is a type role set to a face, or any value ending in a generic family (`serif`, `ui-monospace`, ...). A value that only reads `var()` is a look setting. */
function isFaceStack(name: string, tokens: TokenOrValue[]): boolean {
  if (tokens.some((t) => t.type === 'token' && t.value.type === 'ident' && GENERIC_FAMILIES.has(t.value.value))) return true;
  return TYPE_ROLES.has(name) && !readsASetting(tokens) && !isNoValue(tokens) && namesAFace(tokens);
}

/** One count per font-family value (a `font-family` or `font` declaration) or custom property holding a face stack, not per face: those that name a face instead of a look setting or `inherit`. */
export function countFontFaces(css: string, filename = 'x.css'): number {
  let count = 0;
  parse(css, filename, {
    Declaration(d) {
      if (d.property === 'font-family') {
        if (!isKeywordList(d.value)) count++;
      } else if (d.property === 'font') {
        if (!isKeywordList(d.value.family)) count++;
      } else if (d.property === 'custom') {
        if (isFaceStack(d.value.name, d.value.value)) count++;
      } else if (d.property === 'unparsed') {
        const id = d.value.propertyId.property;
        if (id !== 'font-family' && id !== 'font') return;
        const tokens = d.value.value;
        // In a `font` shorthand holding a var(), idents like `italic` are not faces: trust the look setting.
        if (id === 'font' && tokens.some((t) => t.type === 'var')) return;
        if (namesAFace(tokens)) count++;
      }
    },
  });
  return count;
}

/** True when any raw token is a `var()`: the value reads a look setting. */
function readsASetting(tokens: TokenOrValue[]): boolean {
  return tokens.some((t) => t.type === 'var' || (t.type === 'function' && readsASetting(t.value.arguments)));
}

/** A value that sets nothing of its own: a CSS-wide keyword or `none`. */
function isNoValue(tokens: TokenOrValue[]): boolean {
  return tokens.length === 1 && tokens[0]!.type === 'token' && tokens[0]!.value.type === 'ident' && (KEYWORDS.has(tokens[0]!.value.value) || tokens[0]!.value.value === 'none');
}

/** Run `visit` on each declaration of `css`; a parsed value is handed over as is, an unparsed one as its raw tokens. */
function eachDeclaration(css: string, filename: string, visit: (d: Declaration) => void): void {
  parse(css, filename, { Declaration: (d) => void visit(d) });
}

const RADIUS_PROPS = /^border(-(top|bottom|start|end)-(left|right|start|end))?-radius$/;

/** One count per border-radius declaration whose value is not a look setting (`var()`), `0` or a CSS-wide keyword. */
export function countRawRadius(css: string, filename = 'x.css'): number {
  let count = 0;
  eachDeclaration(css, filename, (d) => {
    if (d.property === 'unparsed') {
      if (RADIUS_PROPS.test(d.value.propertyId.property) && !readsASetting(d.value.value) && !isNoValue(d.value.value)) count++;
    } else if (RADIUS_PROPS.test(d.property) && !isZeroRadius(d.value)) count++;
  });
  return count;
}

/** A parsed radius value in which every dimension is zero (a longhand is `[h, v]`, the shorthand four such pairs). */
function isZeroRadius(value: unknown): boolean {
  if (Array.isArray(value)) return value.every(isZeroRadius);
  if (value === null || typeof value !== 'object') return false;
  const v = value as { type?: string; value?: unknown };
  if (v.type === 'dimension') return (v.value as { value: number }).value === 0;
  return Object.values(v).every(isZeroRadius);
}

/** One count per box-shadow declaration whose value is not a look setting, `none` or a CSS-wide keyword. */
export function countRawShadow(css: string, filename = 'x.css'): number {
  let count = 0;
  eachDeclaration(css, filename, (d) => {
    if (d.property === 'box-shadow') count += d.value.length > 0 ? 1 : 0;
    else if (d.property === 'unparsed' && d.value.propertyId.property === 'box-shadow') {
      if (!readsASetting(d.value.value) && !isNoValue(d.value.value)) count++;
    }
  });
  return count;
}

/** One count per `url(` that names a file: not a data URI, not a `#fragment` reference. */
export function countArtOutsideLooks(css: string, filename = 'x.css'): number {
  let count = 0;
  parse(css, filename, {
    Url(u) {
      if (!u.url.startsWith('data:') && !u.url.startsWith('#')) count++;
    },
  });
  return count;
}

const FORM_FIELDS = new Set(['input', 'select', 'textarea']);
const WALL_ROOTS = new Set(['panel', 'wall']);

/** True when the selector's last compound is an input, select or textarea and no part of it is under the wall root. */
function isPortalField(selector: Selector): boolean {
  if (selector.some((c) => c.type === 'class' && WALL_ROOTS.has(c.name))) return false;
  let last = selector.length;
  while (last > 0 && selector[last - 1]!.type !== 'combinator') last--;
  return selector.slice(last).some((c) => c.type === 'type' && FORM_FIELDS.has(c.name));
}

const PX_PER: Record<string, number> = { px: 1, rem: 16 };

/** The px size of a parsed length, or null when it is not a fixed length (em, %, keyword, var). */
function pxOf(len: unknown): number | null {
  const l = len as { type?: string; value?: { unit?: string; value?: number } } | undefined;
  if (l?.type !== 'dimension' || !l.value?.unit || PX_PER[l.value.unit] === undefined) return null;
  return l.value.value! * PX_PER[l.value.unit]!;
}

/** The px size a declaration gives to text, or null when it sets none or is not a fixed length. */
function fontSizePx(d: Declaration): number | null {
  if (d.property === 'font-size') return d.value.type === 'length' ? pxOf(d.value.value) : null;
  if (d.property === 'font') return d.value.size.type === 'length' ? pxOf(d.value.size.value) : null;
  return null;
}

/** One count per font-size (or `font` size) under 16 px declared on a portal input, select or textarea selector. */
export function countSmallPortalInputs(css: string, filename = 'x.css'): number {
  if (/client[\\/]src[\\/]wall[\\/]/.test(filename)) return 0;
  let count = 0;
  parse(css, filename, {
    Rule: {
      style(rule) {
        const fields = rule.value.selectors.filter(isPortalField).length;
        if (!fields) return;
        const { declarations = [], importantDeclarations = [] } = rule.value.declarations ?? {};
        for (const d of [...declarations, ...importantDeclarations]) {
          const px = fontSizePx(d);
          if (px !== null && px < 16) count += fields;
        }
      },
    },
  });
  return count;
}

/** One count per look phrase written in a string, template piece or JSX text (joined across elements); skin keys and comments do not count. */
export function countLookPhrases(source: string, filename = 'x.tsx'): number {
  return findSkinLiterals(filename, source, LOOK_PHRASES, { ignoreCase: true }).length;
}

const WORD_ATTRS = new Set(['aria-label', 'placeholder', 'title', 'alt']);

/**
 * Words a person reads that a wall-settings page types in itself (#51): JSX text with letters in
 * it, and a plain string handed to aria-label, placeholder, title or alt. A skin read
 * (`{word('x')}`) is an expression, so it does not count.
 */
export function countTypedPageWords(source: string, filename = 'x.tsx'): number {
  const file = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let count = 0;
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) && /[A-Za-z]{2}/.test(node.text)) count += 1;
    else if (ts.isJsxAttribute(node) && WORD_ATTRS.has(node.name.getText(file)) && node.initializer && ts.isStringLiteral(node.initializer) && /[A-Za-z]{2}/.test(node.initializer.text)) count += 1;
    ts.forEachChild(node, visit);
  };
  visit(file);
  return count;
}

const perCssFile = (count: (css: string, file: string) => number) => (clientDir: string) =>
  cssFiles(clientDir).reduce((n, f) => n + count(readFileSync(f, 'utf8'), f), 0);

export const CENSUSES: readonly Census[] = [
  {
    name: 'font-faces',
    owner: '#20',
    measure: perCssFile(countFontFaces),
  },
  { name: 'raw-radius', owner: 'none (fixed when a file is touched)', measure: perCssFile(countRawRadius) },
  { name: 'raw-shadow', owner: 'none (fixed when a file is touched)', measure: perCssFile(countRawShadow) },
  { name: 'art-outside-looks', owner: '#28', measure: perCssFile(countArtOutsideLooks) },
  { name: 'small-portal-inputs', owner: '#22', measure: perCssFile(countSmallPortalInputs) },
  {
    name: 'look-phrases',
    owner: '#24',
    measure: (clientDir) => sourceFiles(clientDir).reduce((n, f) => n + countLookPhrases(readFileSync(f, 'utf8'), f), 0),
  },
  {
    name: 'wall-settings-typed-words',
    owner: '#23',
    measure: (clientDir) => sourceFiles(join(clientDir, 'screens', 'wall-settings')).reduce((n, f) => n + countTypedPageWords(readFileSync(f, 'utf8'), f), 0),
  },
];

export type Baseline = Record<string, number>;

export interface CensusReport {
  lines: string[];
  warnings: string[];
  failures: string[];
}

export interface Measured {
  readonly name: string;
  readonly owner: string;
  readonly count: number;
}

/** Compare measured counts with a baseline. A census with no baseline, and a baseline entry with no census, both fail. */
export function judgeCensus(measured: readonly Measured[], baseline: Baseline): CensusReport {
  const report: CensusReport = { lines: [], warnings: [], failures: [] };
  for (const { name, owner, count } of measured) {
    const base = baseline[name];
    report.lines.push(`census ${name}: ${count} (baseline ${base ?? 'missing'}, owner ${owner})`);
    if (base === undefined) report.failures.push(`census "${name}" has no baseline in tools/census-baseline.json`);
    else if (count > base) report.failures.push(`census "${name}" is ${count}, above its baseline ${base}: remove the new violations (owner ${owner})`);
    else if (count < base) report.warnings.push(`census "${name}" is ${count}, below its baseline ${base}: lower the baseline to ${count}`);
  }
  const known = new Set(measured.map((m) => m.name));
  for (const name of Object.keys(baseline)) {
    if (!known.has(name)) report.failures.push(`baseline names unknown census "${name}"`);
  }
  return report;
}

/** The committed baseline: empty when the file is absent, null when it is not valid JSON. */
function readBaseline(path: string): Baseline | null {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Baseline;
  } catch {
    return null;
  }
}

/** Run every census over `<root>/client/src` against the baseline at `baselinePath`. */
export function runCensus(root: string, baselinePath = BASELINE_PATH): CensusReport {
  const clientDir = join(root, 'client', 'src');
  const measured = CENSUSES.map((c) => ({ name: c.name, owner: c.owner, count: c.measure(clientDir) }));
  const baseline = readBaseline(baselinePath);
  if (baseline === null) return { lines: [], warnings: [], failures: [`${relative(root, baselinePath) || baselinePath} is not valid JSON`] };
  return judgeCensus(measured, baseline);
}
