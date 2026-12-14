/**
 * The ground checks for a look (docs/UX-RULES.md, "Ground peak").
 *
 * A look's ground is its `--bg` plus a pattern painted over it (stars, a lattice, flecks). Text straight
 * on the ground can land on the pattern's brightest spot, so a look declares that spot as `--ground-peak`
 * and every on-ground text colour is tested against the flat ground and against the peak.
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

const over = (c: { rgb: Rgb; alpha: number }, ground: Rgb): Rgb => [0, 1, 2].map((i) => Math.round(c.rgb[i]! * c.alpha + ground[i]! * (1 - c.alpha))) as unknown as Rgb;

type Stop = { color: Rgb; where: string; wall: boolean };

/**
 * Whether a rule is the wall's ground: every selector in its list names the wall, by a class that is
 * `.wall`, `.panel` or begins `wall-`. Anything else (a mixed list, the ground hook) is the portal's.
 */
export function namesTheWall(selectors: unknown): boolean {
  if (!Array.isArray(selectors) || selectors.length === 0) return false;
  return selectors.every((selector) => Array.isArray(selector) && selector.some((part: { type?: string; name?: string }) => part.type === 'class' && typeof part.name === 'string' && (part.name === 'wall' || part.name === 'panel' || part.name.startsWith('wall-'))));
}

/**
 * Every colour stop of every ground rule in `css`, laid over `ground`, each marked with the ground it belongs to (the wall's or the portal's); `unread` names what could not be read.
 * `own` is a look's own stylesheet; otherwise the rules a theme selector scopes (`[data-theme=…]`) are another look's.
 */
export function groundStops(css: string, values: Values, ground: Rgb, own: boolean): { stops: Stop[]; unread: string[] } {
  const stops: Stop[] = [];
  const unread: string[] = [];
  const resolved = substituteVars(css, values);
  const collect = (images: unknown[], where: string, wall: boolean) => {
    for (const image of images as { type?: string; value?: { items?: { type: string; color?: Color }[] } }[]) {
      if (image.type !== 'gradient') continue;
      for (const item of image.value?.items ?? []) {
        if (item.type !== 'color-stop' || !item.color) continue;
        const c = toRgba(item.color);
        if (c) stops.push({ color: over(c, ground), where, wall });
        else unread.push(`${where}: a ${item.color.type} colour stop`);
      }
    }
  };
  const selectorsMention = (selectors: unknown, text: string) => JSON.stringify(selectors).includes(text);
  const isHook = (selectors: unknown) => selectorsMention(selectors, '"name":"data-ground"');
  const paintsFlatGround = (decls: { property: string; value: unknown }[]) => {
    const bg = decls.find((d) => d.property === 'background-color')?.value as Color | undefined;
    const flat = bg && toRgba(bg);
    return Boolean(flat && flat.rgb.join() === ground.join());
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
            const wall = !hook && namesTheWall(rule.value.selectors);
            for (const d of decls) {
              if (d.property === 'unparsed') {
                const id = (d.value as { propertyId?: { property?: string } }).propertyId?.property;
                if (id === 'background-image' || id === 'background') unread.push(`${id} uses a var() with no value`);
              }
              if (d.property === 'background-image') collect(d.value as unknown[], 'background-image', wall);
              else if (d.property === 'background') collect((d.value as { image?: unknown }[]).map((b) => b.image), 'background', wall);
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

/** One on-ground text setting tested against the flat ground and each peak. */
function textIssues(id: string, at: string, setting: LookSetting, values: Values, flat: Rgb, peaks: { label: string; rgb: Rgb }[]): string[] {
  const text = values.get(setting.name);
  const color = text === undefined ? null : parseColor(resolveVars(text, values) ?? '');
  if (!color) return [`${at}: the look "${id}" has an ${setting.name} the checker cannot read as a colour.`];
  const need = setting.largeTextOnly ? 3 : 4.5;
  const issues: string[] = [];
  for (const { label, rgb: ground } of [{ label: 'flat ground', rgb: flat }, ...peaks]) {
    const ratio = contrast(over(color, ground), ground);
    if (ratio < need) issues.push(`${at}: the look "${id}" has ${setting.name} at ${ratio.toFixed(2)}:1 on the ${label} ${hex(ground)}, under ${need}:1.`);
  }
  return issues;
}

/**
 * One plain sentence for each way a look's ground fails. `values` is the look's resolved custom properties,
 * `groundCss` its ground CSS (a stylesheet's text); `at` is the file the sentences name.
 */
export function groundIssues(id: string, at: string, values: Values, groundCss: { client: string; own: string }, settings: readonly LookSetting[] = LOOK_SETTINGS): string[] {
  const bgText = values.get('--bg');
  const bg = bgText === undefined ? null : parseColor(resolveVars(bgText, values) ?? '');
  // Each ground has its own peak, named in the sentences by `kind` ("wall ground peak", "ground peak").
  const grounds = [
    { name: '--ground-peak', kind: '', wall: false },
    { name: '--wall-ground-peak', kind: 'wall ', wall: true },
  ] as const;
  const missing = grounds.filter((g) => values.get(g.name) === undefined);
  if (missing.length) return missing.map((g) => `${at}: the look "${id}" declares no ${g.kind}ground peak (${g.name}): the brightest colour its ${g.kind}ground pattern paints.`);
  if (!bg || bg.alpha !== 1) return [`${at}: the look "${id}" has a --bg the checker cannot read as an opaque colour.`];
  const read = grounds.map((g) => ({ ...g, color: parseColor(resolveVars(values.get(g.name)!, values) ?? '') }));
  const unreadable = read.filter((p) => !p.color || p.color.alpha !== 1);
  if (unreadable.length) return unreadable.map((p) => `${at}: the look "${id}" has a ${p.name} the checker cannot read as an opaque colour.`);
  const peaks = read.map((p) => ({ ...p, rgb: p.color!.rgb }));
  const issues: string[] = [];
  const fromClient = groundStops(groundCss.client, values, bg.rgb, false);
  const fromOwn = groundStops(groundCss.own, values, bg.rgb, true);
  const stops = [...fromClient.stops, ...fromOwn.stops];
  const unread = [...new Set([...fromClient.unread, ...fromOwn.unread])];
  for (const what of unread) issues.push(`${at}: the look "${id}" has a ground stop the checker cannot read (${what}).`);
  for (const p of peaks) {
    const mine = stops.filter((s) => s.wall === p.wall);
    const brightest = mine.reduce<Stop | null>((best, s) => (best === null || luminance(s.color) > luminance(best.color) ? s : best), null);
    if (brightest && luminance(brightest.color) > luminance(p.rgb) + 1e-4) {
      issues.push(`${at}: the look "${id}" declares a ${p.kind}ground peak of ${hex(p.rgb)}, darker than a stop its ${p.kind}ground CSS paints (${hex(brightest.color)}).`);
    }
  }
  const textPeaks = peaks.map((p) => ({ label: `${p.kind}ground peak`, rgb: p.rgb }));
  for (const setting of settings.filter((s) => s.onGround)) issues.push(...textIssues(id, at, setting, values, bg.rgb, textPeaks));
  return issues;
}
