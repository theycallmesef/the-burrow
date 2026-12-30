import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FrontPageView } from '../client/src/wall/front/FrontPageView.tsx';
import { KIT, KIT_ROOT, kitFiles } from '../client/src/wall/kit/kit.ts';
import { WallFacesProvider } from '../client/src/wall/people/faces.tsx';
import { fillEdition, fillIssue } from '../client/src/wall/front/front.ts';
import { setSkin } from '../client/src/skin.ts';
import { MESSENGER_FILES, MESSENGER_ROOT } from '../client/src/screens/OwleryMessenger.tsx';
import { LOOKS_DIR, loadLooks } from '../server/looks.ts';
import { lookBorrows } from '../tools/look-borrows.ts';
import { DEFAULT_SKIN, missingSkinKeys, resolveSkin, SKIN_KEYS } from '../shared/skin.ts';
import { themeTokens, tokensCss } from './fixtures/christmas-looks.ts';

const PACK = join(LOOKS_DIR, 'starwars');
const look = () => loadLooks(LOOKS_DIR).get('starwars')!;
const skin = () => resolveSkin(look().skin, undefined);

/** Words from the saga and the spell book: none may reach a scripture surface. */
const SAGA_WORDS = /\b(force|jedi|sith|mandalor\w*|armorer|droids?|credits?|clan|holo\w*|schematics?|protocols?|requisitions?|missions?)\b/i;
const SPELL_WORDS = /\b(spells?|wands?|potions?|witch\w*|owls?|cast\w*|wizard\w*|magic\w*)\b/i;

/** What no picture in the pack may hold: a script, a handler, a nested image or page, or a reference outside itself (the masthead's embedded font is a data: URL). */
const UNSAFE_SVG = /https?:\/\/(?!www\.w3\.org)|<script|<image|<foreignObject|href\s*=|\son\w+\s*=|url\((?!\s*["']?(?:#|data:))/i;

describe('the starwars look pack', () => {
  test('it is a pack, painting its own theme', () => {
    expect(look().theme).toBe('starwars');
    expect(look().title).toBeTruthy();
  });

  test('every name in the issue table shows where its default appears', () => {
    const s = skin();
    const same = (keys: (keyof typeof DEFAULT_SKIN)[], word: string) => {
      for (const key of keys) expect(s[key].toLowerCase()).toMatch(new RegExp(`\\b${word}`));
    };
    expect(s.houseName).toBe('Clan {surname}'); // readSkin fills in the surname
    expect(s.coinName).toBe('Credits');
    same(['keeper', 'theKeeper', 'theKeepersDesk', 'keepersDesk', 'navKeeper'], 'armorer');
    same(['tasks', 'navTasks'], 'mission');
    expect(s.zoneMode).toBe('Deploy');
    expect(s.theShop).toContain('requisition');
    same(['pensieve', 'thePensieve', 'navPensieve'], 'holocron');
    expect(s.onThisDay).toBe('archives'); // the polaroid caption is 190 px wide: the shortest word that still names the archive
    same(['owlery', 'theOwlery', 'navOwlery', 'dockOwlery'], 'comms');
    same(['letter', 'letters'], 'holo-message');
    same(['theMap', 'navMap'], 'schematic');
    same(['spell', 'spells'], 'protocol');
    same(['candle', 'candles'], 'power');
    expect(s.dailyTitle).toBe('The Holonet');
  });

  test('the Remembrall renders with no Star Wars skin words, and no spell words either', () => {
    const s = skin();
    for (const key of ['remembrall', 'theRemembrall', 'navRemembrall', 'theIlluminator', 'dockRemembrall'] as const) {
      expect(s[key]).not.toMatch(SAGA_WORDS);
      expect(s[key]).not.toMatch(SPELL_WORDS);
    }
    expect(s.theRemembrall).toBe('Memory verses');
  });

  test('every key the pack gives is a real skin key with a different word from the default', () => {
    for (const [key, value] of Object.entries(look().skin)) {
      expect(SKIN_KEYS as string[]).toContain(key);
      expect(value).not.toBe('');
    }
    // Words that equal the default are dead weight in the pack; houseName et al. differ too.
    const same = Object.entries(look().skin).filter(([key, value]) => DEFAULT_SKIN[key as keyof typeof DEFAULT_SKIN] === value).map(([key]) => key);
    expect(same).toEqual([]);
  });

  test('a {when} line reads with the day the server sends ("today", "3 days ago"): no "in" or "on" before it (#104)', () => {
    for (const s of [DEFAULT_SKIN, ...[...loadLooks(LOOKS_DIR).values()].map((l) => resolveSkin(l.skin, undefined))]) {
      for (const [key, value] of Object.entries(s)) {
        if (value.includes('{when}')) expect(`${key}: ${value}`).not.toMatch(/\b(in|on|at)\s+\{when\}/i);
      }
    }
  });

  test('it falls back on no Owlery key: every owlery… line is written in its own voice (#104)', () => {
    expect(missingSkinKeys(look().skin).filter((key) => key.startsWith('owlery'))).toEqual([]);
  });

  test('the portal ground is a quiet starfield (no grid, no nebula), and the wall keeps its own brighter --glow', () => {
    const css = readFileSync(join(PACK, 'tokens.css'), 'utf8');
    const hook = css.match(/:root\[data-theme="starwars"\] \[data-ground\] \{([^}]*)\}/)?.[1] ?? '';
    expect(hook).toContain('radial-gradient');
    expect(hook).not.toMatch(/linear-gradient|ellipse/);
    expect(hook).not.toMatch(/animation|transition/);
    expect(css).toMatch(/:root\[data-theme="starwars"\] \.app\.panel\.wall \{ --glow: rgba\(185,192,200,\.20\); \}/);
  });

  test('verse words read the pack\'s --scripture: a shipped serif that is not its display face, and no surface stamp', () => {
    const tokens = themeTokens('starwars', tokensCss());
    const scripture = tokens.get('--scripture');
    expect(scripture).toBeDefined();
    const first = (stack: string) => stack.split(',')[0]!.trim().replace(/['"]/g, '');
    expect(first(scripture!)).toBe('Source Serif 4');
    expect(first(scripture!)).not.toBe(first(tokens.get('--display')!));
    const css = readFileSync(join(PACK, 'tokens.css'), 'utf8');
    expect(css).toMatch(/font-family:\s*'Source Serif 4'[^}]*\/look\/fonts\/sourceserif4\.woff2'\)\s*format\('woff2'\)/);
    for (const file of ['sourceserif4', 'sourceserif4-italic']) {
      expect(readFileSync(join(PACK, 'art', 'look', 'fonts', `${file}.woff2`)).subarray(0, 4).toString('latin1'), file).toBe('wOF2');
    }
    expect(look().art.has('/look/fonts/sourceserif4.woff2')).toBe(true);
    expect(readFileSync(join(PACK, 'FONTS.md'), 'utf8')).toContain('sourceserif4.woff2');
    // The pack no longer overrides display, body or the wall's serif to keep scripture a serif.
    expect(css).not.toContain('data-surface');
    expect(css).not.toContain('.wall-verse');
    expect(css).not.toMatch(/Iowan|P052/);
  });

  test('the client reads var(--scripture) for every verse selector, and stamps no data-surface', () => {
    const verseSelectors: [string, string][] = [
      ['client/src/screens/remembrall/remembrall.css', '.ak-card'],
      ['client/src/screens/remembrall/remembrall.css', '.ak-mini > div'],
      ['client/src/screens/remembrall/remembrall.css', '.pe-verse-text'],
      ['client/src/screens/remembrall/remembrall.css', '.pe-front'],
      ['client/src/app.css', '.work .verse'],
      ['client/src/app.css', '.panel .pverse .t'],
      ['client/src/guided.css', '.guided-scripture'],
      ['client/src/wall/wall.css', '.wall-v'],
    ];
    for (const [file, selector] of verseSelectors) {
      const css = readFileSync(join(import.meta.dir, '..', file), 'utf8');
      const at = css.split('\n').findIndex((line) => line.startsWith(`${selector} {`));
      expect(at, `${file} has no rule for ${selector}`).toBeGreaterThanOrEqual(0);
      let block = '';
      for (const line of css.split('\n').slice(at)) { block += line; if (line.includes('}')) break; }
      const font = block.match(/font(?:-family)?:[^;}]*/)?.[0] ?? '';
      expect(font, `${file} ${selector}`).toContain('var(--scripture)');
      expect(font, `${file} ${selector}`).not.toMatch(/var\(--(display|body)\)/);
    }
    for (const file of ['client/src/App.tsx', 'client/src/app.css', 'client/src/screens/remembrall/remembrall.css', 'client/src/wall/wall.css']) {
      expect(readFileSync(join(import.meta.dir, '..', file), 'utf8'), file).not.toContain('data-surface');
    }
  });

  test('type is the pack\'s own: Orbitron, Exo 2, Share Tech Mono, from art/look/fonts, never a CDN', () => {
    const css = readFileSync(join(PACK, 'tokens.css'), 'utf8');
    const tokens = themeTokens('starwars', tokensCss());
    expect(tokens.get('--display')).toContain('Orbitron');
    expect(tokens.get('--body')).toContain('Exo 2');
    expect(tokens.get('--mono')).toContain('Share Tech Mono');
    expect(css).not.toMatch(/https?:\/\/|@import/i);
    for (const file of ['orbitron', 'exo2', 'sharetechmono']) {
      expect(existsSync(join(PACK, 'art', 'look', 'fonts', `${file}.woff2`))).toBe(true);
      expect(css).toContain(`/look/fonts/${file}.woff2`);
      expect(look().art.has(`/look/fonts/${file}.woff2`)).toBe(true);
    }
  });

  test('the wall ground is pure CSS: no image file, a 64 px and a 256 px grid', () => {
    const css = readFileSync(join(PACK, 'tokens.css'), 'utf8');
    const at = css.indexOf('.app.panel.wall');
    expect(at).toBeGreaterThan(0);
    const ground = css.slice(at);
    expect(ground).not.toMatch(/url\(/);
    expect(ground).toContain('64px 64px');
    expect(ground).toContain('256px 256px');
    expect(ground).toContain('radial-gradient(ellipse');
  });

  test('the pack ships all five messenger pictures at the default paths, as droid line art', () => {
    for (const file of MESSENGER_FILES) {
      const path = `${MESSENGER_ROOT}/${file}.svg`;
      // Same path as the default owl in client/public, so the server answers the droid ahead of it.
      expect(existsSync(join(import.meta.dir, '..', 'client', 'public', path)), `client/public${path}`).toBe(true);
      expect(look().art.has(path), path).toBe(true);
      const droid = readFileSync(join(PACK, 'art', path), 'utf8');
      expect(droid, path).toMatch(/^<svg [^>]*viewBox="0 0 (64 64|88 44)"/);
      expect(droid, path).toContain('currentColor');
      expect(droid, path).not.toMatch(UNSAFE_SVG);
      expect(droid, path).not.toBe(readFileSync(join(import.meta.dir, '..', 'client', 'public', path), 'utf8'));
    }
  });

  test('the pack draws every icon role itself: none is borrowed from the default look (#231)', () => {
    expect([...lookBorrows(look()).icons]).toEqual([]);
  });

  test('the credit chip, the brand marks, the place marks and the task pictures come from the pack, as SVG by their bytes', () => {
    const drawnGroups = kitFiles().filter((file) => /^(mark|task)\//.test(file));
    for (const name of ['koin.svg', 'koin.ground.svg', 'koin-small.svg', 'koin-small.ground.svg', 'masthead.svg', 'family.svg', ...drawnGroups]) {
      const path = `/wall/kit/${name}`;
      expect(look().art.has(path), path).toBe(true);
      const text = readFileSync(look().art.get(path)!, 'utf8');
      expect(text.trimStart().startsWith('<svg'), path).toBe(true);
      expect(text, path).not.toMatch(UNSAFE_SVG);
    }
    expect(readFileSync(look().art.get('/wall/kit/koin.svg')!, 'utf8')).toContain('Credits');
  });

  test('every weather picture is the pack\'s own, a surface and a ground version of each (#233)', () => {
    expect([...lookBorrows(look()).kit].filter((file) => file.startsWith('wx/'))).toEqual([]);
    for (const { key } of KIT.wx) {
      const [surface, ground] = [`${key}.svg`, `${key}.ground.svg`].map((file) => {
        const text = readFileSync(look().art.get(`${KIT_ROOT}/wx/${file}`)!, 'utf8');
        expect(text, file).toMatch(/^<svg [^>]*viewBox="/);
        expect(text, file).not.toMatch(UNSAFE_SVG);
        return text;
      });
      // The ground version carries the credit chip's cream edge, which lifts it off the gunmetal; the surface version needs none.
      expect(ground, key).toContain('stroke="#fff8ea"');
      expect(surface, key).not.toContain('#fff8ea');
    }
  });

  test('every shop reward picture is the pack\'s own, a surface and a ground version of each (#234)', () => {
    expect([...lookBorrows(look()).kit].filter((file) => file.startsWith('shop/'))).toEqual([]);
    for (const { key } of KIT.shop) {
      const [surface, ground] = [`${key}.svg`, `${key}.ground.svg`].map((file) => {
        const text = readFileSync(look().art.get(`${KIT_ROOT}/shop/${file}`)!, 'utf8');
        expect(text, file).toMatch(/^<svg [^>]*viewBox="/);
        expect(text, file).not.toMatch(UNSAFE_SVG);
        return text;
      });
      // The ground version carries the credit chip's cream edge, which lifts it off the gunmetal; the surface version needs none.
      expect(ground, key).toContain('stroke="#fff8ea"');
      expect(surface, key).not.toContain('#fff8ea');
    }
  });

  test('the shell keeps the wall\'s skin: a signed-out session carries none and must not reset it', () => {
    const app = readFileSync(join(import.meta.dir, '..', 'client', 'src', 'App.tsx'), 'utf8');
    expect(app).toMatch(/if \(s\.user\) setSkin\(s\.skin\);/);
    expect(app).not.toMatch(/setBranding\(s\.branding\); setSkin\(s\.skin\)/);
  });

  describe('the Holonet (idle front page)', () => {
    const NOW = new Date('2026-11-22T20:30:00Z');
    const draw = () => renderToStaticMarkup(createElement(WallFacesProvider, {
      people: [],
      children: createElement(FrontPageView, { panel: null, now: NOW, lost: null, lead: null, timers: [], onOpen: () => {} }),
    }));
    const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

    test('the dateline reads "Bulletin no. N" and "<part of day> cycle" under the pack, and "Vol. · No." under the default', () => {
      expect(fillIssue(skin().frontIssue, NOW)).toBe('Bulletin no. 326');
      expect(fillEdition(skin().frontEdition, 'Morning')).toBe('Morning cycle');
      setSkin(skin());
      try {
        const html = text(draw());
        expect(html).toContain('Bulletin no. 326');
        expect(html).not.toContain('Vol. I');
      } finally { setSkin(null); }
      const plain = text(draw());
      expect(plain).toContain('Vol. I · No. 326');
    });

    test('the masthead art is the holo title with an emitter each side, its font embedded and no outside reference', () => {
      const svg = readFileSync(look().art.get('/wall/kit/masthead.svg')!, 'utf8');
      expect(svg).toContain('THE HOLONET');
      expect(svg).toContain('data:font/woff2;base64,'); // an <img> cannot reach the page's fonts
      expect(svg.match(/<polygon points="50,2 92,26/g)?.length).toBe(2);
      expect(svg).not.toMatch(/<rect[^>]*width="1800"/); // glass shows through, no painted ground
    });

    test('the pack re-points the paper at holo light-on-glass, with scanlines over the photograph', () => {
      const css = readFileSync(join(PACK, 'tokens.css'), 'utf8');
      const paper = css.match(/\.wall-front-paper \{([^}]*)\}/)![1]!;
      expect(paper).toContain('--news-paper:   var(--holo-glass)');
      expect(paper).toContain('--news-ink:     var(--holo-ink)');
      expect(css).toMatch(/\.wall-front-dline \{[^}]*white-space: nowrap/); // one line, never wrapped
      expect(paper).not.toMatch(/--bg:|--gold-ink:/); // no global token re-pointed
      expect(css).toMatch(/\.wall-front-screen \{[^}]*repeating-linear-gradient\(0deg/);
    });

    test('holo text on the glass keeps WCAG AA (4.5:1)', () => {
      const tokens = themeTokens('starwars', readFileSync(join(PACK, 'tokens.css'), 'utf8'));
      const lum = (hex: string) => {
        const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
      };
      const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x! + 0.05) / (y! + 0.05); };
      const ground = tokens.get('--holo-ground')!;
      for (const key of ['--holo', '--holo-amber', '--holo-ink', '--holo-ink-2']) {
        expect(ratio(tokens.get(key)!, ground), key).toBeGreaterThanOrEqual(4.5);
      }
    });
  });
});
