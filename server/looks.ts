/**
 * LookPack packs: one folder per house look (design/looks/<id>/).
 *
 *   look.json   the manifest: { "title": "…", "description": "…" }
 *   tokens.css  optional: the colour/type block, `:root[data-theme="<id>"] { … }`
 *   skin.json   optional: values for some or all skin keys (shared/skin.ts)
 *   badges.json optional: { "<id>": "accessible label" } for each avatar badge; the picture is
 *               art/look/badges/<id>.svg. A person's glyph `badge:<id>` draws it (shared/glyph.ts).
 *   art/look/icons/<role>.svg  optional: redraws that icon (shared/icon-roles.ts)
 *   art/        optional: files that replace or add served files; a file's path
 *               under art/ is the URL it answers (art/map/parchment.webp → /map/parchment.webp)
 *
 * The folder name is the pack's id. A pack with a tokens.css paints its own
 * `data-theme` (its id); one without paints `base`, because a `data-theme` word
 * with no block under it paints no colours at all. Anything a pack leaves out
 * falls back to the default pack (`base`): the current look.
 *
 * BURROW_THEME picks the everyday pack. A season module's answer still wins.
 * Adding a look is adding a folder; `bun run verify-custom` checks every pack.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { SEASON_NAMES, THEME_NAMES } from '../shared/christmas.ts';
import { isBadgeId } from '../shared/glyph.ts';
import { ICON_ROLE_NAMES, isIconRole, type IconRole } from '../shared/icon-roles.ts';
import { GROUND_PEAK_NAMES, LOOK_SETTING_NAMES, TYPE_ROLES } from '../shared/look-settings.ts';
import { SKIN_KEYS } from '../shared/skin.ts';
import { cssFiles, groundIssues, readCss } from './look-ground.ts';

/** A `data-theme` word: it is stamped into served HTML, so nothing else gets through. */
const THEME_WORD = /^[a-z][a-z0-9-]{0,39}$/;

/**
 * Words a season owns: a pack named one would be mistaken for that season (and double its token block).
 * `base` is in THEME_NAMES too, but it is the default pack's own id, so it stays allowed.
 */
const RESERVED_IDS: ReadonlySet<string> = new Set([...SEASON_NAMES, ...THEME_NAMES].filter((word) => word !== 'base'));

export function isThemeWord(value: unknown): value is string {
  return typeof value === 'string' && THEME_WORD.test(value);
}

export const LOOKS_DIR = join(import.meta.dir, '..', 'design', 'looks');
const PUBLIC_DIR = join(import.meta.dir, '..', 'client', 'public');
const BASE_TOKENS = join(import.meta.dir, '..', 'design', 'tokens.css');
const CLIENT_CSS = join(import.meta.dir, '..', 'client', 'src');

/** The id of the default pack: today's look. */
export const DEFAULT_LOOK_ID = 'base';

export type LookPack = {
  id: string;
  /** The `data-theme` this pack paints: its own id when it ships a tokens.css, else `base`. */
  theme: string;
  title: string;
  description: string;
  /** Some or all skin keys; the rest fall back to the default skin. */
  skin: Readonly<Partial<Record<string, string>>>;
  /** Avatar badge id → accessible label; the picture is /look/badges/<id>.svg. */
  badges: Readonly<Record<string, string>>;
  /** The icon roles this pack redraws; each picture is /look/icons/<role>.svg. */
  icons: readonly IconRole[];
  /** Served path (`/map/parchment.webp`) → file on disk. */
  art: ReadonlyMap<string, string>;
};

/** What the house paints when no look is chosen: today's words, art and colours. */
const DEFAULT_PACK: LookPack = {
  id: DEFAULT_LOOK_ID,
  theme: 'base',
  title: 'The Burrow',
  description: 'The default look.',
  skin: {},
  badges: {},
  icons: [],
  art: new Map(),
};

const MANIFEST_KEYS = ['title', 'description'];

/** Served file types a pack's art may use (never a document or a script). */
const ART_EXTENSIONS = new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp', '.woff2', '.ico']);

function readJson(file: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(readFileSync(file, 'utf8')) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** A JSON file in a pack, or null when the pack has none. */
function readPackJson(root: string, name: string): ReturnType<typeof readJson> | null {
  return existsSync(join(root, name)) ? readJson(join(root, name)) : null;
}

function extensionOf(path: string): string {
  return extname(path).toLowerCase();
}

/** A manifest title or a skin word: a string with something in it. */
function isWord(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Every regular file under `root`, as served paths (`/a/b.svg`), sorted. */
function artFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      if (name.startsWith('.')) continue;
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (st.isFile()) out.push('/' + relative(root, full).split(sep).join('/'));
    }
  };
  if (existsSync(root) && statSync(root).isDirectory()) walk(root);
  return out;
}

function packDirs(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => !name.startsWith('.') && statSync(join(dir, name)).isDirectory())
    .sort();
}

/** The theme words with a `:root[data-theme="…"]` selector in a stylesheet. */
function selectorThemes(css: string): string[] {
  return [...new Set([...css.matchAll(/:root\[data-theme="([^"]*)"\]/g)].map((m) => m[1]!))];
}

/** The custom properties one theme's block declares, with their text: its selector to the first `}` at a line start. */
function blockValues(css: string, selector: string): Map<string, string> | null {
  const at = css.indexOf(selector);
  if (at < 0) return null;
  const open = css.indexOf('{', at);
  const close = css.indexOf('\n}', open);
  if (open < 0 || close < 0) return null;
  const body = css.slice(open + 1, close).replace(/\/\*[\s\S]*?\*\//g, '');
  return new Map([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()] as const));
}

/** The custom properties one theme's block declares: its selector to the first `}` at a line start. */
function blockTokens(css: string, theme: string): Set<string> | null {
  const values = blockValues(css, `:root[data-theme="${theme}"]`);
  return values && new Set(values.keys());
}

type LoadOptions = {
  publicDir?: string;
  tokensPath?: string;
  /** Where the client's stylesheets live: the ground rules every look inherits. */
  clientCssDir?: string;
};

/**
 * Everything wrong with the packs under `dir`, one line each. Empty means
 * every pack is sound. Used by verify-custom; the server's own loader skips
 * only the packs it cannot read at all and ignores the rest.
 */
export function lookIssues(dir: string = LOOKS_DIR, opts: LoadOptions = {}): string[] {
  const publicDir = opts.publicDir ?? PUBLIC_DIR;
  const baseCss = readFileSync(opts.tokensPath ?? BASE_TOKENS, 'utf8');
  const ids = packDirs(dir);
  const issues: string[] = [];
  if (!ids.includes(DEFAULT_LOOK_ID)) issues.push(`looks: the default pack "${DEFAULT_LOOK_ID}" is missing`);
  issues.push(...missingSettings(blockTokens(baseCss, DEFAULT_LOOK_ID), DEFAULT_LOOK_ID, 'design/tokens.css'));
  const baseValues = new Map([...(blockValues(baseCss, ':root {') ?? []), ...(blockValues(baseCss, `:root[data-theme="${DEFAULT_LOOK_ID}"]`) ?? [])]);
  issues.push(...TYPE_ROLES.filter((role) => !baseValues.has(role.name)).map((role) => `design/tokens.css: the look "${DEFAULT_LOOK_ID}" leaves the type role ${role.name} unset.`));
  const clientCss = opts.clientCssDir === undefined ? readCss(cssFiles(CLIENT_CSS)) : existsSync(opts.clientCssDir) ? readCss(cssFiles(opts.clientCssDir)) : '';
  // The base lattice lives in design/tokens.css and is every look's fallback ground, so its stops count for all.
  const sharedGroundCss = `${clientCss}\n${baseCss}`;
  issues.push(...groundIssues(DEFAULT_LOOK_ID, 'design/tokens.css', baseValues, { client: sharedGroundCss, own: '' }));
  for (const id of ids) {
    if (!isThemeWord(id)) {
      issues.push(`looks/${id}: the folder name must be a lower-case theme word (a-z, 0-9, "-", at most 40)`);
      continue;
    }
    if (RESERVED_IDS.has(id)) {
      issues.push(`looks/${id}: "${id}" belongs to a season; name the pack something else`);
      continue;
    }
    const root = join(dir, id);
    issues.push(...manifestIssues(root, id), ...skinIssues(root, id), ...badgeIssues(root, id), ...iconIssues(root, id));
    const art = artFiles(join(root, 'art'));
    const tokensFile = join(root, 'tokens.css');
    const css = existsSync(tokensFile) ? readFileSync(tokensFile, 'utf8') : null;
    if (css !== null) {
      issues.push(...tokenIssues(css, id));
      const own = blockValues(css, `:root[data-theme="${id}"]`);
      if (own) issues.push(...groundIssues(id, `looks/${id}/tokens.css`, new Map([...baseValues].filter(([name]) => !GROUND_PEAK_NAMES.includes(name)).concat([...own])), { client: sharedGroundCss, own: css }));
    }
    issues.push(...artIssues(art, css ?? '', id, publicDir));
  }
  return issues;
}

function manifestIssues(root: string, id: string): string[] {
  const at = `looks/${id}/look.json`;
  const manifest = readPackJson(root, 'look.json');
  if (!manifest) return [`${at}: the manifest is missing`];
  if (!manifest.ok) return [`${at}: not valid JSON (${manifest.error})`];
  if (!isObject(manifest.value)) return [`${at}: must be an object`];
  const m = manifest.value;
  const issues: string[] = [];
  if (!isWord(m.title)) issues.push(`${at}: "title" must be a non-empty string`);
  if (m.description !== undefined && typeof m.description !== 'string') issues.push(`${at}: "description" must be a string`);
  for (const key of Object.keys(m)) if (!MANIFEST_KEYS.includes(key)) issues.push(`${at}: unknown key "${key}"`);
  return issues;
}

function skinIssues(root: string, id: string): string[] {
  const skin = readPackJson(root, 'skin.json');
  if (!skin) return [];
  const at = `looks/${id}/skin.json`;
  if (!skin.ok) return [`${at}: not valid JSON (${skin.error})`];
  if (!isObject(skin.value)) return [`${at}: must be an object of skin keys`];
  const known = new Set<string>(SKIN_KEYS);
  const issues: string[] = [];
  for (const [key, value] of Object.entries(skin.value)) {
    if (!known.has(key)) issues.push(`${at}: unknown skin key "${key}" (the keys are in shared/skin.ts)`);
    else if (!isWord(value)) issues.push(`${at}: "${key}" must be a non-empty string`);
  }
  return issues;
}

const BADGE_DIR = '/look/badges/';
/** Things a badge or icon picture must never carry: it is served to every screen and drawn as an image. */
const SVG_UNSAFE = [/<script/i, /<foreignObject/i, /\son[a-z]+\s*=/i, /(?:xlink:)?href\s*=\s*["'](?!#)/i, /<image/i, /url\(\s*["']?(?!#)/i];

/** The opening tag of an SVG file's root, or null when the file does not start with one. */
function svgRoot(svg: string): string | null {
  return /^\s*(?:<\?xml[^>]*>\s*)?(<svg(?=[\s>])[^>]*)/i.exec(svg)?.[1] ?? null;
}

/** What is wrong with a badge or icon picture: it must be a sized SVG that carries nothing unsafe. */
function svgProblems(svg: string, noun: 'a badge' | 'an icon'): string[] {
  const root = svgRoot(svg);
  const problems = root !== null && /\sviewBox\s*=/i.test(root) ? [] : ['must be an <svg> with a viewBox'];
  for (const unsafe of SVG_UNSAFE) {
    if (unsafe.test(svg)) problems.push(`carries something ${noun} may not (${unsafe.source}): no scripts, handlers, images or external references`);
  }
  return problems;
}

const ICON_DIR = '/look/icons/';
/** The grid the built-in drawings use, so a redrawn icon fills the same box. */
const ICON_VIEW_BOX = '0 0 24 24';

/** The root's viewBox as a browser reads it, or undefined: `viewbox` or no quotes is one a browser ignores. */
function rootViewBox(svg: string): string | undefined {
  return /\sviewBox\s*=\s*["']([^"']*)["']/.exec(svgRoot(svg) ?? '')?.[1];
}

function isIconGrid(viewBox: string | undefined): boolean {
  return viewBox?.trim().split(/[\s,]+/).join(' ') === ICON_VIEW_BOX;
}

/** What is wrong with one file under art/look/icons/; empty means the look redraws that role. */
function iconProblems(root: string, path: string): string[] {
  const name = path.slice(ICON_DIR.length);
  if (!name.endsWith('.svg') || name.includes('/')) return [`an icon is a single .svg file directly under art${ICON_DIR}`];
  const role = name.slice(0, -'.svg'.length);
  const svg = readFileSync(join(root, 'art', path), 'utf8');
  const problems = svgProblems(svg, 'an icon');
  if (!isIconRole(role)) problems.unshift(`"${role}" is not an icon role (the roles are in shared/icon-roles.ts)`);
  const viewBox = rootViewBox(svg);
  if (!isIconGrid(viewBox)) problems.push(`the viewBox must be "${ICON_VIEW_BOX}"${viewBox === undefined ? '' : `, not "${viewBox}"`}`);
  return problems;
}

function iconIssues(root: string, id: string): string[] {
  return artFiles(join(root, 'art'))
    .filter((path) => path.startsWith(ICON_DIR))
    .flatMap((path) => iconProblems(root, path).map((problem) => `looks/${id}/art${path}: ${problem}`));
}

function badgeLabels(root: string): Record<string, unknown> | null {
  const file = readPackJson(root, 'badges.json');
  return file?.ok && isObject(file.value) ? file.value : null;
}

/** badges.json and the art/look/badges/*.svg files must agree, and each picture must be a safe, sized SVG. */
function badgeIssues(root: string, id: string): string[] {
  const at = `looks/${id}/badges.json`;
  const issues: string[] = [];
  const file = readPackJson(root, 'badges.json');
  const pictures = artFiles(join(root, 'art')).filter((path) => path.startsWith(BADGE_DIR));
  if (!file) {
    for (const path of pictures) issues.push(`looks/${id}/art${path}: a badge needs an entry in ${at}`);
    return issues;
  }
  if (!file.ok) return [`${at}: not valid JSON (${file.error})`];
  if (!isObject(file.value)) return [`${at}: must be an object of badge id to label`];
  const labels = file.value;
  const pictured = new Set<string>();
  for (const path of pictures) {
    const name = path.slice(BADGE_DIR.length);
    const badge = name.replace(/\.svg$/, '');
    if (!name.endsWith('.svg') || name.includes('/')) {
      issues.push(`looks/${id}/art${path}: a badge is a single .svg file directly under art${BADGE_DIR}`);
      continue;
    }
    pictured.add(badge);
    const svg = readFileSync(join(root, 'art', path), 'utf8');
    issues.push(...svgProblems(svg, 'a badge').map((problem) => `looks/${id}/art${path}: ${problem}`));
  }
  for (const [badge, label] of Object.entries(labels)) {
    if (!isBadgeId(badge)) issues.push(`${at}: "${badge}" is not a badge id (lower-case letters, digits and "-")`);
    else if (!isWord(label)) issues.push(`${at}: "${badge}" needs a non-empty label (the badge's accessible name)`);
    else if (!pictured.has(badge)) issues.push(`${at}: "${badge}" has no art${BADGE_DIR}${badge}.svg`);
  }
  for (const badge of pictured) {
    if (!(badge in labels)) issues.push(`looks/${id}/art${BADGE_DIR}${badge}.svg: needs a label in ${at}`);
  }
  return issues;
}

/** One plain sentence per listed setting (shared/look-settings.ts) a look's block leaves out. */
function missingSettings(declared: ReadonlySet<string> | null, id: string, file: string): string[] {
  if (!declared) return [`${file}: the look "${id}" has no \`:root[data-theme="${id}"] { … }\` block (its closing brace must start a line)`];
  // the ground peaks have their own sentences (look-ground.ts)
  return LOOK_SETTING_NAMES.filter((name) => !GROUND_PEAK_NAMES.includes(name) && !declared.has(name)).map((name) => `${file}: the look "${id}" is missing the setting ${name}.`);
}

function tokenIssues(css: string, id: string): string[] {
  const at = `looks/${id}/tokens.css`;
  const issues: string[] = [];
  issues.push(...missingSettings(blockTokens(css, id), id, at));
  for (const theme of selectorThemes(css)) {
    if (theme !== id) issues.push(`${at}: selector for "${theme}" — a pack styles only its own id "${id}"`);
  }
  if (id === DEFAULT_LOOK_ID) issues.push(`${at}: the base block lives in design/tokens.css`);
  return issues;
}

function artIssues(art: readonly string[], css: string, id: string, publicDir: string): string[] {
  const issues: string[] = [];
  const served = new Set(art);
  for (const path of art) {
    const ext = extensionOf(path);
    if (!ART_EXTENSIONS.has(ext)) issues.push(`looks/${id}/art${path}: ${ext || 'no extension'} is not an art file type`);
    else if (!path.startsWith('/look/') && !existsSync(join(publicDir, path))) {
      issues.push(`looks/${id}/art${path}: nothing in client/public to replace (a file of your own goes under art/look/)`);
    }
  }
  for (const [, ref] of css.matchAll(/url\(\s*['"]?(\/[^'")?#]+)/g)) {
    if (!served.has(ref!) && !existsSync(join(publicDir, ref!))) issues.push(`looks/${id}/tokens.css: url(${ref}) is in neither the pack's art nor client/public`);
  }
  return issues;
}

/**
 * Only art types are served from a pack, whatever verify-custom says: a stray index.html or script
 * would otherwise shadow the app's own. Nor is an icon file the checks refuse.
 */
function isServedArt(root: string, path: string): boolean {
  if (!ART_EXTENSIONS.has(extensionOf(path))) return false;
  return !path.startsWith(ICON_DIR) || iconProblems(root, path).length === 0;
}

/** One pack folder as a LookPack, or null when it cannot be read (bad id, manifest missing or not an object with a title). */
function readLook(root: string, id: string): LookPack | null {
  if (!isThemeWord(id) || RESERVED_IDS.has(id)) return null;
  const manifest = readPackJson(root, 'look.json');
  if (!manifest?.ok || !isObject(manifest.value) || !isWord(manifest.value.title)) return null;
  const skinFile = readPackJson(root, 'skin.json');
  const skin: Record<string, string> = {};
  if (skinFile?.ok && isObject(skinFile.value)) {
    for (const key of SKIN_KEYS) {
      const value = skinFile.value[key];
      if (isWord(value)) skin[key] = value;
    }
  }
  const badges: Record<string, string> = {};
  for (const [badge, label] of Object.entries(badgeLabels(root) ?? {})) {
    if (isBadgeId(badge) && isWord(label) && existsSync(join(root, 'art', BADGE_DIR, `${badge}.svg`))) badges[badge] = label.trim();
  }
  const art = new Map(
    artFiles(join(root, 'art'))
      .filter((path) => isServedArt(root, path))
      .map((path) => [path, join(root, 'art', path)] as const),
  );
  return {
    id,
    theme: existsSync(join(root, 'tokens.css')) ? id : DEFAULT_PACK.theme,
    title: manifest.value.title,
    description: typeof manifest.value.description === 'string' ? manifest.value.description : '',
    skin,
    badges,
    icons: ICON_ROLE_NAMES.filter((role) => art.has(`${ICON_DIR}${role}.svg`)),
    art,
  };
}

/** Every readable pack under `dir`, by id. The default pack is always there, even if its folder is not. */
export function loadLooks(dir: string = LOOKS_DIR): Map<string, LookPack> {
  const looks = new Map<string, LookPack>();
  for (const id of packDirs(dir)) {
    const look = readLook(join(dir, id), id);
    if (look) looks.set(id, look);
    else console.error(`[burrow] look pack "${id}" skipped: it needs a valid look.json and a theme-word folder name that no season owns (bun run verify-custom says what is wrong)`);
  }
  if (!looks.has(DEFAULT_LOOK_ID)) looks.set(DEFAULT_LOOK_ID, DEFAULT_PACK);
  return looks;
}

let looksDir = LOOKS_DIR;
const loaded = new Map<string, { stamp: number; looks: Map<string, LookPack> }>();

/** Point the server at another packs folder (tests); no argument puts the real one back. */
export function setLooksDir(dir: string = LOOKS_DIR): void {
  looksDir = dir;
}

/** The packs on disk, read again only when the folder itself changed (a pack added or removed). */
function currentLooks(): Map<string, LookPack> {
  const stamp = existsSync(looksDir) ? statSync(looksDir).mtimeMs : 0;
  const hit = loaded.get(looksDir);
  if (hit?.stamp === stamp) return hit.looks;
  const looks = loadLooks(looksDir);
  loaded.set(looksDir, { stamp, looks });
  return looks;
}

const warned = new Set<string>();

/**
 * The pack a BURROW_THEME value names. Unset or empty is the default pack,
 * silently. A value that is not a theme word, or names no pack, is the default
 * pack too, with one warning per distinct value (never per request).
 */
export function chooseLook(raw: string | undefined, looks: ReadonlyMap<string, LookPack>, warn: (message: string) => void = console.warn): LookPack {
  const fallback = looks.get(DEFAULT_LOOK_ID) ?? DEFAULT_PACK;
  const wanted = raw?.trim();
  if (!wanted) return fallback;
  const found = isThemeWord(wanted) ? looks.get(wanted) : undefined;
  if (found) return found;
  if (!warned.has(wanted)) {
    warned.add(wanted);
    warn(
      isThemeWord(wanted)
        ? `[burrow] BURROW_THEME="${wanted}" names no look pack (have: ${[...looks.keys()].join(', ')}); using "${fallback.id}"`
        : `[burrow] BURROW_THEME is not a theme word (a-z, 0-9, "-"); using "${fallback.id}"`,
    );
  }
  return fallback;
}

/** The everyday look: what BURROW_THEME names, read on every call so a restart is the only thing it needs. */
export function activeLook(env: Record<string, string | undefined> = process.env): LookPack {
  return chooseLook(env.BURROW_THEME, currentLooks());
}
