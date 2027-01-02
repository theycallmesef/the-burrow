// The Keeper's Desk points out a name or a few words kept from before the limits (#215): on the person's row, and by the
// field while it is still too long. The family page and the Profile page's read view say nothing.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import type { AdminPerson } from '../client/src/api.ts';
import { setSkin } from '../client/src/skin.ts';
import { LIMITS } from '../shared/limits.ts';
import { DEFAULT_SKIN } from '../shared/skin.ts';
import { STRESS, type StressMember } from './fixtures/stress-family.ts';
import { stressHouse } from './fixtures/stress-house.ts';
import { closeScreens, on, openScreen } from './fixtures/stress-screen.ts';

const parent = STRESS.parents[0]!;
// Everybody else in the stress family sits exactly at the limits.
const [longBoth, longName, longBlurb] = STRESS.earners as [StressMember, StressMember, StressMember];
const NAME = 'Name is longer than 40: shorten it';
const BLURB = 'A few words are longer than 40: shorten them';

let house: Awaited<ReturnType<typeof stressHouse>>;
beforeAll(async () => {
  house = await stressHouse();
  // Straight into the database, as a restore puts it there: every other way in refuses it.
  const store = (member: StressMember, name: string, blurb: string) =>
    house.app.db.query('UPDATE users SET name = ?, blurb = ? WHERE username = ?').run(name, blurb, member.username);
  store(longBoth, 'n'.repeat(45), 'b'.repeat(41));
  store(longName, 'm'.repeat(41), longName.blurb);
  store(longBlurb, longBlurb.name, 'c'.repeat(41));
}, 60_000);
afterAll(() => house.close());
afterEach(closeScreens);

const people = () => house.get<AdminPerson[]>('/api/admin/people', parent);
const of = async (member: StressMember) => (await people()).find((p) => p.username === member.username)!;

test('the people list marks which fields of each person are over their limit', async () => {
  const marks = Object.fromEntries((await people()).map((p) => [p.username, p.over_limit]));
  expect(marks).toEqual({
    ...Object.fromEntries(STRESS.members.map((m) => [m.username, []])),
    [longBoth.username]: ['name', 'blurb'],
    [longName.username]: ['name'],
    [longBlurb.username]: ['blurb'],
  });
});

describe('the Desk', () => {
  async function desk() {
    const screen = await openScreen(house, parent, async () => {
      const { PeopleArea } = await import('../client/src/screens/Admin.tsx');
      return <PeopleArea />;
    });
    await screen.settle(() => screen.all('.ad-person').length > 0);
    const row = async (member: StressMember) => {
      const { name } = await of(member);
      return screen.all('.ad-person').find((el) => el.querySelectorAll('strong')[0]!.textContent === name)!;
    };
    const field = (label: string) => screen.all('.ad-field').find((el) => el.querySelectorAll('span')[0]!.textContent === label)!;
    return {
      ...screen, row, field,
      warnings: async (member: StressMember) => (await row(member)).querySelectorAll('.ad-over').map((el) => el.textContent),
      open: async (member: StressMember) => { const button = await row(member); await screen.act(async () => { on(button).onClick!(); }); },
      said: (label: string) => field(label).querySelectorAll('small').map((el) => el.textContent),
      typeIn: (label: string, value: string) => screen.act(async () => {
        on(field(label).querySelectorAll('input, textarea')[0]!).onChange!({ currentTarget: { value } });
      }),
    };
  }

  test('a row names each field over its limit, and says nothing for one within it', async () => {
    const page = await desk();
    expect(await page.warnings(longBoth)).toEqual([NAME, BLURB]);
    expect(await page.warnings(longName)).toEqual([NAME]);
    expect(await page.warnings(longBlurb)).toEqual([BLURB]);
    expect(await page.warnings(STRESS.empty)).toEqual([]);
  });

  test('the edit form says it by the field until the field fits', async () => {
    const page = await desk();
    await page.open(longBoth);
    expect(page.said('Name')).toEqual([NAME]);
    expect(page.said('A few words')).toEqual([BLURB]);
    await page.typeIn('Name', 'n'.repeat(41));
    expect(page.said('Name')).toEqual([NAME]);
    await page.typeIn('Name', 'n'.repeat(40));
    expect(page.said('Name')).toEqual(['0 left']);
    await page.typeIn('Name', 'Maxi');
    expect(page.said('Name')).toEqual([]);
    expect(page.said('A few words')).toEqual([BLURB]);
    await page.typeIn('A few words', 'b'.repeat(40));
    expect(page.said('A few words')).toEqual(['0 left']);
  });

  test('the username takes its limit and "n left" hint from the shared list (#295)', async () => {
    const page = await desk();
    await page.open(longBoth);
    await page.typeIn('Username', 'u'.repeat(LIMITS.username - 3));
    expect(page.said('Username')).toEqual(['3 left']);
    expect(on(page.field('Username').querySelectorAll('input')[0]!).maxLength as unknown).toBe(LIMITS.username);
    await page.typeIn('Username', 'u.s');
    expect(page.said('Username')).toEqual([]);
  });

  test('the words are the skin\'s', async () => {
    const page = await desk();
    setSkin({ ...DEFAULT_SKIN, deskNameOver: 'trim the name to {n}', deskBlurbOver: 'trim the words to {n}' });
    await page.open(longBoth);
    expect(await page.warnings(longBoth)).toEqual(['trim the name to 40', 'trim the words to 40']);
    expect(page.said('Name')).toEqual(['trim the name to 40']);
  });

  test('an archived person is pointed out too', async () => {
    const archive = (at: string | null) =>
      house.app.db.query('UPDATE users SET disabled_at = ? WHERE username = ?').run(at, longBlurb.username);
    archive(new Date().toISOString());
    try {
      expect(await (await desk()).warnings(longBlurb)).toEqual([BLURB]);
    } finally {
      archive(null);
    }
  });

  test('a guest is warned about their name only: the form has no few words to shorten', async () => {
    const { createUser } = await import('../server/auth.ts');
    const guest = createUser(house.app.db, { name: 'Made-up Visitor', username: 'made.up.visitor', role: 'guest', auth_kind: 'password', glyph: '🕯' });
    house.app.db.query('UPDATE users SET name = ?, blurb = ? WHERE id = ?').run('g'.repeat(41), 'g'.repeat(41), guest.id);
    const page = await desk();
    const row = page.all('.ad-person').find((el) => el.textContent.includes('g'.repeat(41)))!;
    expect(row.querySelectorAll('.ad-over').map((el) => el.textContent)).toEqual([NAME]);
  });
});

test('the family page and the Profile read view show no warning', async () => {
  const { slug } = await of(longBoth);
  const family = await openScreen(house, parent, async (me) => {
    const { Family } = await import('../client/src/screens/Family.tsx');
    return <Family me={me} go={() => {}} justArchived={null} onAdded={() => {}} />;
  });
  await family.settle(() => family.text().includes('n'.repeat(45)));
  expect(family.text()).not.toContain('longer than');
  await closeScreens();
  const profile = await openScreen(house, parent, async (me) => {
    const { Profile } = await import('../client/src/screens/Profile.tsx');
    return <Profile me={me} slug={slug} justAdded={false} go={() => {}} onSelfSaved={() => {}} onArchived={() => {}} />;
  });
  await profile.settle(() => profile.all('.fc-facts').length > 0);
  expect(profile.text()).toContain('b'.repeat(41));
  expect(profile.text()).not.toContain('longer than');
});
