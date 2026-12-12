/**
 * The census: counts of rule violations in client code that may only go down.
 * Each census has a name, an owner issue (the one that brings it to zero) and a
 * measure. Today's counts are committed in tools/census-baseline.json; a count
 * above its baseline fails, one below warns to lower the baseline.
 * CSS is parsed with lightningcss, never matched with regex.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { transform } from 'lightningcss';

export const BASELINE_PATH = resolve(import.meta.dir, 'census-baseline.json');

export interface Census {
  readonly name: string;
  /** The issue that brings the count to zero. */
  readonly owner: string;
  readonly measure: (clientDir: string) => number;
}

function cssFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) cssFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith('.css')) out.push(full);
  }
  return out;
}

const KEYWORDS = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);

/** A family list that is only a CSS-wide keyword (`inherit`): it names no face. */
function isKeywordList(family: string[]): boolean {
  return family.length === 1 && KEYWORDS.has(family[0]!);
}

/** One count per font-family value (a `font-family` or `font` declaration), not per face: those that name a face instead of a look setting or `inherit`. */
export function countFontFaces(css: string, filename = 'x.css'): number {
  let count = 0;
  transform({
    filename,
    code: Buffer.from(css),
    errorRecovery: true,
    visitor: {
      Declaration(d) {
        if (d.property === 'font-family') {
          if (!isKeywordList(d.value)) count++;
        } else if (d.property === 'font') {
          if (!isKeywordList(d.value.family)) count++;
        } else if (d.property === 'unparsed' || d.property === 'custom') {
          const id = d.property === 'unparsed' ? d.value.propertyId.property : d.value.name;
          if (id !== 'font-family' && id !== 'font') return;
          const tokens = d.value.value;
          // In a `font` shorthand holding a var(), idents like `italic` are not faces: trust the look setting.
          if (id === 'font' && tokens.some((t) => t.type === 'var')) return;
          if (tokens.some((t) => t.type === 'token' && (t.value.type === 'string' || (t.value.type === 'ident' && !KEYWORDS.has(t.value.value))))) count++;
        }
      },
    },
  });
  return count;
}

export const CENSUSES: readonly Census[] = [
  {
    name: 'font-faces',
    owner: '#20',
    measure: (clientDir) => cssFiles(clientDir).reduce((n, f) => n + countFontFaces(readFileSync(f, 'utf8'), f), 0),
  },
];

export type Baseline = Record<string, number>;

export interface CensusReport {
  lines: string[];
  warnings: string[];
  failures: string[];
}

/** Compare measured counts with a baseline. A census with no baseline, and a baseline entry with no census, both fail. */
export function judgeCensus(counts: Record<string, number>, owners: Record<string, string>, baseline: Baseline): CensusReport {
  const report: CensusReport = { lines: [], warnings: [], failures: [] };
  for (const name of Object.keys(counts)) {
    const count = counts[name]!;
    const base = baseline[name];
    report.lines.push(`census ${name}: ${count} (baseline ${base ?? 'missing'}, owner ${owners[name] ?? '?'})`);
    if (base === undefined) report.failures.push(`census "${name}" has no baseline in tools/census-baseline.json`);
    else if (count > base) report.failures.push(`census "${name}" is ${count}, above its baseline ${base}: remove the new violations (owner ${owners[name]})`);
    else if (count < base) report.warnings.push(`census "${name}" is ${count}, below its baseline ${base}: lower the baseline to ${count}`);
  }
  for (const name of Object.keys(baseline)) {
    if (!(name in counts)) report.failures.push(`baseline names unknown census "${name}"`);
  }
  return report;
}

/** Run every census over `<root>/client/src` against the baseline at `baselinePath`. */
export function runCensus(root: string, baselinePath = BASELINE_PATH): CensusReport {
  const clientDir = join(root, 'client', 'src');
  const counts: Record<string, number> = {};
  const owners: Record<string, string> = {};
  for (const c of CENSUSES) {
    counts[c.name] = c.measure(clientDir);
    owners[c.name] = c.owner;
  }
  let baseline: Baseline = {};
  if (existsSync(baselinePath)) {
    try {
      baseline = JSON.parse(readFileSync(baselinePath, 'utf8')) as Baseline;
    } catch {
      return { lines: [], warnings: [], failures: [`${relative(root, baselinePath) || baselinePath} is not valid JSON`] };
    }
  }
  return judgeCensus(counts, owners, baseline);
}
