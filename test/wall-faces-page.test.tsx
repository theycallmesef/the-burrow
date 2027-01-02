/**
 * The parents' Faces page (run ISA wall-kit F1, ISC-11,
 * ISC-12, plus one line of names under each person on Alex's call of 2026-11-22): the family with a
 * face or a letter each, the library chooser, and the names line. Mounted in
 * the hook harness against a stubbed `facesApi`. Every name and id is made up.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Chooser, FacesSection, NamesLine, READY as SECTION } from '../client/src/screens/wall-settings/FacesSection.tsx';
import { facesApi, lineFromNames, nameAt, namesFit, namesFromLine, type FacesPage } from '../client/src/screens/wall-settings/faces-api.ts';
import { WALL_SETTINGS_SECTIONS, wallSettingsPage } from '../client/src/screens/wall-settings/sections.ts';
import type { FacesPage as ServerFacesPage } from '../server/modules/pensieve/faces.ts';
import { element, mounted } from './fixtures/prayer-session-harness.ts';
import { STRESS } from './fixtures/stress-family.ts';
import { on } from './fixtures/stress-screen.ts';
import { LIMITS } from '../shared/limits.ts';
import { installTinyDom } from './fixtures/tiny-dom.ts';

const ROOT = join(import.meta.dir, '..');
const source = (path: string) => readFileSync(join(ROOT, path), 'utf8');

describe('the section is on, for a parent only', () => {
  test('the hub lists Faces and its address is a page for a parent alone', () => {
    expect(SECTION).toBe(true);
    expect(WALL_SETTINGS_SECTIONS.find((section) => section.id === 'faces')?.ready).toBe(true);
    expect(wallSettingsPage('/wall-settings', ['faces'])).toBe('hub');
    expect(wallSettingsPage('/wall-settings/faces', ['faces'])).toBe('faces');
    expect(wallSettingsPage('/wall-settings/faces', [])).toBeNull();
  });
});


type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const SAME: true = true satisfies Exact<FacesPage, ServerFacesPage>;

const PAGE: FacesPage = {
  library_connected: true,
  people: [
    { id: 'u-hal', name: 'Hal', names: ['Hal'], first_name_only: true, photo: '11111111-1111-4111-8111-111111111111', face: '/api/m/pensieve/person/11111111-1111-4111-8111-111111111111/face' },
    { id: 'u-cora', name: 'Cora', names: ['Cora', 'Corky'], first_name_only: false, photo: null, face: null },
  ],
  library: [
    { id: '11111111-1111-4111-8111-111111111111', name: 'Hal', face: '/api/m/pensieve/person/11111111-1111-4111-8111-111111111111/face' },
    { id: '22222222-2222-4222-8222-222222222222', name: 'Cora', face: '/api/m/pensieve/person/22222222-2222-4222-8222-222222222222/face' },
  ],
};

function harness(answers: { page?: () => Promise<FacesPage> } = {}) {
  const sent: string[] = [];
  const real = { ...facesApi };
  facesApi.page = answers.page ?? (async () => { sent.push('page'); return PAGE; });
  facesApi.choose = async (userId, personId) => { sent.push(`choose ${userId} ${personId}`); return { ...PAGE, people: PAGE.people.map((p) => p.id === userId ? { ...p, photo: personId, face: personId ? `/f/${personId}` : null } : p) }; };
  facesApi.names = async (userId, names) => { sent.push(`names ${userId} ${names.join('|')}`); return { ...PAGE, people: PAGE.people.map((p) => p.id === userId ? { ...p, names, first_name_only: names.length === 0 } : p) }; };
  const went: string[] = [];
  const ui = mounted(() => FacesSection({ me: { id: 'u-hal', role: 'admin' } as never, go: (href) => { went.push(href); } }));
  return { sent, went, ui, restore: () => Object.assign(facesApi, real) };
}

describe('the parents\' Faces page (ISC-11, ISC-12)', () => {
  test('its answer is the server\'s page, typed the same on both sides', () => {
    expect(SAME).toBe(true);
  });

  test('the family, each with their face or letter, "Photo" or "Letter" in words, Change or Choose, and their names on one line', async () => {
    const h = harness();
    try {
      expect(renderToStaticMarkup(h.ui.render())).toContain('Opening the faces');
      h.ui.render();
      await h.ui.flush();
      const html = renderToStaticMarkup(h.ui.render());
      expect(h.sent).toEqual(['page']);
      expect(html).toContain('aria-label="Faces"');
      expect(html).not.toContain('<h1');
      expect(html).toMatch(/data-face-person="u-hal">.*<img src="\/api\/m\/pensieve\/person\/1{8}-[^"]+\/face" alt=""\/>.*<b>Hal<\/b><span>Photo<\/span>.*Change/s);
      expect(html).toMatch(/data-face-person="u-cora">.*<b aria-hidden="true">C<\/b>.*<b>Cora<\/b><span>Letter<\/span>.*Choose/s);
      expect(html).toContain('value="Cora, Corky"');
      expect(html.match(/<label for="wsf-names-[^"]+">Goes by<\/label>/g)).toHaveLength(2);
      expect(html).toContain('Their first name. Add nicknames with commas.');
    } finally {
      h.restore();
      h.ui.close();
    }
  });

  test('a line of names is saved as its names, split on commas', async () => {
    expect(namesFromLine(' Cora ,  Corky,, Cora  Bee ')).toEqual(['Cora', 'Corky', 'Cora Bee']);
    expect(lineFromNames(['Cora', 'Corky'])).toBe('Cora, Corky');
    const h = harness();
    try {
      h.ui.render();
      await h.ui.flush();
      const line = element(h.ui.render(), (c) => c.type === NamesLine && c.props.person.id === 'u-cora')!;
      expect(await line.props.onSave('Cora, Corky, Bean')).toBeNull();
      expect(h.sent).toEqual(['page', 'names u-cora Cora|Corky|Bean']);
      const again = element(h.ui.render(), (c) => c.type === NamesLine && c.props.person.id === 'u-cora')!;
      expect(again.props.person.names).toEqual(['Cora', 'Corky', 'Bean']);
    } finally {
      h.restore();
      h.ui.close();
    }
  });

  test('a refused line says why, in the server\'s words', async () => {
    const h = harness();
    try {
      h.ui.render();
      await h.ui.flush();
      facesApi.names = async () => { throw new Error('"Mom" is everyone\'s mom, so it never picks out one person.'); };
      const line = element(h.ui.render(), (c) => c.type === NamesLine && c.props.person.id === 'u-cora')!;
      expect(await line.props.onSave('Mom')).toContain('never picks out one person');
    } finally {
      h.restore();
      h.ui.close();
    }
  });

  test('Choose opens the library: one tap picks a face, and "Use the letter" goes back', async () => {
    const h = harness();
    try {
      h.ui.render();
      await h.ui.flush();
      const cora = element(h.ui.render(), (c) => c.props?.['data-face-person'] === 'u-cora')!;
      const row = element(cora, (c) => c.props?.className === 'wsf-row')!;
      expect(renderToStaticMarkup(row)).toContain('Choose');
      row.props.onClick();
      const chooser = element(h.ui.render(), (c) => c.type === Chooser)!;
      expect(chooser.props.person.id).toBe('u-cora');
      const html = renderToStaticMarkup(chooser);
      expect(html).toContain("<h2>Cora&#x27;s face</h2>");
      expect(html).toContain('2 people');
      expect(html).toContain('aria-pressed="true"'); // the letter is what she shows now
      expect(html).toContain('Showing the letter');
      chooser.props.onPick('22222222-2222-4222-8222-222222222222');
      await Bun.sleep(0);
      expect(h.sent).toEqual(['page', 'choose u-cora 22222222-2222-4222-8222-222222222222']);
      const picked = renderToStaticMarkup(element(h.ui.render(), (c) => c.type === Chooser)!);
      expect(picked).toMatch(/aria-pressed="true"[^>]*data-face-choice="22222222-[^"]+"[^>]*>.*<span class="wsf-chosen">chosen<\/span>/s);
      expect(picked).toContain('Use the letter');
      element(h.ui.render(), (c) => c.type === Chooser)!.props.onPick(null);
      await Bun.sleep(0);
      expect(h.sent.at(-1)).toBe('choose u-cora null');
      element(h.ui.render(), (c) => c.type === Chooser)!.props.onBack();
      expect(element(h.ui.render(), (c) => c.type === Chooser)).toBeNull();
    } finally {
      h.restore();
      h.ui.close();
    }
  });

  test('an older answer never replaces a newer one', async () => {
    const h = harness();
    try {
      h.ui.render();
      await h.ui.flush();
      const names = (page: FacesPage) => page.people.find((p) => p.id === 'u-cora')!.names;
      const withNames = (list: string[]): FacesPage => ({ ...PAGE, people: PAGE.people.map((p) => p.id === 'u-cora' ? { ...p, names: list } : p) });
      // The first save is held; the second is asked after it and answers first.
      let release: (page: FacesPage) => void = () => {};
      facesApi.names = (_id, list) => list[1] === 'Slow'
        ? new Promise<FacesPage>((resolve) => { release = resolve; })
        : Promise.resolve(withNames(list));
      const line = () => element(h.ui.render(), (c) => c.type === NamesLine && c.props.person.id === 'u-cora')!;
      const slow = line().props.onSave('Cora, Slow');
      await line().props.onSave('Cora, Fast');
      expect(line().props.person.names).toEqual(['Cora', 'Fast']);
      release(withNames(['Cora', 'Slow']));
      await slow;
      expect(line().props.person.names).toEqual(['Cora', 'Fast']);
      expect(names(PAGE)).toEqual(['Cora', 'Corky']);
    } finally {
      h.restore();
      h.ui.close();
    }
  });

  test('avatar image failure falls back to the letter, and an actively edited nickname draft is not overwritten when a previous save resolves', async () => {
    const dom = installTinyDom();
    const real = { ...facesApi };
    try {
      const { createRoot } = await import('react-dom/client');
      const { act } = await import('react');
      const root = createRoot(dom.container as unknown as HTMLElement);
      let resolveSlow: ((p: FacesPage) => void) | null = null;
      facesApi.page = async () => PAGE;
      facesApi.names = (_userId, list) => new Promise<FacesPage>((resolve) => {
        resolveSlow = () => resolve({
          ...PAGE,
          people: PAGE.people.map((p) => (p.id === 'u-cora' ? { ...p, names: list, first_name_only: false } : p)),
        });
      });

      await act(async () => { root.render(createElement(FacesSection, { me: { id: 'u-hal', role: 'admin' } as never, go: () => {} })); });
      await act(async () => { await Promise.resolve(); });

      // Hal's avatar image falls back to initial 'H' on error.
      const halCard = dom.container.querySelector('[data-face-person="u-hal"]')!;
      const img = halCard.querySelector('img')!;
      expect(img).not.toBeNull();
      const err = img.listeners.find((l) => l.type === 'error');
      expect(err).toBeDefined();
      await act(async () => { (err!.fn as (e: unknown) => void)({ type: 'error', target: img }); });
      expect(halCard.querySelector('img')).toBeNull();
      expect(halCard.querySelector('b')?.textContent).toBe('H');

      // User submits 'Cora, Corky, Bean', then keeps typing ', Bee' while save is in flight.
      const reactProps = <T,>(el: unknown) => Object.entries(el as object).find(([key]) => key.startsWith('__reactProps$'))![1] as T;
      const coraCard = dom.container.querySelector('[data-face-person="u-cora"]')!;
      const input = coraCard.querySelector('[id="wsf-names-u-cora"]') as unknown as {
        value: string; attributes: Map<string, string>;
      };
      const form = coraCard.querySelector('form')!;
      const setInput = (text: string) => {
        input.value = text;
        reactProps<{ onChange: (e: unknown) => void }>(input).onChange({ target: input, currentTarget: { value: text } });
      };
      await act(async () => { setInput('Cora, Corky, Bean'); });
      await act(async () => {
        reactProps<{ onSubmit: (e: unknown) => void }>(form).onSubmit({ preventDefault: () => {}, target: form, currentTarget: form });
      });
      await act(async () => { setInput('Cora, Corky, Bean, Bee'); });

      // Previous save resolves with ['Cora', 'Corky', 'Bean']: the active draft ', Bee' stays intact.
      await act(async () => { resolveSlow!(PAGE); await Promise.resolve(); });
      expect(input.attributes.get('value') ?? reactProps<{ value: string }>(input).value).toBe('Cora, Corky, Bean, Bee');

      await act(async () => { root.unmount(); });
    } finally {
      Object.assign(facesApi, real);
      dom.restore();
    }
  });

  test('the page\'s files hold no colour literal and no text under 20 px', () => {
    const css = source('client/src/screens/wall-settings/faces.css').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|\b(white|black)\b(?!-)/i);
    expect([...css.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1])).filter((n) => n < 20)).toEqual([]);
    expect([...css.matchAll(/min-(?:height|width):\s*(\d+)px/g)].map((m) => Number(m[1])).filter((n) => n < 64)).toEqual([]);
  });

  test('on a phone the "Goes by" label takes its own line, so the names input has the row (fix round, digest section 3)', () => {
    // Measured in Chrome before this rule: the input was 28 px wide at 320 px and 54 px at 390 px; after it,
    // 168 and 166. This pins the rule that gives it the room.
    const css = source('client/src/screens/wall-settings/faces.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
    const phone = css.match(/@media \(max-width: 480px\) \{(.*?\}) \}/)?.[1] ?? '';
    expect(phone).toContain('.wsf-names { grid-template-columns: minmax(0, 1fr) auto; }');
    expect(phone).toContain('.wsf-names label { grid-column: 1 / -1; }');
    expect(css).toMatch(/@media \(max-width: 360px\) \{ \.wsf-names \{ padding-left: 0; \} \}/);
  });

  test('a long name keeps the row and sends Choose to the line under it, never beneath the button (#165)', async () => {
    // Measured in Chrome at 390 px: "Featherstonehaugh" is wider than the column beside Choose. The ring and the name are
    // one item whose basis is its widest word, so the button wraps when that word needs its room. A short name's row is as
    // it was from 360 px up; at 320 even "Letter" is wider than that column, so there every button wraps.
    const h = harness({ page: async () => ({ ...PAGE, people: [{ ...PAGE.people[1]!, name: STRESS.longestName }] }) });
    try {
      h.ui.render();
      await h.ui.flush();
      const row = element(h.ui.render(), (c) => c.props?.className === 'wsf-row')!;
      const html = renderToStaticMarkup(row);
      expect(html).toMatch(/<span class="wsf-ident"><span class="wsf-ring">.*<span class="wsf-who"><b>[^<]+<\/b><span>Letter<\/span><\/span><\/span><span class="wsf-btn">Choose<\/span>/s);
      expect(html).toContain(`<b>${STRESS.longestName}</b>`);
    } finally {
      h.restore();
      h.ui.close();
    }
    const css = source('client/src/screens/wall-settings/faces.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = (selector: string) => css.split('}').find((part) => part.split('{')[0]!.trim() === selector)?.split('{')[1] ?? '';
    expect(rule('.wsf-row')).toContain('flex-wrap: wrap');
    expect(rule('.wsf-ident')).toMatch(/flex: 1 1 min-content; min-width: 0/);
    expect(rule('.wsf-row .wsf-btn')).toContain('margin-left: auto');
    expect(rule('.wsf-who b')).toContain('overflow-wrap: break-word');
    // The chooser Choose opens says the same name twice, in its title and its preview.
    expect(rule('.wsf-title h2')).toContain('overflow-wrap: break-word');
    expect(rule('.wsf-preview b')).toContain('overflow-wrap: break-word');
    expect(rule('.wsf-names input')).toContain('text-overflow: ellipsis');
  });
});

describe('one name stops at its limit, with the "n left" hint (#295)', () => {
  test('the name the caret sits in, and whether a line still fits', () => {
    expect(nameAt('Cora, Corky , Bean', 0)).toBe('Cora');
    expect(nameAt('Cora, Corky , Bean', 8)).toBe('Corky');
    expect(nameAt('Cora, Corky , Bean', 18)).toBe('Bean');
    const at = 'x'.repeat(LIMITS.face_name);
    expect(namesFit('', `Cora, ${at}`)).toBe(true);
    expect(namesFit(`Cora, ${at}`, `Cora, ${at}x`)).toBe(false);
    // A longer name from before may stay, or get shorter, but never longer.
    const old = 'y'.repeat(LIMITS.face_name + 3);
    expect(namesFit(old, `${old}, Bean`)).toBe(true);
    expect(namesFit(old, old.slice(1))).toBe(true);
    expect(namesFit(old, `${old}y`)).toBe(false);
  });

  test('mounted: the names input takes no name past the limit and says how many are left', async () => {
    const dom = installTinyDom();
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');
    const root = createRoot(dom.container as unknown as HTMLElement);
    const person = PAGE.people.find((p) => p.id === 'u-cora')!;
    const input = () => dom.container.querySelectorAll('input')[0]!;
    const type = (value: string) => act(async () => { on(input()).onChange!({ currentTarget: { value, selectionStart: value.length } }); });
    const left = () => dom.container.querySelectorAll('[data-left="face_name"]')[0]?.textContent?.trim() ?? null;
    try {
      await act(async () => { root.render(createElement(NamesLine, { person, busy: false, onSave: async () => null })); });
      expect(left()).toBeNull();
      const at = `Cora, ${'B'.repeat(LIMITS.face_name - 3)}`;
      await type(at);
      expect(left()).toBe('3 left');
      await type(`Cora, ${'B'.repeat(LIMITS.face_name)}`);
      expect(left()).toBe('0 left');
      await type(`Cora, ${'B'.repeat(LIMITS.face_name + 1)}`);
      expect(on(input()).value as unknown).toBe(`Cora, ${'B'.repeat(LIMITS.face_name)}`);
      await type(`Cora, ${'B'.repeat(LIMITS.face_name)}, Be`);
      expect(left()).toBeNull();
    } finally {
      await act(async () => { root.unmount(); });
      dom.restore();
    }
  });
});
