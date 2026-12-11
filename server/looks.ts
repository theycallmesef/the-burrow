/**
 * Look packs: one folder per house look (design/looks/<id>/).
 *
 *   look.json   the manifest: { "title": "…", "description": "…" }
 *   tokens.css  optional: the colour/type block, `:root[data-theme="<id>"] { … }`
 *   skin.json   optional: values for some or all skin keys (shared/skin.ts)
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
import { join, relative, sep } from 'node:path';
import { SKIN_KEYS } from '../shared/skin.ts';

/** A `data-theme` word: it is stamped into served HTML, so nothing else gets through. */
export const THEME_WORD = /^[a-z][a-z0-9-]{0,39}$/;

export const LOOKS_DIR = join(import.meta.dir, '..', 'design', 'looks');
const PUBLIC_DIR = join(import.meta.dir, '..', 'client', 'public');
const BASE_TOKENS = join(import.meta.dir, '..', 'design', 'tokens.css');

/** The id of the default pack: today's look. */
export const DEFAULT_LOOK_ID = 'base';

export type Look = {
  id: string;
  /** The `data-theme` this pack paints: its own id when it ships a tokens.css, else `base`. */
  theme: string;
  title: string;
  description: string;
  /** Some or all skin keys; the rest fall back to the default skin. */
  skin: Readonly<Partial<Record<string, string>>>;
  /** Served path (`/map/parchment.webp`) → file on disk. */
  art: ReadonlyMap<string, string>;
};

/** What the house paints when no look is chosen: today's words, art and colours. */
const DEFAULT_LOOK: Look = {
  id: DEFAULT_LOOK_ID,
  theme: 'base',
  title: 'The Burrow',
  description: 'The default look.',
  skin: {},
  art: new Map(),
};

const MANIFEST_KEYS = ['title', 'description'];

/** Served file types a pack's art may use (never a document or a script). */
const ART_EXTENSIONS = new Set(['.css', '.json', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.woff2', '.ico']);

function readJson(file: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(readFileSync(file, 'utf8')) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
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

/** The custom properties one theme's block declares: its selector to the first `}` at a line start. */
function blockTokens(css: string, theme: string): Set<string> | null {
  const at = css.indexOf(`:root[data-theme="${theme}"]`);
  if (at < 0) return null;
  const open = css.indexOf('{', at);
  const close = css.indexOf('\n}', open);
  if (open < 0 || close < 0) return null;
  const body = css.slice(open + 1, close).replace(/\/\*[\s\S]*?\*\//g, '');
  return new Set([...body.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!));
}

type LoadOptions = { publicDir?: string; tokensPath?: string };

/**
 * Everything wrong with the packs under `dir`, one line each. Empty means
 * every pack is sound. Used by verify-custom; the server's own loader skips
 * only the packs it cannot read at all and ignores the rest.
 */
export function lookIssues(dir: string = LOOKS_DIR, opts: LoadOptions = {}): string[] {
  const publicDir = opts.publicDir ?? PUBLIC_DIR;
  const baseCss = readFileSync(opts.tokensPath ?? BASE_TOKENS, 'utf8');
  const baseTokens = blockTokens(baseCss, DEFAULT_LOOK_ID) ?? new Set<string>();
  const issues: string[] = [];
  const skinKeys = new Set<string>(SKIN_KEYS);
  const ids = packDirs(dir);
  if (!ids.includes(DEFAULT_LOOK_ID)) issues.push(`looks: the default pack "${DEFAULT_LOOK_ID}" is missing`);

  for (const id of ids) {
    const at = (file: string) => `looks/${id}/${file}`;
    const root = join(dir, id);
    if (!THEME_WORD.test(id)) {
      issues.push(`looks/${id}: the folder name must be a lower-case theme word (a-z, 0-9, "-", at most 40)`);
      continue;
    }

    const manifest = existsSync(join(root, 'look.json')) ? readJson(join(root, 'look.json')) : null;
    if (!manifest) issues.push(`${at('look.json')}: the manifest is missing`);
    else if (!manifest.ok) issues.push(`${at('look.json')}: not valid JSON (${manifest.error})`);
    else if (!isObject(manifest.value)) issues.push(`${at('look.json')}: must be an object`);
    else {
      const m = manifest.value;
      if (typeof m.title !== 'string' || !m.title.trim()) issues.push(`${at('look.json')}: "title" must be a non-empty string`);
      if (m.description !== undefined && typeof m.description !== 'string') issues.push(`${at('look.json')}: "description" must be a string`);
      for (const key of Object.keys(m)) if (!MANIFEST_KEYS.includes(key)) issues.push(`${at('look.json')}: unknown key "${key}"`);
    }

    if (existsSync(join(root, 'skin.json'))) {
      const skin = readJson(join(root, 'skin.json'));
      if (!skin.ok) issues.push(`${at('skin.json')}: not valid JSON (${skin.error})`);
      else if (!isObject(skin.value)) issues.push(`${at('skin.json')}: must be an object of skin keys`);
      else {
        for (const [key, value] of Object.entries(skin.value)) {
          if (!skinKeys.has(key)) issues.push(`${at('skin.json')}: unknown skin key "${key}" (the keys are in shared/skin.ts)`);
          else if (typeof value !== 'string' || !value.trim()) issues.push(`${at('skin.json')}: "${key}" must be a non-empty string`);
        }
      }
    }

    const art = artFiles(join(root, 'art'));
    const served = new Set(art);
    let css = '';
    if (existsSync(join(root, 'tokens.css'))) {
      css = readFileSync(join(root, 'tokens.css'), 'utf8');
      const own = blockTokens(css, id);
      if (!own) issues.push(`${at('tokens.css')}: no \`:root[data-theme="${id}"] { … }\` block (its closing brace must start a line)`);
      else {
        const missing = [...baseTokens].filter((name) => !own.has(name));
        if (missing.length) issues.push(`${at('tokens.css')}: the block lacks ${missing.length} token(s) the base block defines (${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', …' : ''})`);
      }
      for (const theme of selectorThemes(css)) {
        if (theme !== id) issues.push(`${at('tokens.css')}: selector for "${theme}" — a pack styles only its own id "${id}"`);
      }
      if (id === DEFAULT_LOOK_ID) issues.push(`${at('tokens.css')}: the base block lives in design/tokens.css`);
    }

    for (const path of art) {
      const ext = path.slice(path.lastIndexOf('.')).toLowerCase();
      if (!ART_EXTENSIONS.has(ext)) issues.push(`${at('art' + path)}: ${ext || 'no extension'} is not an art file type`);
      else if (!path.startsWith('/look/') && !existsSync(join(publicDir, path))) {
        issues.push(`${at('art' + path)}: nothing in client/public to replace (a file of your own goes under art/look/)`);
      }
    }
    for (const [, ref] of css.matchAll(/url\(\s*['"]?(\/[^'")?#]+)/g)) {
      if (!served.has(ref!) && !existsSync(join(publicDir, ref!))) issues.push(`${at('tokens.css')}: url(${ref}) is in neither the pack's art nor client/public`);
    }
  }
  return issues;
}

/** One pack folder as a Look, or null when it cannot be read (bad id, manifest missing or not an object with a title). */
function readLook(root: string, id: string): Look | null {
  if (!THEME_WORD.test(id)) return null;
  const manifest = existsSync(join(root, 'look.json')) ? readJson(join(root, 'look.json')) : null;
  if (!manifest?.ok || !isObject(manifest.value) || typeof manifest.value.title !== 'string' || !manifest.value.title.trim()) return null;
  const skinFile = existsSync(join(root, 'skin.json')) ? readJson(join(root, 'skin.json')) : null;
  const skin: Record<string, string> = {};
  if (skinFile?.ok && isObject(skinFile.value)) {
    for (const key of SKIN_KEYS) {
      const value = skinFile.value[key];
      if (typeof value === 'string' && value.trim()) skin[key] = value;
    }
  }
  // Only art types are served from a pack, whatever verify-custom says: a stray index.html or script
  // would otherwise shadow the app's own.
  const art = new Map(
    artFiles(join(root, 'art'))
      .filter((path) => ART_EXTENSIONS.has(path.slice(path.lastIndexOf('.')).toLowerCase()))
      .map((path) => [path, join(root, 'art', path)] as const),
  );
  return {
    id,
    theme: existsSync(join(root, 'tokens.css')) ? id : DEFAULT_LOOK.theme,
    title: manifest.value.title,
    description: typeof manifest.value.description === 'string' ? manifest.value.description : '',
    skin,
    art,
  };
}

/** Every readable pack under `dir`, by id. The default pack is always there, even if its folder is not. */
export function loadLooks(dir: string = LOOKS_DIR): Map<string, Look> {
  const looks = new Map<string, Look>();
  for (const id of packDirs(dir)) {
    const look = readLook(join(dir, id), id);
    if (look) looks.set(id, look);
    else console.error(`[burrow] look pack "${id}" skipped: it needs a valid look.json and a theme-word folder name (bun run verify-custom says what is wrong)`);
  }
  if (!looks.has(DEFAULT_LOOK_ID)) looks.set(DEFAULT_LOOK_ID, DEFAULT_LOOK);
  return looks;
}

let looksDir = LOOKS_DIR;
const loaded = new Map<string, { stamp: number; looks: Map<string, Look> }>();

/** Point the server at another packs folder (tests); no argument puts the real one back. */
export function setLooksDir(dir: string = LOOKS_DIR): void {
  looksDir = dir;
}

/** The packs on disk, read again only when the folder itself changed (a pack added or removed). */
function currentLooks(): Map<string, Look> {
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
export function chooseLook(raw: string | undefined, looks: ReadonlyMap<string, Look>, warn: (message: string) => void = console.warn): Look {
  const fallback = looks.get(DEFAULT_LOOK_ID) ?? DEFAULT_LOOK;
  const wanted = raw?.trim();
  if (!wanted) return fallback;
  const found = THEME_WORD.test(wanted) ? looks.get(wanted) : undefined;
  if (found) return found;
  if (!warned.has(wanted)) {
    warned.add(wanted);
    warn(
      THEME_WORD.test(wanted)
        ? `[burrow] BURROW_THEME="${wanted}" names no look pack (have: ${[...looks.keys()].join(', ')}); using "${fallback.id}"`
        : `[burrow] BURROW_THEME is not a theme word (a-z, 0-9, "-"); using "${fallback.id}"`,
    );
  }
  return fallback;
}

/** The everyday look: what BURROW_THEME names, read on every call so a restart is the only thing it needs. */
export function activeLook(env: Record<string, string | undefined> = process.env): Look {
  return chooseLook(env.BURROW_THEME, currentLooks());
}
