// A parent adds someone from the family page (#200; approved mockup design/mockups/family-profiles.html, #196). The
// page is mounted for real over the app itself: what each viewer sees, and what adding leaves in the house.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { AdminPerson, FamilyPerson } from '../client/src/api.ts';
import { setSkin } from '../client/src/skin.ts';
import { DEFAULT_SKIN, type SkinKey } from '../shared/skin.ts';
import { LIMITS } from '../shared/limits.ts';
import { STRESS, type StressMember } from './fixtures/stress-family.ts';
import { stressHouse } from './fixtures/stress-house.ts';
import { closeScreens, on, openScreen } from './fixtures/stress-screen.ts';

const parent = STRESS.parents[0]!;
const child = STRESS.earners[0]!;

let house: Awaited<ReturnType<typeof stressHouse>>;
beforeAll(async () => { house = await stressHouse(); }, 60_000);
afterAll(() => house.close());
afterEach(closeScreens);

async function open(member: StressMember) {
  const went: string[] = [];
  const added: string[] = [];
  const screen = await openScreen(house, member, async (me) => {
    const { Family } = await import('../client/src/screens/Family.tsx');
    return <Family me={me} go={(path) => { went.push(path); }} justArchived={null} onAdded={(slug) => { added.push(slug); }} />;
  });
  await screen.settle(() => screen.all('.fcard').length > 0 && screen.text().includes(DEFAULT_SKIN.profileStudiedToday));
  return {
    ...screen, went, added,
    tile: () => screen.all('button[data-add]')[0],
    form: () => screen.all('form')[0],
    add: () => screen.press('button[data-add]'),
    choose: (role: 'admin' | 'member') => screen.act(async () => {
      on(screen.all('.pf-choice input').find((el) => (on(el).value as unknown) === role)!).onChange!();
    }),
    fill: async (values: Record<string, string>) => {
      for (const [name, value] of Object.entries(values)) await screen.type(name, value);
    },
  };
}
const desk = () => house.get<AdminPerson[]>('/api/admin/people', parent);

describe('the family page', () => {
  test('a parent sees Add someone after the last person; a child does not', async () => {
    const page = await open(parent);
    expect(page.tile()!.textContent).toBe('Add someoneA new person in the family');
    expect(page.all('.fcards')[0]!.children.at(-1)).toBe(page.tile()!);
    await closeScreens();
    const childs = await open(child);
    expect(childs.all('.fcard')).toHaveLength(STRESS.counts.members);
    expect(childs.tile()).toBeUndefined();
  });

  test('every person shows their whole name and title, and opens their profile', async () => {
    const page = await open(parent);
    const cards = page.all('.fcard');
    STRESS.members.forEach((member, i) => {
      expect(cards[i]!.textContent).toContain(member.name);
      expect(cards[i]!.textContent).toContain(member.title);
      expect(cards[i]!.querySelectorAll('a')[0]!.getAttribute('aria-label')).toBe(`Open ${member.name}'s profile`);
    });
    await page.press('.fcard a');
    expect(page.went).toEqual([on(page.all('.fcard a')[0]!).href as unknown as string]);
  });

  test('its words are the skin\'s', async () => {
    const page = await open(parent);
    const list: SkinKey[] = ['familyPageTitle', 'familyPageSubline', 'familyLineParent', 'familyLineChild1', 'familyAdd', 'familyAddSub', 'profileSendLetter', 'profileStudied'];
    const form: SkinKey[] = [
      'familyAdd', 'familyAddHeading', 'familyRole', 'familyRoleParent', 'familyRoleChild', 'familyRoleHint', 'familySignIn', 'familySignInLead',
      'familyUsername', 'familyUsernameHint', 'familyPassword', 'familyPasswordHint', 'familyPasswordShow', 'familyAddSave', 'profileCancel',
    ];
    setSkin({ ...DEFAULT_SKIN, ...Object.fromEntries([...list, ...form].map((key) => [key, `Test ${key}`])) });
    await page.add();
    for (const key of form) expect(page.text()).toContain(`Test ${key}`);
    await page.press('button[data-cancel]');
    for (const key of list) expect(page.text()).toContain(`Test ${key}`);
  });
});

describe('adding', () => {
  test('creates a child through the Keeper\'s Desk route, audited, who signs in at once; then their profile opens', async () => {
    const page = await open(parent);
    const last = Math.max(...(await desk()).map((p) => p.sort));
    await page.add();
    expect(page.all('.fcard')).toHaveLength(0);
    await page.fill({
      name: 'Odalys\nPemberton', title: ' Chief of Crumbs ', birthday: '2020-02-29', blurb: 'Likes trains.',
      username: ' Odalys.Pemberton ', password: 'crumbs-4-tea',
    });
    await page.pick('🐙');
    await page.save();
    await page.settle(() => page.added.length > 0);

    expect(page.writes).toEqual([{
      path: '/api/admin/people', method: 'POST',
      body: {
        name: 'Odalys Pemberton', role: 'member', glyph: '🐙', title: 'Chief of Crumbs', birthday: '2020-02-29', blurb: 'Likes trains.',
        username: 'odalys.pemberton', sort: last + 10, auth_kind: 'password', secret: 'crumbs-4-tea',
      },
    }]);
    expect(page.added).toEqual(['odalys-pemberton']);
    const made = (await desk()).at(-1)!;
    expect(made).toMatchObject({ slug: 'odalys-pemberton', role: 'member', glyph: '🐙', title: 'Chief of Crumbs', birthday: '2020-02-29', blurb: 'Likes trains.' });
    const audits = await house.get<{ target: string }[]>('/api/admin/audit?action=admin.person.create', parent);
    expect(audits.map((a) => a.target)).toEqual([made.id]);
    expect((await house.signIn({ ...child, username: 'odalys.pemberton', password: 'crumbs-4-tea' })).status).toBe(200);
  });

  test('a parent can be added; with only what is needed, the rest is empty and the avatar the star', async () => {
    const page = await open(parent);
    await page.add();
    await page.choose('admin');
    await page.fill({ name: 'Thaddeus', username: 'thaddeus', password: 'long-enough' });
    await page.save();
    await page.settle(() => page.added.length > 0);
    expect((await desk()).find((p) => p.username === 'thaddeus')).toMatchObject({ role: 'admin', glyph: '⭐', title: null, birthday: null, blurb: null });
  });

  test('the new person\'s profile says they are in the family', async () => {
    const someone = (await house.get<FamilyPerson[]>('/api/people', parent)).find((p) => p.username === STRESS.empty.username)!;
    const screen = await openScreen(house, parent, async (me) => {
      const { Profile } = await import('../client/src/screens/Profile.tsx');
      return <Profile me={me} slug={someone.slug} justAdded go={() => {}} onSelfSaved={() => {}} onArchived={() => {}} />;
    });
    await screen.settle(() => screen.all('[role="status"]').length > 0);
    expect(screen.all('[role="status"]')[0]!.textContent).toBe(`${someone.name} is in the family.`);
  });
});

describe('mistakes show in the form', () => {
  test('an empty form says what is missing, and nothing is sent', async () => {
    const page = await open(parent);
    await page.add();
    // Passing through an untouched field is no mistake yet.
    await page.leave('name');
    expect(page.wrong('name')).toBeNull();
    await page.save();
    expect(page.wrong('name')).toBe('Type a name.');
    expect(page.wrong('username')).toBe('Use small letters, numbers and dots, like first.last.');
    expect(page.wrong('password')).toBe('Too short. Use at least 8 characters.');
    await page.type('password', 'long-enough');
    expect(page.wrong('password')).toBeNull();
    expect(page.writes).toEqual([]);
  });

  test('a name with no A to Z, a long title, a bad username and text that is not one emoji', async () => {
    const page = await open(parent);
    await page.add();
    await page.fill({ name: '王芳', title: 'x'.repeat(LIMITS.title + 1), username: 'two words', password: 'short' });
    for (const name of ['name', 'title', 'username', 'password']) await page.leave(name);
    expect(page.wrong('name')).toBe('Use at least one letter from A to Z, or a number, in the name.');
    expect(page.wrong('title')).toBe(`Too long. Use up to ${LIMITS.title} characters.`);
    expect(page.wrong('username')).toBe('Use small letters, numbers and dots, like first.last.');
    expect(page.wrong('password')).toBe('Too short. Use at least 8 characters.');
    await page.typeEmoji('hello');
    expect(page.text()).toContain(DEFAULT_SKIN.avatarAnyBad);
    await page.save();
    expect(page.writes).toEqual([]);
  });

  test('a name and a username somebody has are said on their own fields, by the app\'s refusal', async () => {
    const page = await open(parent);
    await page.add();
    await page.fill({ name: child.name, username: 'somebody.new', password: 'long-enough' });
    await page.save();
    await page.settle(() => page.wrong('name') !== null);
    expect(page.wrong('name')).toBe('This name is already used here. If the person is archived, bring them back instead.');
    await page.type('name', 'Somebody New');
    expect(page.wrong('name')).toBeNull();
    await page.type('username', child.username);
    await page.save();
    await page.settle(() => page.wrong('username') !== null);
    expect(page.wrong('username')).toBe('Someone already has this username. Choose another.');
    expect(page.added).toEqual([]);
    expect((await desk()).some((p) => p.name === 'Somebody New')).toBe(false);
  });

  test('any other refusal gives its reason, and a failure can be tried again with everything kept', async () => {
    const page = await open(parent);
    await page.add();
    await page.fill({ name: 'Peregrine', username: 'peregrine', password: 'long-enough' });
    page.answer.next = async () => Response.json({ error: 'bad_request', message: 'glyph is required' }, { status: 400 });
    await page.save();
    await page.settle(() => page.text().includes('Not added: glyph is required.'));
    page.answer.next = async () => { throw new TypeError('network'); };
    await page.save();
    await page.settle(() => page.text().includes('Not added. Try again.'));
    expect(on(page.field('name')).value as unknown).toBe('Peregrine');
    await page.save();
    await page.settle(() => page.added.length > 0);
    expect(page.added).toEqual(['peregrine']);
  });

  test('the password can be shown and hidden', async () => {
    const page = await open(parent);
    await page.add();
    expect(on(page.field('password')).type as unknown).toBe('password');
    await page.press('button[data-show]');
    expect(on(page.field('password')).type as unknown).toBe('text');
    expect(page.all('button[data-show]')[0]!.textContent).toBe('Hide');
  });
});

describe('no surface inside a surface, and room for the longest', () => {
  const app = readFileSync(new URL('../client/src/app.css', import.meta.url), 'utf8');
  const profile = readFileSync(new URL('../client/src/profile.css', import.meta.url), 'utf8');
  test('the portrait box is gone: the avatar is a circle on the surface', async () => {
    const page = await open(parent);
    expect(page.all('.portrait')).toHaveLength(0);
    expect(app).not.toContain('.portrait');
    expect(app).toMatch(/\.fcard \.fc-avatar \{[^}]*border-radius: var\(--radius-pill\);/);
  });
  test('a title wraps; the new controls are 44 px or more', () => {
    expect(app).toMatch(/\.fcard > \.person-title \{[^}]*overflow-wrap: anywhere;/);
    expect(profile).toMatch(/\.pf-add \{[^}]*min-height: 148px;/);
    expect(profile).toMatch(/\.pf-choice label \{[^}]*min-height: 48px;/);
  });
});
