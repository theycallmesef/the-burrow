// A parent edits a profile on its own page (#198; approved mockup design/mockups/family-profiles.html, #196). The page is
// mounted for real over the app itself: what a viewer sees, and what a save leaves in the house.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { AdminPerson, FamilyPerson, Person } from '../client/src/api.ts';
import { identify } from '../client/src/kept.ts';
import { setSkin } from '../client/src/skin.ts';
import { DEFAULT_SKIN, type SkinKey } from '../shared/skin.ts';
import { TITLE_MAX } from '../shared/glyph.ts';
import { STRESS, type StressMember } from './fixtures/stress-family.ts';
import { stressHouse } from './fixtures/stress-house.ts';
import { installTinyDom, type TinyElement } from './fixtures/tiny-dom.ts';

const [parent, otherParent] = STRESS.parents as [StressMember, StressMember];
const child = STRESS.earners[0]!;

let house: Awaited<ReturnType<typeof stressHouse>>;
const cleanups: (() => unknown)[] = [];
// One house for the file (seeding hashes every password): a test that saves edits somebody no other test does.
beforeAll(async () => { house = await stressHouse(); }, 60_000);
afterAll(() => house.close());
const cookies = new Map<string, string>();
async function cookieOf(member: StressMember): Promise<string> {
  if (!cookies.has(member.username)) cookies.set(member.username, (await house.signIn(member)).headers.get('set-cookie')!.split(';')[0]!);
  return cookies.get(member.username)!;
}
afterEach(async () => { for (const c of cleanups.splice(0).reverse()) await c(); setSkin(null); identify(null); });

/** The React handlers an element was drawn with: the tiny DOM sends no events of its own. */
const on = (el: TinyElement) => {
  const key = Object.keys(el).find((name) => name.startsWith('__reactProps$'))!;
  return (el as unknown as Record<string, Record<string, (event?: unknown) => unknown>>)[key]!;
};

/** `member`'s Profile page of `subject`, reading and writing through the app as that member's browser does. */
async function open(member: StressMember, subject: StressMember) {
  const cookie = await cookieOf(member);
  const writes: { path: string; method: string; body: any }[] = [];
  const answer: { next: (() => Promise<Response>) | null } = { next: null };
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    if (method !== 'GET') {
      writes.push({ path: String(input), method, body: JSON.parse(String(init.body)) });
      if (answer.next) { const next = answer.next; answer.next = null; return next(); }
    }
    const headers = new Headers(init.headers);
    for (const [name, value] of Object.entries({ cookie, host: 'burrow.local', origin: 'http://burrow.local' })) headers.set(name, value);
    return house.app.fetch(new Request(`http://burrow.local${input}`, { ...init, headers }));
  }) as typeof fetch;
  cleanups.push(() => { globalThis.fetch = fetchBefore; });

  const me = (await house.get<{ user: Person }>('/api/session', member)).user;
  const slug = (await house.get<FamilyPerson[]>('/api/people', parent)).find((p) => p.username === subject.username)!.slug;
  identify({ person: me.id, viewedAs: null, role: me.role });
  const dom = installTinyDom();
  cleanups.push(() => dom.restore());
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react');
  const { Profile } = await import('../client/src/screens/Profile.tsx');
  const root = createRoot(dom.container as unknown as HTMLElement);
  cleanups.push(() => act(async () => { root.unmount(); }));
  let selfSaves = 0;
  await act(async () => { root.render(<Profile me={me} slug={slug} go={() => {}} onSelfSaved={() => { selfSaves += 1; }} />); });
  const all = (selector: string) => dom.container.querySelectorAll(selector);
  const settle = async (done: () => boolean) => {
    for (let i = 0; i < 200 && !done(); i += 1) await act(async () => { await Bun.sleep(5); });
    if (!done()) throw new Error(`never settled: ${dom.container.textContent}`);
  };
  await settle(() => all('.fc-facts').length > 0);

  const field = (id: string) => all('input, textarea').find((el) => (on(el).name as unknown) === id)!;
  const page = {
    all, field, writes, answer, settle,
    selfSaves: () => selfSaves,
    text: () => dom.container.textContent,
    editButton: () => all('button[data-edit]')[0],
    form: () => all('form')[0],
    edit: () => act(async () => { on(page.editButton()!).onClick!(); }),
    type: (id: string, value: string) => act(async () => { on(field(id)).onChange!({ currentTarget: { value } }); }),
    leave: (id: string, valid = true) => act(async () => { on(field(id)).onBlur!({ currentTarget: { validity: { valid } } }); }),
    /** Press Save. `held` is a field the browser itself holds the form back for. */
    save: (held?: string) => act(async () => {
      on(page.form()!).onSubmit!({
        preventDefault() {},
        currentTarget: {
          checkValidity: () => { if (held) on(field(held)).onInvalid!({}); return !held; },
          querySelector: () => null,
        },
      });
    }),
    pick: (glyph: string) => act(async () => { on(all('.av-pick input').find((el) => (on(el).value as unknown) === glyph)!).onChange!(); }),
    /** Type in the picker's own field and leave it. */
    typeEmoji: async (value: string) => {
      const any = () => all('.av-any input')[0]!;
      await act(async () => { on(any()).onChange!({ currentTarget: { value } }); });
      await act(async () => { on(any()).onBlur!(); });
    },
    cancel: () => act(async () => { on(all('button[data-cancel]')[0]!).onClick!(); }),
    /** What is wrong with a field, as a reader hears it. */
    wrong: (id: string) => {
      const el = field(id);
      if (el.getAttribute('aria-invalid') !== 'true') return null;
      const said = el.getAttribute('aria-describedby')!.split(' ').at(-1)!;
      return all(`[id="${said}"]`)[0]!.textContent;
    },
  };
  return page;
}

const desk = async (member: StressMember) =>
  (await house.get<AdminPerson[]>('/api/admin/people', parent)).find((p) => p.username === member.username)!;

describe('who may edit', () => {
  test('a parent sees Edit on a child\'s, another parent\'s and their own profile', async () => {
    for (const subject of [child, otherParent, parent]) {
      const page = await open(parent, subject);
      expect(page.editButton()!.textContent).toBe('Edit');
      expect(page.editButton()!.getAttribute('aria-label')).toBe(`Edit ${subject.name}'s profile`);
      expect(page.form()).toBeUndefined();
    }
  });

  test('a child sees none on anybody else\'s', async () => {
    for (const subject of [parent, STRESS.empty]) {
      const page = await open(child, subject);
      expect(page.text()).toContain(subject.title);
      expect(page.editButton()).toBeUndefined();
    }
  });
});

describe('the page', () => {
  test('shows the few words, and edit mode offers the profile fields and no account field', async () => {
    const page = await open(parent, child);
    expect(page.text()).toContain(child.blurb);
    await page.edit();
    expect(page.all('.fc-facts')).toHaveLength(0);
    expect(['name', 'title', 'birthday', 'blurb'].map((id) => page.field(id).tagName)).toEqual(['TEXTAREA', 'INPUT', 'INPUT', 'TEXTAREA']);
    expect(page.all('.av-field')).toHaveLength(1);
    expect(page.all('select')).toHaveLength(0);
    expect(page.all('input').filter((el) => (on(el).type as unknown) === 'password')).toHaveLength(0);
    expect(page.text()).toContain(`Up to ${TITLE_MAX} characters.`);
    await page.cancel();
    expect(page.form()).toBeUndefined();
    expect(page.writes).toEqual([]);
  });

  test('every new word is the skin\'s', async () => {
    const page = await open(parent, child);
    const view: SkinKey[] = ['profileEdit', 'profileBack', 'profileFacts', 'profileJoined', 'profileMemorisation', 'profileBirthday'];
    const form: SkinKey[] = ['profileEditHeading', 'profileName', 'profileTitle', 'profileTitleHint', 'profileBirthday', 'profileBlurb', 'profileSave', 'profileCancel'];
    setSkin({ ...DEFAULT_SKIN, ...Object.fromEntries([...view, ...form].map((key) => [key, `Test ${key}`])) });
    await page.edit();
    for (const key of form) expect(page.text()).toContain(`Test ${key}`);
    await page.cancel();
    for (const key of view) expect(page.text()).toContain(`Test ${key}`);
  });
});

describe('saving', () => {
  test('goes through the Keeper\'s Desk route with only what was changed, is audited, moves the wall\'s stamp and shows at once', async () => {
    const saver = STRESS.earners[1]!;
    const page = await open(parent, saver);
    const before = await desk(saver);
    const stamp = await house.get<{ stamp: number }>('/api/panel/stamp');
    await page.edit();
    await page.type('name', 'Maxi\nWorthington');
    await page.type('title', ' Chief of Socks ');
    await page.type('birthday', '2011-06-12');
    await page.type('blurb', '');
    await page.pick('🐙');
    await page.save();
    await page.settle(() => !page.form());

    expect(page.writes).toEqual([{
      path: `/api/admin/people/${encodeURIComponent(before.id)}`, method: 'PATCH',
      body: { name: 'Maxi Worthington', title: 'Chief of Socks', birthday: '2011-06-12', blurb: null, glyph: '🐙' },
    }]);
    expect(await desk(saver)).toEqual({ ...before, name: 'Maxi Worthington', title: 'Chief of Socks', birthday: '2011-06-12', blurb: null, glyph: '🐙' });
    const audits = await house.get<{ action: string; target: string }[]>('/api/admin/audit?action=admin.person.edit', parent);
    expect(audits.map((a) => a.target)).toEqual([before.id]);
    expect(await house.get<{ stamp: number }>('/api/panel/stamp')).not.toEqual(stamp);

    expect(page.all('[role="status"]')[0]!.textContent).toBe('Saved.');
    for (const shown of ['Maxi Worthington', 'Chief of Socks', '12 June', '🐙']) expect(page.text()).toContain(shown);
    expect(page.text()).not.toContain(saver.blurb);
    expect(page.selfSaves()).toBe(0);
    // The next edit starts from what was saved.
    await page.edit();
    expect(on(page.field('name')).value as unknown).toBe('Maxi Worthington');
    expect(page.all('[role="status"]')).toHaveLength(0);
  });

  test('a parent\'s own name tells the shell; nothing changed writes nothing', async () => {
    const page = await open(otherParent, otherParent);
    await page.edit();
    expect(page.text()).toContain('Edit your profile');
    await page.type('title', 'Something else');
    await page.type('title', otherParent.title);
    await page.save();
    expect(page.form()).toBeUndefined();
    expect(page.writes).toEqual([]);
    await page.edit();
    await page.type('name', 'Bart');
    await page.save();
    await page.settle(() => !page.form());
    expect(page.selfSaves()).toBe(1);
  });

  test('a second press while it saves is ignored; a failure keeps what was typed and can be tried again', async () => {
    const saver = STRESS.earners[2]!;
    const page = await open(parent, saver);
    await page.edit();
    await page.type('title', 'Chief');
    let fail!: (reason: Error) => void;
    page.answer.next = () => new Promise((_, reject) => { fail = reject; });
    await page.save();
    expect(page.all('.pf-save button')[0]!.textContent).toBe('Saving…');
    await page.save();
    // Nothing can be typed or chosen until it answers.
    expect(page.all('.pf-fields')[0]!.hasAttribute('inert')).toBe(true);
    await page.cancel();
    expect(page.form()).toBeDefined();
    fail(new TypeError('network'));
    await page.settle(() => page.text().includes('Not saved. Try again.'));
    expect(page.writes).toHaveLength(1);
    expect(on(page.field('title')).value as unknown).toBe('Chief');
    expect(page.all('.pf-fields')[0]!.hasAttribute('inert')).toBe(false);
    await page.save();
    await page.settle(() => !page.form());
    expect((await desk(saver)).title).toBe('Chief');
  });
});

describe('mistakes show in the form, and nothing is sent', () => {
  test('no name, and a title over the limit: said when the field is left or on Save, gone as it is typed in', async () => {
    const page = await open(parent, child);
    await page.edit();
    await page.type('name', '  ');
    expect(page.wrong('name')).toBeNull();
    await page.leave('name');
    expect(page.wrong('name')).toBe('Type a name.');
    await page.type('name', 'Maxi');
    expect(page.wrong('name')).toBeNull();
    await page.type('title', 'x'.repeat(TITLE_MAX + 1));
    await page.save();
    expect(page.wrong('title')).toBe(`Too long. Use up to ${TITLE_MAX} characters.`);
    // The server counts characters, not the two halves of an emoji.
    await page.type('title', '🦊'.repeat(TITLE_MAX));
    await page.leave('title');
    expect(page.wrong('title')).toBeNull();
    expect(page.writes).toEqual([]);
  });

  test('a half-typed birthday and text that is not one emoji hold the save', async () => {
    const page = await open(parent, child);
    await page.edit();
    await page.save('birthday');
    expect(page.wrong('birthday')).toBe('That is not a whole date. Fill it in, or clear it.');
    await page.leave('birthday');
    expect(page.wrong('birthday')).toBeNull();
    await page.typeEmoji('hello');
    await page.save('birthday');
    expect(page.text()).toContain(DEFAULT_SKIN.avatarAnyBad);
    expect(page.writes).toEqual([]);
  });

  test('what the server refuses is said with its reason', async () => {
    const page = await open(parent, child);
    await page.edit();
    await page.type('title', 'Chief');
    page.answer.next = async () => Response.json({ error: 'bad_request', message: 'title must be one line' }, { status: 400 });
    await page.save();
    await page.settle(() => page.text().includes('Not saved: title must be one line.'));
    expect(page.form()).toBeDefined();
  });
});

describe('room for the longest', () => {
  const css = readFileSync(new URL('../client/src/profile.css', import.meta.url), 'utf8');
  test('phone inputs are 16 px and 48 px tall; the ground buttons 44 px; the name box grows with its name', () => {
    expect(css).toMatch(/\.pf-field :is\(input, textarea\) \{[^}]*min-height: 48px;[^}]*font-size: 16px;/);
    expect(css).toMatch(/\.pf-ground-btn \{[^}]*min-height: 44px;/);
    expect(css).toMatch(/\.pf-one-line \{[^}]*field-sizing: content;/);
  });
});
