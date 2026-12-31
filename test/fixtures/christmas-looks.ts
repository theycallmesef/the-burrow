import { existsSync, readdirSync, readFileSync } from 'node:fs';

const TOKENS_PATH = new URL('../../design/tokens.css', import.meta.url);
const LOOKS_PATH = new URL('../../design/looks/', import.meta.url);

/**
 * design/tokens.css as it is on disk now, followed by every look pack's own
 * tokens.css (design/looks/<id>/tokens.css), so a sweep over the themes covers
 * a new pack the moment its folder exists.
 */
export function tokensCss(looksDir: URL = LOOKS_PATH): string {
  const packs = readdirSync(looksDir)
    .sort()
    .map((id) => new URL(`${id}/tokens.css`, looksDir))
    .filter((url) => existsSync(url))
    .map((url) => readFileSync(url, 'utf8'));
  return [readFileSync(TOKENS_PATH, 'utf8'), ...packs].join('\n');
}

/** Every `data-theme` that has its own block in tokens.css, in file order. Never empty. */
export function tokenThemes(tokens: string = tokensCss()): string[] {
  const themes = [...new Set([...tokens.matchAll(/:root\[data-theme="([\w-]+)"\]/g)].map((match) => match[1]!))];
  if (themes.length === 0) throw new Error('design/tokens.css declares no theme');
  return themes;
}

/**
 * One theme's block body: the text between its selector's `{` and the first
 * closing brace at the start of a line. Throws when the theme has no block.
 */
export function themeBlock(theme: string, tokens: string = tokensCss()): string {
  const at = tokens.indexOf(`:root[data-theme="${theme}"]`);
  if (at < 0) throw new Error(`design/tokens.css has no block for ${theme}`);
  const open = tokens.indexOf('{', at);
  const close = tokens.indexOf('\n}', open);
  if (open < 0 || close < 0) throw new Error(`design/tokens.css: the ${theme} block is not closed`);
  return tokens.slice(open + 1, close);
}

/** Every `--name: value` in a block's body, comments removed. */
function declarations(block: string): Map<string, string> {
  const body = block.replace(/\/\*[\s\S]*?\*\//g, '');
  return new Map([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1]!, match[2]!.trim()]));
}

/** Every `--name: value` in one theme's block, comments removed. */
export function themeTokens(theme: string, tokens: string = tokensCss()): Map<string, string> {
  return declarations(themeBlock(theme, tokens));
}

/** Every `--name: value` in the shared `:root` block, which a theme's own values lie over. */
export function sharedTokens(): Map<string, string> {
  const tokens = readFileSync(TOKENS_PATH, 'utf8');
  const open = tokens.indexOf(':root {');
  const close = tokens.indexOf('\n}', open);
  if (open < 0 || close < 0) throw new Error('design/tokens.css has no shared :root block');
  return declarations(tokens.slice(open + ':root {'.length, close));
}

/** One colour token of one theme, as `#rrggbb`. Throws when it is missing or not a six-digit hex. */
export function themeHex(theme: string, name: string, tokens: string = tokensCss()): string {
  const key = name.startsWith('--') ? name : `--${name}`;
  const value = themeTokens(theme, tokens).get(key);
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${theme} ${key} is not a six-digit hex colour: ${value}`);
  return value;
}

/** The three Christmas looks' themes, which every sweep must include. */
export const CHRISTMAS_THEMES = ['christmas', 'christmas-evergreen', 'christmas-gingerbread'] as const;
