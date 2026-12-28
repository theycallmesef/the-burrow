// Archiving and bringing back on the family's own pages (#201; approved mockup design/mockups/family-profiles.html,
// #196), mounted for real over the app itself. What the server does with it is family-archive.test.ts.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { AdminPerson } from '../client/src/api.ts';
import { setSkin } from '../client/src/skin.ts';
import { DEFAULT_SKIN, type SkinKey } from '../shared/skin.ts';
import { setDisabled } from '../server/auth.ts';
import { STRESS, type StressMember } from './fixtures/stress-family.ts';
import { stressHouse } from './fixtures/stress-house.ts';
import { closeScreens, on, openScreen } from './fixtures/stress-screen.ts';

const [parent, otherParent] = STRESS.parents as [StressMember, StressMember];
const [child, gone, asker, writer] = STRESS.earners as [StressMember, StressMember, StressMember, StressMember];

let house: Awaited<ReturnType<typeof stressHouse>>;
beforeAll(async () => { house = await stressHouse(); }, 60_000);
afterAll(() => house.close());
afterEach(async () => {
  await closeScreens();
  for (const person of await desk()) if (person.disabled_at !== null) setDisabled(house.app.db, person.id, false);
});

const desk = () => house.get<AdminPerson[]>('/api/admin/people', parent);
const of = async (member: StressMember) => (await desk()).find((p) => p.username === member.username)!;
const archive = async (...members: StressMember[]) => { for (const member of members) setDisabled(house.app.db, (await of(member)).id, true); };

async function family(viewer: StressMember, justArchived: string | null = null) {
  const screen = await openScreen(house, viewer, async (me) => {
    const { Family } = await import('../client/src/screens/Family.tsx');
    return <Family me={me} go={() => {}} justArchived={justArchived} onAdded={() => {}} />;
  });
  await screen.settle(() => screen.all('.fcard').length > 0 && screen.text().includes(DEFAULT_SKIN.profileStudiedToday));
  return { ...screen, section: () => screen.all('details.pf-archived')[0], cards: () => screen.all('.fcard h2').map((h) => h.textContent) };
}

async function editing(viewer: StressMember, subject: StressMember) {
  const { slug } = await of(subject);
  const archived: string[] = [];
  const screen = await openScreen(house, viewer, async (me) => {
    const { Profile } = await import('../client/src/screens/Profile.tsx');
    return <Profile me={me} slug={slug} justAdded={false} go={() => {}} onSelfSaved={() => {}} onArchived={(name) => { archived.push(name); }} />;
  });
  await screen.settle(() => screen.all('.fc-facts').length > 0);
  await screen.press('button[data-edit]');
  return { ...screen, archived, dialog: () => screen.all('dialog')[0], isAsking: () => screen.all('dialog')[0]!.hasAttribute('open') };
}

describe('the family page', () => {
  test('a parent sees who is archived, folded at its foot, and not among the family', async () => {
    await archive(gone, otherParent);
    const page = await family(parent);
    await page.settle(() => page.section() !== undefined);
    expect(page.cards()).toEqual(STRESS.members.filter((m) => m !== gone && m !== otherParent).map((m) => m.name));
    expect(page.section()!.hasAttribute('open')).toBe(false);
    expect(page.all('.pf-archived summary')[0]!.textContent).toBe('Archived2');
    const rows = page.all('.pf-archived li');
    expect(rows.map((row) => row.querySelectorAll('strong')[0]!.textContent)).toEqual([otherParent.name, gone.name]);
    expect(rows[1]!.textContent).toContain(gone.title);
    expect(page.all('button[data-back]')[1]!.getAttribute('aria-label')).toBe(`Bring back ${gone.name}`);
  });

  test('a child sees neither the section nor the person, and asks for nothing of the Desk', async () => {
    await archive(gone);
    const page = await family(child);
    expect(page.section()).toBeUndefined();
    expect(page.text()).not.toContain(gone.name);
  });

  test('with nobody archived there is no section; a disabled guest does not make one', async () => {
    const page = await family(parent);
    expect(page.section()).toBeUndefined();
    await closeScreens();
    const { createUser } = await import('../server/auth.ts');
    const guest = createUser(house.app.db, { name: 'Made-up Visitor', username: 'made.up.visitor', role: 'guest', auth_kind: 'password', glyph: '🕯' });
    setDisabled(house.app.db, guest.id, true);
    const again = await family(parent);
    expect(again.section()).toBeUndefined();
    expect(again.text()).not.toContain('Made-up Visitor');
  });

  test('Bring back returns them to the family and says so', async () => {
    await archive(gone);
    const page = await family(parent);
    await page.settle(() => page.section() !== undefined);
    const { id } = await of(gone);
    await page.press('button[data-back]');
    await page.settle(() => page.cards().includes(gone.name));
    expect(page.writes).toEqual([{ path: `/api/admin/people/${id}/enable`, method: 'POST', body: null }]);
    expect(page.section()).toBeUndefined();
    expect(page.all('.pf-notice')[0]!.textContent).toBe(`${gone.name} is back in the family.`);
    expect(page.cards()).toEqual(STRESS.members.map((m) => m.name));
  });

  test('one that fails says so on their row, and can be tried again', async () => {
    await archive(gone);
    const page = await family(parent);
    await page.settle(() => page.section() !== undefined);
    page.answer.next = async () => { throw new TypeError('offline'); };
    await page.press('button[data-back]');
    await page.settle(() => page.text().includes(`${gone.name} could not be brought back. Try again.`));
    expect(page.cards()).not.toContain(gone.name);
    page.answer.next = async () => Response.json({ error: 'forbidden', message: 'only a parent may' }, { status: 403 });
    await page.press('button[data-back]');
    await page.settle(() => page.text().includes(`${gone.name} could not be brought back: only a parent may.`));
    await page.press('button[data-back]');
    await page.settle(() => page.cards().includes(gone.name));
  });

  test('says who was just archived', async () => {
    const page = await family(parent, gone.name);
    expect(page.all('.pf-notice')[0]!.textContent).toBe(`${gone.name} is archived.`);
  });
});

describe('the edit form', () => {
  test('Archive asks first, naming them and their waiting asks; keeping them sends nothing', async () => {
    const page = await editing(parent, asker);
    expect(page.isAsking()).toBe(false);
    await page.settle(() => page.dialog()!.textContent.includes('waiting asks'));
    await page.press('button[data-archive]');
    expect(page.isAsking()).toBe(true);
    const said = page.dialog()!.textContent;
    expect(said).toContain(`Archive ${asker.name}?`);
    expect(said).toContain('Their 3 waiting asks are cancelled');
    expect(said).toContain('You can bring them back from Archived');
    // The first button takes the focus: the safe one.
    expect(page.all('dialog button')[0]!.textContent).toBe('Keep them here');
    await page.press('button[data-keep]');
    expect(page.isAsking()).toBe(false);
    expect(page.writes).toEqual([]);
  });

  test('a yes archives them through the Desk\'s route and leaves their profile', async () => {
    const page = await editing(parent, asker);
    const { id } = await of(asker);
    await page.press('button[data-archive]');
    await page.press('button[data-archive-yes]');
    await page.settle(() => page.archived.length > 0);
    expect(page.writes).toEqual([{ path: `/api/admin/people/${id}/disable`, method: 'POST', body: null }]);
    expect(page.archived).toEqual([asker.name]);
    expect((await of(asker)).disabled_at).not.toBeNull();
  });

  test('one that fails says so and stays open; a parent with no asks reads nothing of them', async () => {
    const page = await editing(parent, otherParent);
    await page.press('button[data-archive]');
    expect(page.dialog()!.textContent).not.toContain('waiting ask');
    page.answer.next = async () => Response.json({ error: 'internal', message: 'no' }, { status: 500 });
    await page.press('button[data-archive-yes]');
    await page.settle(() => page.dialog()!.textContent.includes('Not archived. Try again.'));
    expect(page.isAsking()).toBe(true);
    expect(page.archived).toEqual([]);
    // One the server refuses says why: trying again would not help.
    page.answer.next = async () => Response.json({ error: 'forbidden', message: 'only a parent may' }, { status: 403 });
    await page.press('button[data-archive-yes]');
    await page.settle(() => page.dialog()!.textContent.includes('Not archived: only a parent may.'));
  });

  test('a parent\'s own has no Archive, and says why', async () => {
    const page = await editing(parent, parent);
    expect(page.all('button[data-archive]')).toHaveLength(0);
    expect(page.dialog()).toBeUndefined();
    expect(page.all('.pf-foot')[0]!.textContent).toBe('You cannot archive yourself. Only another parent can.');
  });

  test('every new word is the skin\'s', async () => {
    const keys: SkinKey[] = ['profileArchive', 'profileArchiveLead', 'profileArchiveAsk', 'profileArchiveWhat', 'profileArchiveUndo', 'profileArchiveKeep'];
    const own: SkinKey[] = ['familyArchived', 'familyArchivedLead', 'familyBringBack', 'profileArchivedDone'];
    await archive(gone);
    setSkin({ ...DEFAULT_SKIN, ...Object.fromEntries([...keys, ...own].map((key) => [key, `Test ${key}`])) });
    const page = await editing(parent, asker);
    for (const key of keys) expect(page.text()).toContain(`Test ${key}`);
    await closeScreens();
    const asks: SkinKey[] = ['profileArchiveAsks', 'profileArchiveSelf', 'profileArchiveRefused', 'profileArchiveFailed'];
    setSkin({ ...DEFAULT_SKIN, ...Object.fromEntries(asks.map((key) => [key, `Test ${key}`])) });
    // Not `asker`: a test above gave their asks back.
    const asked = await editing(parent, writer);
    await asked.settle(() => asked.text().includes('Test profileArchiveAsks'));
    for (const [status, key] of [[403, 'profileArchiveRefused'], [500, 'profileArchiveFailed']] as const) {
      asked.answer.next = async () => Response.json({ error: 'no', message: 'no' }, { status });
      await asked.press('button[data-archive-yes]');
      await asked.settle(() => asked.text().includes(`Test ${key}`));
    }
    await closeScreens();
    setSkin({ ...DEFAULT_SKIN, profileArchiveSelf: 'Test profileArchiveSelf' });
    expect((await editing(parent, parent)).text()).toContain('Test profileArchiveSelf');
    await closeScreens();
    setSkin({ ...DEFAULT_SKIN, ...Object.fromEntries(own.map((key) => [key, `Test ${key}`])) });
    const list = await family(parent, 'Somebody');
    await list.settle(() => list.section() !== undefined);
    for (const key of own) expect(list.text()).toContain(`Test ${key}`);
  });
});

test('a letter from an archived person keeps their name, and there is no writing back', async () => {
  await archive(writer);
  const { id } = await of(writer);
  const { sealed } = await house.get<{ sealed: any[] }>('/api/m/owlery/mailbox', STRESS.reader);
  const letter = sealed.find((l) => l.sender === id)!;
  const { LetterView } = await import('../client/src/screens/Owlery.tsx');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const read = (from: typeof letter) => renderToStaticMarkup(
    <LetterView me={{ id: 'me', name: 'Me' } as any} people={[]} letter={from} opened={from} unsealed={() => {}} refreshed={() => {}} back={() => {}} sendBack={() => {}} />,
  );
  expect(read(letter)).toContain(`From ${writer.name}`);
  expect(read(letter)).not.toContain('ow-reply');
  expect(read({ ...letter, sender_name: undefined })).toContain('ow-reply');
});

test('the controls are 44 px or more, and the dialog keeps the page behind it still', () => {
  const css = readFileSync(new URL('../client/src/profile.css', import.meta.url), 'utf8');
  expect(css).toMatch(/\.pf-archived summary \{[^}]*min-height: 56px;/);
  expect(css).toMatch(/\.pf-dialog::backdrop \{[^}]*overflow: hidden; overscroll-behavior: contain;/);
  expect(css).toMatch(/\.pf-archived-who \{[^}]*overflow-wrap: anywhere;/);
});
