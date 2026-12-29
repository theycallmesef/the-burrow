#!/usr/bin/env bun
/**
 * `bun run contact-sheet`: writes var/contact-sheets/<look>.html for every look, one page showing every
 * icon role and every kit picture in that look, on the portal's ground and on the wall's, with what the
 * look borrows from the default look marked. Each page holds its own styles, fonts and pictures, so it
 * opens from disk and can be sent to someone.
 *
 * The grounds are the app's own stylesheets and the icons its own component, so the sheet shows what the
 * screens show.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Icon } from '../client/src/icons.tsx';
import { setLookIcons } from '../client/src/look-icons.ts';
import { KIT_ROOT, kitFiles } from '../client/src/wall/kit/kit.ts';
import { loadLooks, LOOKS_DIR, type LookPack } from '../server/looks.ts';
import { ICON_ROLE_NAMES, ICON_ROLES } from '../shared/icon-roles.ts';
import { borrowCounts, lookBorrows, type Borrows } from './look-borrows.ts';

const ROOT = resolve(import.meta.dir, '..');
const PUBLIC_DIR = join(ROOT, 'client', 'public');
const SHEETS_DIR = join(ROOT, 'var', 'contact-sheets');

/** The app's styles that paint the two grounds, the icons and the front page's paper. An `@import` in them is ignored here. */
const APP_CSS = ['design/tokens.css', 'client/src/app.css', 'client/src/wall/wall.css', 'client/src/wall/front/wall-front.css'];

/** The sheet's own layout. `.sheet-wall` lets the wall's fixed stage grow with its tiles. */
const SHEET_CSS = `
.app.sheet-ground { min-height: 0; padding: 32px; color: var(--on-bg); overflow: clip; }
.app.panel.wall.sheet-ground { position: relative; left: 0; top: 0; width: auto; height: auto; padding: 32px; user-select: text; -webkit-user-select: text; }
.sheet-body { position: relative; z-index: 1; }
.sheet-body h1, .sheet-body h2, .sheet-body h3 { font-family: var(--display); margin: 0 0 12px; color: var(--on-bg); }
.sheet-body h3 { margin-top: 32px; }
.sheet-body p { margin: 0 0 24px; font-size: 16px; color: var(--on-bg-2); }
.sheet-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 20px; }
.sheet-tile { margin: 0; display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; }
.sheet-tile.sheet-wide { grid-column: 1 / -1; }
.sheet-art { display: grid; place-items: center; min-height: 128px; width: 100%; }
.sheet-tile svg.sheet-icon { width: 48px; height: 48px; }
.sheet-art img { display: block; width: 104px; height: 104px; }
.sheet-card { background: var(--surface); border: var(--border) solid var(--line); border-radius: var(--radius); }
.wall-front-paper.sheet-paper { position: relative; left: 0; top: 0; width: 100%; height: auto; padding: 12px; display: grid; }
.sheet-paper img { width: 100%; max-width: 1400px; height: auto; }
.sheet-tile figcaption { position: relative; font-size: 14px; line-height: 1.35; color: var(--on-bg); overflow-wrap: anywhere; }
.sheet-tile small { display: block; font-size: 14px; color: var(--on-bg-2); }
.sheet-borrowed { display: inline-block; margin-top: 4px; padding: 2px 10px; border: 2px dashed var(--on-accent); border-radius: var(--radius-pill); font-weight: 700; color: var(--on-accent); }
`;

const MIME: Record<string, string> = {
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

/** Every served art path a page or stylesheet names, replaced by the file itself: the look's own first, then the default's. */
function inlineArt(html: string, look: LookPack): string {
  return html.replace(/(src="|url\(\s*(?:&quot;|["'])?)(\/[^"'&)?#\s]+)/g, (whole, before: string, path: string) => {
    const type = MIME[extname(path).toLowerCase()];
    if (!type || path.includes('..')) return whole;
    const file = look.art.get(path) ?? join(PUBLIC_DIR, path);
    return existsSync(file) ? `${before}data:${type};base64,${readFileSync(file).toString('base64')}` : whole;
  });
}

function Tile({ name, note, borrowed, wide, children }: { name: string; note?: string; borrowed: boolean; wide?: boolean; children: ReactNode }) {
  return (
    <figure className={wide ? 'sheet-tile sheet-wide' : 'sheet-tile'} data-name={name}>
      {children}
      <figcaption>
        {name}
        {note && <small>{note}</small>}
        {borrowed && <div><span className="sheet-borrowed">borrowed</span></div>}
      </figcaption>
    </figure>
  );
}

/** A kit picture on what the wall draws it on: the ground, the front page's paper for its masthead, or a card. Low priority, or React adds a preload link to the served file. */
function KitTile({ file, borrowed }: { file: string; borrowed: boolean }) {
  const masthead = file === 'masthead.svg';
  const on = file.endsWith('.ground.svg') ? 'sheet-art' : masthead ? 'wall-front-paper sheet-paper' : 'sheet-art sheet-card';
  return (
    <Tile name={file} borrowed={borrowed} wide={masthead}>
      <div className={on}><img src={`${KIT_ROOT}/${file}`} alt="" fetchPriority="low" /></div>
    </Tile>
  );
}

function Pictures({ title, borrows }: { title: string; borrows: Borrows }) {
  return (
    <>
      <h2>{title}</h2>
      <h3>Icons</h3>
      <div className="sheet-grid">
        {ICON_ROLE_NAMES.map((role) => (
          <Tile key={role} name={role} note={ICON_ROLES[role]} borrowed={borrows.icons.has(role)}>
            <div className="sheet-art"><Icon name={role} className="i sheet-icon" /></div>
          </Tile>
        ))}
      </div>
      <h3>Kit pictures</h3>
      <div className="sheet-grid">
        {kitFiles().map((file) => <KitTile key={file} file={file} borrowed={borrows.kit.has(file)} />)}
      </div>
    </>
  );
}

function Sheet({ look, css }: { look: LookPack; css: string }) {
  const borrows = lookBorrows(look);
  return (
    <html lang="en" data-theme={look.theme}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`${look.title}: contact sheet`}</title>
        <style dangerouslySetInnerHTML={{ __html: css }} />
      </head>
      <body>
        <section className="app sheet-ground" data-sheet="portal">
          <div data-ground />
          <div className="sheet-body">
            <h1>{look.title}</h1>
            <p>{`Look ${look.id}: ${borrowCounts(borrows)}.`}</p>
            <Pictures title="On the portal ground" borrows={borrows} />
          </div>
        </section>
        <section className="app panel wall sheet-ground" data-sheet="wall">
          <div className="sheet-body"><Pictures title="On the wall ground" borrows={borrows} /></div>
        </section>
      </body>
    </html>
  );
}

/** One look's contact sheet, as a whole HTML page. `dir` is the packs folder the look came from. */
export function contactSheet(look: LookPack, dir: string = LOOKS_DIR): string {
  const own = join(dir, look.id, 'tokens.css');
  const css = [...APP_CSS.map((file) => join(ROOT, file)), ...(existsSync(own) ? [own] : [])].map((file) => readFileSync(file, 'utf8'));
  setLookIcons(look.icons);
  try {
    const html = renderToStaticMarkup(<Sheet look={look} css={[...css, SHEET_CSS].join('\n').replaceAll('</style', '<\\/style')} />);
    return `<!doctype html>\n${inlineArt(html, look)}\n`;
  } finally {
    setLookIcons(null);
  }
}

/** Writes `<out>/<look>.html` for every look under `dir`; answers the files, by look id. */
export function writeContactSheets(out: string = SHEETS_DIR, dir: string = LOOKS_DIR): string[] {
  mkdirSync(out, { recursive: true });
  return [...loadLooks(dir).values()].sort((a, b) => a.id.localeCompare(b.id)).map((look) => {
    const file = join(out, `${look.id}.html`);
    writeFileSync(file, contactSheet(look, dir));
    return file;
  });
}

if (import.meta.main) {
  for (const file of writeContactSheets()) console.log(relative(ROOT, file));
}
