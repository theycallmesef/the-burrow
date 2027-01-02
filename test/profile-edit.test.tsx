// A profile edited on its own page, by a parent (#198) and by a child on their own (#199; approved mockup design/mockups/family-profiles.html, #196). The page is
// mounted for real over the app itself: what a viewer sees, and what a save leaves in the house.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { AdminPerson, FamilyPerson } from '../client/src/api.ts';
import { setSkin } from '../client/src/skin.ts';
import { DEFAULT_SKIN, type SkinKey } from '../shared/skin.ts';
import { LIMITS } from '../shared/limits.ts';
import { STRESS, type StressMember } from './fixtures/stress-family.ts';
import { stressHouse } from './fixtures/stress-house.ts';
import { closeScreens, on, openScreen } from './fixtures/stress-screen.ts';

const [parent, otherParent] = STRESS.parents as [StressMember, StressMember];
const child = STRESS.earners[0]!;

let house: Awaited<ReturnType<typeof stressHouse>>;
// One house for the file (seeding hashes every password): a test that saves edits somebody no other test does.
beforeAll(async () => { house = await stressHouse(); }, 60_000);
afterAll(() => house.close());
afterEach(closeScreens);

/** `member`'s Profile page of `subject`, reading and writing through the app as that member's browser does. */
async function open(member: StressMember, subject: StressMember) {
  const slug = (await house.get<FamilyPerson[]>('/api/people', parent)).find((p) => p.username === subject.username)!.slug;
  let selfSaves = 0;
  const screen = await openScreen(house, member, async (me) => {
    const { Profile } = await import('../client/src/screens/Profile.tsx');
    return <Profile me={me} slug={slug} justAdded={false} go={() => {}} onSelfSaved={() => { selfSaves += 1; }} onArchived={() => {}} />;
  });
  await screen.settle(() => screen.all('.fc-facts').length > 0);
  return {
    ...screen,
    selfSaves: () => selfSaves,
    editButton: () => screen.all('button[data-edit]')[0],
    form: () => screen.all('form')[0],
    edit: () => screen.press('button[data-edit]'),
    cancel: () => screen.press('button[data-cancel]'),
  };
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

describe('a child on their own profile', () => {
  test('gets the avatar choices, already open, and the title: nothing a parent keeps', async () => {
    const page = await open(child, child);
    expect(page.editButton()!.textContent).toBe('Edit');
    await page.edit();
    expect(page.text()).toContain('Edit your profile');
    expect(page.field('title').tagName).toBe('INPUT');
    for (const kept of ['name', 'birthday', 'blurb']) expect(page.field(kept)).toBeUndefined();
    expect(page.all('.av-band')[0]!.hasAttribute('hidden')).toBe(false);
    expect(page.text()).toContain('A parent can change your name, birthday and few words.');
  });

  test('saves both through their own route, sees them at once, and the shell is told', async () => {
    const self = STRESS.earners[3]!;
    const before = await desk(self);
    const page = await open(self, self);
    await page.edit();
    await page.pick('🐙');
    await page.type('title', 'Chief of Socks');
    await page.save();
    await page.settle(() => !page.form());
    expect(page.writes).toEqual([{ path: '/api/me/profile', method: 'PATCH', body: { glyph: '🐙', title: 'Chief of Socks' } }]);
    expect(await desk(self)).toEqual({ ...before, glyph: '🐙', title: 'Chief of Socks' });
    expect(page.all('[role="status"]')[0]!.textContent).toBe('Saved.');
    for (const shown of ['🐙', 'Chief of Socks', self.blurb]) expect(page.text()).toContain(shown);
    expect(page.selfSaves()).toBe(1);
  });

  test('a title over the limit is said and nothing is sent', async () => {
    const page = await open(child, child);
    await page.edit();
    await page.type('title', 'x'.repeat(LIMITS.title + 1));
    await page.save();
    expect(page.wrong('title')).toBe(`Too long. Use up to ${LIMITS.title} characters.`);
    expect(page.writes).toEqual([]);
  });

  test('the title says how many are left near its limit, beside its standing hint (#293)', async () => {
    const page = await open(child, child);
    await page.edit();
    await page.type('title', 't'.repeat(LIMITS.title - 11));
    expect(page.text()).not.toMatch(new RegExp(`Up to ${LIMITS.title} characters\\. \\d+ left`));
    await page.type('title', 't'.repeat(LIMITS.title - 2));
    expect(page.text()).toContain(`Up to ${LIMITS.title} characters. 2 left`);
    await page.cancel();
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
    expect(page.text()).toContain(`Up to ${LIMITS.title} characters.`);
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
    const stamp = await house.get<{ stamp: string }>('/api/panel/stamp');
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
    expect(await house.get<{ stamp: string }>('/api/panel/stamp')).not.toEqual(stamp);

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
    await page.type('title', 'x'.repeat(LIMITS.title + 1));
    await page.save();
    expect(page.wrong('title')).toBe(`Too long. Use up to ${LIMITS.title} characters.`);
    // The server counts characters, not the two halves of an emoji.
    await page.type('title', '🦊'.repeat(LIMITS.title));
    await page.leave('title');
    expect(page.wrong('title')).toBeNull();
    expect(page.writes).toEqual([]);
  });

  test('the name and a few words stop at their limits, and say how many are left within 10 of it', async () => {
    const page = await open(parent, child);
    await page.edit();
    const hint = (name: string) => {
      const id = page.field(name).getAttribute('aria-describedby');
      return id ? page.all(`[id="${id}"]`)[0]!.textContent : null;
    };
    for (const name of ['name', 'blurb']) {
      expect(on(page.field(name)).maxLength as unknown, name).toBe(LIMITS[name as 'name' | 'blurb']);
      await page.type(name, 'x'.repeat(29));
      expect(hint(name), name).toBeNull();
      await page.type(name, 'x'.repeat(30));
      expect(hint(name), name).toBe('10 left');
      await page.type(name, 'x'.repeat(40));
      expect(hint(name), name).toBe('0 left');
    }
    setSkin({ ...DEFAULT_SKIN, profileCharsLeft: 'room for {n}' });
    await page.type('name', 'x'.repeat(37));
    expect(hint('name')).toBe('room for 3');
  });

  test('a name and a few words from before the limits: left alone they save, shortened too little they say so', async () => {
    const old = STRESS.earners[4] ?? STRESS.empty;
    const { id } = await desk(old);
    house.app.db.query('UPDATE users SET name = ?, blurb = ? WHERE id = ?').run('n'.repeat(45), 'b'.repeat(45), id);
    const page = await open(parent, old);
    await page.edit();
    for (const name of ['name', 'blurb']) {
      const letter = name[0]!;
      await page.type(name, letter.repeat(44));
      await page.save(undefined, name);
      expect(page.wrong(name), name).toBe('Too long. Use up to 40 characters.');
      expect(page.writes).toEqual([]);
      // Typed back as it was: the browser still finds it long, and it may stay.
      await page.type(name, letter.repeat(45));
      expect(page.wrong(name), name).toBeNull();
    }
    await page.type('title', 'Captain');
    await page.save(undefined, 'name');
    await page.settle(() => !page.form());
    expect(page.writes.map((write) => write.body)).toEqual([{ title: 'Captain' }]);
    expect(await desk(old)).toMatchObject({ name: 'n'.repeat(45), blurb: 'b'.repeat(45), title: 'Captain' });
  });

  test('a title from before the limit stays while a few words change', async () => {
    const old = STRESS.earners[3]!;
    const { id } = await desk(old);
    const title = 't'.repeat(LIMITS.title + 5);
    house.app.db.query('UPDATE users SET title = ? WHERE id = ?').run(title, id);
    const page = await open(parent, old);
    await page.edit();
    await page.type('title', `${title}t`);
    await page.save();
    expect(page.wrong('title')).toBe(`Too long. Use up to ${LIMITS.title} characters.`);
    await page.type('title', title);
    await page.type('blurb', 'Likes owls');
    await page.save();
    await page.settle(() => !page.form());
    expect(await desk(old)).toMatchObject({ title, blurb: 'Likes owls' });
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
