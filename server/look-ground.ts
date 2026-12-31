/**
 * The ground checks for a look (docs/UX-RULES.md, "Ground peak").
 *
 * A look's ground is its `--bg` plus a pattern painted over it (stars, a lattice, flecks). Text straight
 * on the ground can land on the pattern's brightest spot, so a look declares that spot as `--ground-peak`
 * and every on-ground text colour is tested against the flat ground, against the scrim fill (`--bg-2`, the
 * flat fill a scrim paints over the ground) and against each peak.
 *
 * The declaration is proved against the look's real ground CSS, read with lightningcss: every colour stop
 * of every ground rule (a rule with a gradient `background-image` on `background-color: var(--bg)`, or the
 * portal's ground hook, `[data-ground]`) is laid over the flat ground, and the declared peak may not be
 * darker than any of them.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { transform } from 'lightningcss';
import { LOOK_SETTINGS, type LookSetting } from '../shared/look-settings.ts';

export type Rgb = readonly [number, number, number];

/** Custom property name → its declared text. */
export type Values = ReadonlyMap<string, string>;

type Color = { type: string; [key: string]: unknown };

const num = (value: unknown): number => (typeof value === 'number' ? value : 0);

function linear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance, 0 to 1. */
export function luminance([r, g, b]: Rgb): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** An oklch colour as 0-255 sRGB (clamped). */
function oklchToRgb(l: number, c: number, h: number): Rgb {
  const hr = (h * Math.PI) / 180;
  const a = c * Math.cos(hr);
  const b = c * Math.sin(hr);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_, -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_, -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_];
  const enc = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055)));
  return [enc(lin[0]!), enc(lin[1]!), enc(lin[2]!)];
}

/** A parsed colour as opaque-or-not sRGB, or null when its kind is not one the checker reads. */
function toRgba(color: Color): { rgb: Rgb; alpha: number } | null {
  if (color.type === 'rgb') return { rgb: [num(color.r), num(color.g), num(color.b)], alpha: num(color.alpha) };
  if (color.type === 'oklch') return { rgb: oklchToRgb(num(color.l), num(color.c), num(color.h)), alpha: num(color.alpha) };
  return null;
}

/** `color` parsed by lightningcss, or null when it is not a colour the checker reads. */
export function parseColor(text: string): { rgb: Rgb; alpha: number } | null {
  let found: Color | null = null;
  try {
    transform({
      filename: 'color.css',
      code: Buffer.from(`a{color:${text}}`),
      targets: { chrome: 90 << 16 },
      visitor: { Declaration: { color: (d) => { if (d.property === 'color') found = d.value as unknown as Color; } } },
    });
  } catch {
    return null;
  }
  return found ? toRgba(found) : null;
}

/** `text` with every `var(--x)` that has a value replaced by it (recursively); one with no value stays as written. */
export function substituteVars(text: string, values: Values, depth = 0): string {
  if (depth > 8) return text;
  return text.replace(/var\(\s*(--[\w-]+)\s*(?:,(?:[^()]|\([^()]*\))*)?\)/g, (whole, name: string) => {
    const value = values.get(name);
    return value === undefined ? whole : substituteVars(value, values, depth + 1);
  });
}

/** `text` with every var() filled in, or null when one has no value. */
export function resolveVars(text: string, values: Values): string | null {
  const out = substituteVars(text, values);
  return out.includes('var(') ? null : out;
}

/** `c` painted over an opaque `ground`. */
export const over = (c: { rgb: Rgb; alpha: number }, ground: Rgb): Rgb => [0, 1, 2].map((i) => Math.round(c.rgb[i]! * c.alpha + ground[i]! * (1 - c.alpha))) as unknown as Rgb;

/** Which ground a rule paints: the portal's or the kitchen wall's. */
type Ground = 'portal' | 'wall';

type Stop = { color: Rgb; where: string; ground: Ground };

/**
 * Whether a rule is the wall's ground: every selector in its list names the wall, by a class that is
 * `.wall`, `.panel` or begins `wall-`. Anything else (a mixed list, the ground hook) is the portal's.
 */
export function namesTheWall(selectors: unknown): boolean {
  if (!Array.isArray(selectors) || selectors.length === 0) return false;
  return selectors.every((selector) => Array.isArray(selector) && selector.some((part: { type?: string; name?: string }) => part.type === 'class' && typeof part.name === 'string' && (part.name === 'wall' || part.name === 'panel' || part.name.startsWith('wall-'))));
}

/**
 * Every colour stop of every ground rule in `css`, laid over `flat` (the flat ground), each marked with the ground it belongs to (the wall's or the portal's); `unread` names what could not be read.
 * `own` is a look's own stylesheet; otherwise the rules a theme selector scopes (`[data-theme=…]`) are another look's.
 */
export function groundStops(css: string, values: Values, flat: Rgb, own: boolean): { stops: Stop[]; unread: string[] } {
  const stops: Stop[] = [];
  const unread: string[] = [];
  const resolved = substituteVars(css, values);
  const collect = (images: unknown[], where: string, ground: Ground) => {
    for (const image of images as { type?: string; value?: { items?: { type: string; color?: Color }[] } }[]) {
      if (image.type !== 'gradient') continue;
      for (const item of image.value?.items ?? []) {
        if (item.type !== 'color-stop' || !item.color) continue;
        const c = toRgba(item.color);
        if (c) stops.push({ color: over(c, flat), where, ground });
        else unread.push(`${where}: a ${item.color.type} colour stop`);
      }
    }
  };
  const selectorsMention = (selectors: unknown, text: string) => JSON.stringify(selectors).includes(text);
  const isHook = (selectors: unknown) => selectorsMention(selectors, '"name":"data-ground"');
  const paintsFlatGround = (decls: { property: string; value: unknown }[]) => {
    const bg = decls.find((d) => d.property === 'background-color')?.value as Color | undefined;
    const paint = bg && toRgba(bg);
    return Boolean(paint && paint.rgb.join() === flat.join());
  };
  try {
    transform({
      filename: 'ground.css',
      errorRecovery: true,
      code: Buffer.from(resolved),
      targets: { chrome: 90 << 16 },
      visitor: {
        Rule: {
          style: (rule: { value: { selectors: unknown; declarations: { declarations: { property: string; value: unknown }[] } } }) => {
            const decls = rule.value.declarations.declarations;
            // Selectors are matched as lightningcss's serialised JSON, so the hook is its attribute selector's name.
            const hook = isHook(rule.value.selectors);
            if (!paintsFlatGround(decls) && !hook) return;
            if (!own && selectorsMention(rule.value.selectors, '"data-theme"')) return;
            const kind: Ground = !hook && namesTheWall(rule.value.selectors) ? 'wall' : 'portal';
            for (const d of decls) {
              if (d.property === 'unparsed') {
                const id = (d.value as { propertyId?: { property?: string } }).propertyId?.property;
                if (id === 'background-image' || id === 'background') unread.push(`${id} uses a var() with no value`);
              }
              if (d.property === 'background-image') collect(d.value as unknown[], 'background-image', kind);
              else if (d.property === 'background') collect((d.value as { image?: unknown }[]).map((b) => b.image), 'background', kind);
            }
          },
        },
      },
    });
  } catch (err) {
    unread.push(`the ground CSS did not parse (${err instanceof Error ? err.message : String(err)})`);
  }
  return { stops, unread };
}

/** The `.css` files under `dir`, sorted. */
export function cssFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.css')) out.push(full);
    }
  };
  walk(dir);
  return out;
}

export function readCss(files: readonly string[]): string {
  return files.map((file) => readFileSync(file, 'utf8')).join('\n');
}

const hex = ([r, g, b]: Rgb) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');

/** A ground text can land on, labelled for the sentences: the flat ground, the scrim fill or a peak. */
type TextGround = { label: string; rgb: Rgb };

/** A custom property read as a colour, or null when it is missing or not one the checker reads. */
function readColor(values: Values, name: string): { rgb: Rgb; alpha: number } | null {
  const text = values.get(name);
  return text === undefined ? null : parseColor(resolveVars(text, values) ?? '');
}

/** One on-ground text setting tested against the flat ground, the scrim fill (`--bg-2`) and each peak. */
function textIssues(id: string, at: string, setting: LookSetting, values: Values, grounds: readonly TextGround[]): string[] {
  const color = readColor(values, setting.name);
  if (!color) return [`${at}: the look "${id}" has an ${setting.name} the checker cannot read as a colour.`];
  const need = setting.largeTextOnly ? 3 : 4.5;
  const issues: string[] = [];
  for (const { label, rgb: ground } of grounds) {
    const ratio = contrast(over(color, ground), ground);
    if (ratio < need) issues.push(`${at}: the look "${id}" has ${setting.name} at ${ratio.toFixed(2)}:1 on the ${label} ${hex(ground)}, under ${need}:1.`);
  }
  return issues;
}

/** A ground's peak setting; `kind` is the word the sentences put before "ground peak". */
const PEAK_GROUNDS = [
  { name: '--ground-peak', ground: 'portal', kind: '' },
  { name: '--wall-ground-peak', ground: 'wall', kind: 'wall ' },
] as const;

type Peak = { name: string; ground: Ground; kind: string; rgb: Rgb };

/** Both declared peaks read as opaque colours, or the sentences saying why not. */
function readPeaks(id: string, at: string, values: Values): { peaks: Peak[] } | { issues: string[] } {
  const missing = PEAK_GROUNDS.filter((g) => values.get(g.name) === undefined);
  if (missing.length) return { issues: missing.map((g) => `${at}: the look "${id}" declares no ${g.kind}ground peak (${g.name}): the brightest colour its ${g.kind}ground pattern paints.`) };
  const read = PEAK_GROUNDS.map((g) => ({ ...g, color: parseColor(resolveVars(values.get(g.name)!, values) ?? '') }));
  const bad = read.filter((p) => !p.color || p.color.alpha !== 1);
  if (bad.length) return { issues: bad.map((p) => `${at}: the look "${id}" has a ${p.name} the checker cannot read as an opaque colour.`) };
  return { peaks: read.map((p) => ({ name: p.name, ground: p.ground, kind: p.kind, rgb: p.color!.rgb })) };
}

/** A peak darker than the brightest stop of its own ground. */
function peakIssues(id: string, at: string, peaks: readonly Peak[], stops: readonly Stop[]): string[] {
  const issues: string[] = [];
  for (const p of peaks) {
    const brightest = stops.filter((s) => s.ground === p.ground).reduce<Stop | null>((best, s) => (best === null || luminance(s.color) > luminance(best.color) ? s : best), null);
    if (brightest && luminance(brightest.color) > luminance(p.rgb) + 1e-4) {
      issues.push(`${at}: the look "${id}" declares a ${p.kind}ground peak of ${hex(p.rgb)}, darker than a stop its ${p.kind}ground CSS paints (${hex(brightest.color)}).`);
    }
  }
  return issues;
}

/**
 * One plain sentence for each way a look's ground fails. `values` is the look's resolved custom properties,
 * `groundCss` its ground CSS (a stylesheet's text); `at` is the file the sentences name.
 */
export function groundIssues(id: string, at: string, values: Values, groundCss: { client: string; own: string }, settings: readonly LookSetting[] = LOOK_SETTINGS): string[] {
  const bg = readColor(values, '--bg');
  const scrimFill = readColor(values, '--bg-2');
  const read = readPeaks(id, at, values);
  if ('issues' in read) return read.issues;
  if (!bg || bg.alpha !== 1) return [`${at}: the look "${id}" has a --bg the checker cannot read as an opaque colour.`];
  if (!scrimFill || scrimFill.alpha !== 1) return [`${at}: the look "${id}" has a --bg-2 (the scrim fill) the checker cannot read as an opaque colour.`];
  const fromClient = groundStops(groundCss.client, values, bg.rgb, false);
  const fromOwn = groundStops(groundCss.own, values, bg.rgb, true);
  const unread = [...new Set([...fromClient.unread, ...fromOwn.unread])];
  const issues = unread.map((what) => `${at}: the look "${id}" has a ground stop the checker cannot read (${what}).`);
  issues.push(...peakIssues(id, at, read.peaks, [...fromClient.stops, ...fromOwn.stops]));
  const grounds: TextGround[] = [{ label: 'flat ground', rgb: bg.rgb }, { label: 'scrim fill', rgb: scrimFill.rgb }, ...read.peaks.map((p) => ({ label: `${p.kind}ground peak`, rgb: p.rgb }))];
  for (const setting of settings.filter((s) => s.onGround)) issues.push(...textIssues(id, at, setting, values, grounds));
  return issues;
}
