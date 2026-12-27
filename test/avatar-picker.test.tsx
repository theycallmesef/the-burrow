// The avatar picker (#197; approved mockup design/mockups/family-profiles.html, #196): the look's badges first,
// then the picked emoji, then a field for any emoji; and the Keeper's Desk, where it is used first.
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AvatarPicker } from '../client/src/AvatarPicker.tsx';
import { setBadges } from '../client/src/badges.ts';
import type { AdminPerson } from '../client/src/api.ts';
import { formFrom, PersonFields, personDraft } from '../client/src/screens/Admin.tsx';
import { setSkin } from '../client/src/skin.ts';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { loadLooks, LOOKS_DIR } from '../server/looks.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { isOneEmoji } from '../shared/glyph.ts';
import { DEFAULT_SKIN } from '../shared/skin.ts';
import { element, mounted } from './fixtures/prayer-session-harness.ts';

const starwars = () => loadLooks(LOOKS_DIR).get('starwars')!.badges;
const cleanups: (() => void)[] = [];
afterEach(() => { setBadges(null); setSkin(null); for (const c of cleanups.splice(0)) c(); });

const draw = (value: string) => renderToStaticMarkup(createElement(AvatarPicker, { value, onChange: () => {} }));
const radios = (html: string) => [...html.matchAll(/<input[^>]*type="radio"[^>]*>/g)].map((m) => ({
  value: /value="([^"]*)"/.exec(m[0])![1]!, name: /name="([^"]*)"/.exec(m[0])![1]!, checked: m[0].includes('checked'),
}));

/** The picker with its state live, holding the value a form would. */
function live(value: string) {
  const picked: string[] = [];
  const ui = mounted(() => AvatarPicker({ value: picked.at(-1) ?? value, onChange: (next) => { picked.push(next); } }));
  cleanups.push(() => ui.close());
  const find = (matches: Parameters<typeof element>[1]) => element(ui.render(), matches)!;
  const field = () => find((c) => c.props.type === 'text');
  return {
    picked,
    html: () => renderToStaticMarkup(ui.render()),
    toggle: () => find((c) => c.type === 'button').props.onClick(),
    type: (text: string) => field().props.onChange({ currentTarget: { value: text } }),
    leave: () => field().props.onBlur(),
    submitRefused: () => field().props.onInvalid(),
    choose: (glyph: string) => {
      const radio = find((c) => c.props.type === 'radio' && c.props.value === glyph);
      radio.props.onClick();
      if (!radio.props.checked) radio.props.onChange();
    },
  };
}

describe('what the picker offers', () => {
  test('a look with badges: its badges first, each labelled, then about 40 emoji, all one radio group', () => {
    setBadges(starwars());
    const html = draw('🦊');
    const all = radios(html);
    expect(all.slice(0, 8).map((r) => r.value)).toEqual(Object.keys(starwars()).map((id) => `badge:${id}`));
    expect(all.slice(8).some((r) => r.value.startsWith('badge:'))).toBe(false);
    expect(all.length - 8).toBe(40);
    expect(new Set(all.map((r) => r.name)).size).toBe(1);
    expect(html).toContain('alt="Trooper helmet"');
    expect(html.indexOf(DEFAULT_SKIN.avatarBadges)).toBeLessThan(html.indexOf(`>${DEFAULT_SKIN.avatarEmoji}<`));
    expect(all.filter((r) => r.checked).map((r) => r.value)).toEqual(['🦊']);
  });

  test('a look with none: no badge and no heading for them', () => {
    const html = draw('🦊');
    expect(radios(html)).toHaveLength(40);
    expect(html).not.toContain(DEFAULT_SKIN.avatarBadges);
    expect(html).not.toContain('badge:');
  });

  test('a badge from another look keeps the neutral mark, says so, and is not put in the emoji field', () => {
    const html = draw('badge:hunter');
    expect(html).toContain('data-badge-default');
    expect(html).toContain(DEFAULT_SKIN.avatarBadgeMissing);
    expect(html).not.toContain('badge:hunter');
    setBadges(starwars());
    expect(draw('badge:hunter')).not.toContain(DEFAULT_SKIN.avatarBadgeMissing);
  });

  test('an avatar outside the grid stands in the field, even an old one that is no emoji', () => {
    for (const glyph of ['🧭', '✦']) expect(draw(glyph)).toMatch(new RegExp(`<input[^>]*type="text"[^>]*value="${glyph}"`));
    expect(draw('🦊')).toMatch(/<input[^>]*type="text"[^>]*value=""/);
  });

  test('every word is the skin\'s', () => {
    const keys = ['profileAvatar', 'avatarChange', 'avatarBadges', 'avatarEmoji', 'avatarAny', 'avatarAnyHint'] as const;
    setSkin({ ...DEFAULT_SKIN, ...Object.fromEntries(keys.map((key) => [key, `Test ${key}`])) });
    setBadges({ clone: 'Trooper helmet' });
    const html = draw('🦊');
    for (const key of keys) {
      expect(html).toContain(`Test ${key}`);
      expect(html).not.toContain(`>${DEFAULT_SKIN[key]}<`);
    }
  });
});

describe('choosing', () => {
  test('the choices start folded; the button says what it does and whether they are open', () => {
    const ui = live('🦊');
    expect(ui.html()).toMatch(/aria-expanded="false"[^>]*>Change avatar</);
    expect(ui.html()).toMatch(/class="av-band"[^>]* hidden=""/);
    ui.toggle();
    expect(ui.html()).toMatch(/aria-expanded="true"[^>]*>Close the choices</);
    expect(ui.html()).not.toMatch(/class="av-band"[^>]* hidden=""/);
  });

  test('a badge or an emoji from the grid is the value the form stores', () => {
    setBadges(starwars());
    const ui = live('🦊');
    ui.choose('badge:pilot');
    ui.choose('🐙');
    expect(ui.picked).toEqual(['badge:pilot', '🐙']);
  });

  test('a typed emoji is taken as it is typed; one the grid has is ticked there', () => {
    const ui = live('🦊');
    ui.type(' 👩‍🚀 ');
    expect(ui.picked).toEqual(['👩‍🚀']);
    expect(radios(ui.html()).some((r) => r.checked)).toBe(false);
    ui.type('⭐\ufe0f');
    expect(ui.picked.at(-1)).toBe('⭐');
    expect(radios(ui.html()).filter((r) => r.checked).map((r) => r.value)).toEqual(['⭐']);
  });

  test('text that is not one emoji never reaches the form, and the field says why once it is left', () => {
    const ui = live('🦊');
    ui.type('hello');
    expect(ui.html()).not.toContain('aria-invalid');
    ui.leave();
    expect(ui.html()).toContain('aria-invalid="true"');
    expect(ui.html()).toContain(DEFAULT_SKIN.avatarAnyBad);
    ui.type('hell');
    expect(ui.html()).not.toContain(DEFAULT_SKIN.avatarAnyBad);
    ui.submitRefused();
    expect(ui.html()).toContain(DEFAULT_SKIN.avatarAnyBad);
    expect(ui.picked).toEqual([]);
  });

  test('choosing from the grid, even the one already chosen, or closing the choices drops the bad text', () => {
    for (const undo of [(ui: ReturnType<typeof live>) => ui.choose('🦊'), (ui: ReturnType<typeof live>) => ui.toggle()]) {
      const ui = live('🦊');
      ui.toggle();
      ui.type('hello');
      ui.leave();
      undo(ui);
      expect(ui.html()).not.toContain('hello');
      expect(ui.html()).not.toContain('aria-invalid');
      expect(ui.picked).toEqual([]);
    }
  });

  test('an old avatar that is no emoji is kept when its field is only passed through', () => {
    const ui = live('✦');
    ui.leave();
    expect(ui.html()).not.toContain('aria-invalid');
  });

  test('one emoji is one picture: joined, flagged and keycap ones count; letters, two, and a badge code do not', () => {
    for (const yes of ['🦊', '👩‍🚀', '👍🏽', '🇺🇸', '1️⃣', '❤️']) expect(isOneEmoji(yes), yes).toBe(true);
    for (const no of ['', 'a', '1', '✦', '🦊🐻', '🦊a', 'badge:clone', '🇺']) expect(isOneEmoji(no), no).toBe(false);
  });
});

describe('reach', () => {
  const css = readFileSync(join(import.meta.dir, '../client/src/avatar-picker.css'), 'utf8');
  test('every choice and the field are at least 44px', () => {
    const pick = /\.av-pick \{([^}]*)\}/.exec(css)![1]!;
    expect(Number(/min-width: (\d+)px/.exec(pick)![1])).toBeGreaterThanOrEqual(44);
    expect(Number(/min-height: (\d+)px/.exec(pick)![1])).toBeGreaterThanOrEqual(44);
    expect(Number(/min-height: (\d+)px/.exec(/\.av-any input \{([^}]*)\}/.exec(css)![1]!)![1])).toBeGreaterThanOrEqual(44);
  });
  test('the focused choice has a ring, and the chosen one a tick, not colour alone', () => {
    expect(css).toMatch(/\.av-pick:has\(:focus-visible\) \{[^}]*outline: /);
    expect(css).toMatch(/\.av-pick:has\(:checked\) \.av-tick \{ display: grid; \}/);
  });
});

describe('the Keeper\'s Desk', () => {
  function desk() {
    const dir = mkdtempSync(join(tmpdir(), 'avatar-picker-'));
    const app = createApp(join(dir, 'db.sqlite'));
    cleanups.push(() => { app.db.close(); rmSync(dir, { recursive: true, force: true }); });
    seedUsers(app.db);
    const raw = rid('session');
    app.db.query('INSERT INTO sessions(id,user_id,created_at,expires_at) VALUES(?,?,?,?)')
      .run(sha256(raw), userId('Alex'), new Date().toISOString(), '2099-01-01T00:00:00Z');
    return async (method: string, path: string, body?: unknown) => {
      const response = await app.fetch(new Request(`http://burrow.local/api/admin${path}`, {
        method, headers: { host: 'burrow.local', origin: 'http://burrow.local', 'content-type': 'application/json', cookie: `${COOKIE}=${raw}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      }));
      return { status: response.status, body: await response.json() as any };
    };
  }

  test('the person form, a guest\'s too, has the picker and no text box called Glyph', async () => {
    const maya = ((await desk()('GET', '/people')).body as AdminPerson[]).find((p) => p.id === userId('Maya'))!;
    for (const guest of [false, true]) {
      const html = renderToStaticMarkup(createElement(PersonFields, { value: formFrom(maya), onChange: () => {}, includeSecret: false, guest }));
      expect(html).toContain('<legend>Avatar</legend>');
      expect(html).not.toContain('Glyph');
    }
  });

  test('opening a form, the same one again too, starts its fields fresh, so old text never outlives a reset', () => {
    const source = readFileSync(join(import.meta.dir, '../client/src/screens/Admin.tsx'), 'utf8');
    const opener = /function openForm\([\s\S]*?\n  \}/.exec(source)![0];
    expect(opener).toContain('setFormRound((round) => round + 1)');
    // Nothing else opens a form: every other write to either state closes it or edits what is open.
    expect(source.replace(opener, '')).not.toMatch(/setEditingId\((?!null\))|setAdding\((?!null\)|\(current\))/);
    expect(source.match(/openForm\(\{ (edit|add):/g)).toHaveLength(2);
    expect(source.match(/<PersonFields\n\s*key=\{formRound\}/g)).toHaveLength(2);
  });

  test('a picked badge and a picked emoji are saved through the existing route; a broken badge is still refused', async () => {
    setBadges(starwars());
    const call = desk();
    const maya = ((await call('GET', '/people')).body as AdminPerson[]).find((p) => p.id === userId('Maya'))!;
    let form = formFrom(maya);
    const fields = PersonFields({ value: form, onChange: (key, value) => { form = { ...form, [key]: value }; }, includeSecret: false, guest: false });
    const picker = element(fields, (c) => c.type === AvatarPicker)!;
    for (const glyph of ['badge:pilot', '🐙']) {
      picker.props.onChange(glyph);
      expect(await call('PATCH', `/people/${maya.id}`, personDraft(form))).toMatchObject({ status: 200, body: { glyph } });
    }
    picker.props.onChange('badge:Not Ok');
    expect((await call('PATCH', `/people/${maya.id}`, personDraft(form))).status).toBe(400);
    expect(((await call('GET', '/people')).body as AdminPerson[]).find((p) => p.id === maya.id)!.glyph).toBe('🐙');
  });
});
