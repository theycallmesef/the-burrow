// A parent archives someone who has left the household and brings them back (#201), asked through the app as the
// family's browsers and the wall do. The people are the stress family, whose earners each have asks waiting.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import type { AdminPerson, FamilyPerson } from '../client/src/api.ts';
import type { KoinFamily } from '../client/src/screens/wall-settings/koin/koin-client.ts';
import { koinStory } from '../server/modules/tasks/koin-wall.ts';
import { wallShop } from '../server/modules/tasks/koin-shop.ts';
import { STRESS, type StressMember } from './fixtures/stress-family.ts';
import { setEnv, stressHouse } from './fixtures/stress-house.ts';

const [parent, otherParent] = STRESS.parents as [StressMember, StressMember];
const [child, sibling, asker, given] = STRESS.earners as [StressMember, StressMember, StressMember, StressMember];

let house: Awaited<ReturnType<typeof stressHouse>>;
// One house for the file (seeding hashes every password). Everybody archived in a test is back for the next; only the
// coin of whoever was archived differs by then, so the test of asks archives somebody no other test does.
beforeAll(async () => { house = await stressHouse(); }, 60_000);
afterAll(() => house.close());
afterEach(async () => {
  for (const gone of (await house.get<AdminPerson[]>('/api/admin/people', parent)).filter((p) => p.disabled_at !== null)) await send(`/api/admin/people/${gone.id}/enable`, parent);
});

const cookies = new Map<string, string>();
/** A signed-in member's write. Archiving ends their sessions, so a refused one signs in again. */
async function send(path: string, member: StressMember, body: unknown = {}, method = 'POST'): Promise<Response> {
  const signIn = async () => { cookies.set(member.username, (await house.signIn(member)).headers.get('set-cookie')!.split(';')[0]!); };
  if (!cookies.has(member.username)) await signIn();
  const write = () => house.app.fetch(new Request(`http://burrow.local${path}`, {
    method, body: JSON.stringify(body),
    headers: { host: 'burrow.local', origin: 'http://burrow.local', 'content-type': 'application/json', cookie: cookies.get(member.username)! },
  }));
  const res = await write();
  if (res.status !== 401) return res;
  await signIn();
  return write();
}
const audited = async (action: string) => (await house.get<{ target: string }[]>(`/api/admin/audit?action=${action}`, parent))[0]!.target;
const desk = async (member: StressMember) =>
  (await house.get<AdminPerson[]>('/api/admin/people', parent)).find((p) => p.username === member.username)!;
const archive = async (member: StressMember, by = parent) => send(`/api/admin/people/${(await desk(member)).id}/disable`, by);
const bringBack = async (member: StressMember, by = parent) => send(`/api/admin/people/${(await desk(member)).id}/enable`, by);
const roster = async (viewer: StressMember) => (await house.get<FamilyPerson[]>('/api/people', viewer)).map((p) => p.name);
const koin = () => house.get<KoinFamily>('/api/m/tasks/koin/family', parent);
const ledger = () => house.app.db.query<Record<string, unknown> & { user_id: string; kind: string; amount: number }, []>('SELECT * FROM tasks_koin ORDER BY seq').all();

describe('archiving', () => {
  test('takes a child off every list and the wall, and closes their sign-in', async () => {
    const { id } = await desk(child);
    const before = JSON.stringify(await house.get('/api/panel'));
    expect(before).toContain(child.name);
    const cookie = (await house.signIn(child)).headers.get('set-cookie')!.split(';')[0]!;
    const open = () => house.app.fetch(new Request('http://burrow.local/api/people', { headers: { host: 'burrow.local', cookie } }));
    expect((await open()).status).toBe(200);

    expect((await archive(child)).status).toBe(200);

    expect(await roster(parent)).toEqual(STRESS.members.filter((m) => m !== child).map((m) => m.name));
    expect(await roster(sibling)).not.toContain(child.name);
    const wall = JSON.stringify(await house.get('/api/panel'));
    expect(wall).not.toContain(child.name);
    expect(wall).not.toContain(id);
    for (const path of ['/api/m/scriptorium/progress', '/api/m/owlery/owls', '/api/m/scriptorium/ladder', '/api/m/tasks/family', '/api/m/scriptorium/stuck', '/api/admin/stats/overview', '/api/admin/illuminator']) {
      expect([path, JSON.stringify(await house.get(path, parent)).includes(id)]).toEqual([path, false]);
    }
    // The coin page still says whose each task is, as the assignment stays; its people and asks leave them out.
    const { people, asks } = await koin();
    expect(JSON.stringify([people, asks.waiting])).not.toContain(id);
    expect((await house.signIn(child)).status).toBe(401);
    // The session they had open ended with it.
    expect((await open()).status).toBe(401);
  });

  test('takes a parent off the lists too, and is audited', async () => {
    const { id } = await desk(otherParent);
    expect((await archive(otherParent)).status).toBe(200);
    expect(await roster(child)).not.toContain(otherParent.name);
    expect((await house.signIn(otherParent)).status).toBe(401);
    expect(await audited('admin.person.disable')).toBe(id);
  });

  test('no letter can be sent to them', async () => {
    const { id } = await desk(child);
    await archive(child);
    const res = await send('/api/m/owlery/letters', sibling, { audience: id, body_text: 'Are you there?' });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('choose somebody who lives here');
  });

  test('is a parent\'s alone', async () => {
    expect((await archive(sibling, child)).status).toBe(403);
    expect(await roster(parent)).toContain(sibling.name);
  });
});

describe('who cannot be archived', () => {
  test('yourself, while another parent is here', async () => {
    const res = await archive(parent);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('you cannot archive yourself');
    expect(await roster(parent)).toContain(parent.name);
  });

  test('the last parent', async () => {
    await archive(otherParent);
    const res = await archive(parent);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('nobody holding the keys');
    expect(await roster(parent)).toContain(parent.name);
  });
});

describe('a child\'s waiting asks', () => {
  test('are cancelled and their coin returned, by new rows alone', async () => {
    const { id } = await desk(asker);
    const before = await koin();
    const waiting = before.asks.waiting.filter((a) => a.user_id === id);
    expect(waiting).toHaveLength(3);
    const held = waiting.reduce((sum, a) => sum + a.price, 0);
    const balance = before.people.find((p) => p.id === id)!.balance;
    const rows = ledger();

    await archive(asker);

    const after = ledger();
    expect(after.slice(0, rows.length)).toEqual(rows);
    const added = after.slice(rows.length);
    expect(added.map((r) => [r.user_id, r.kind, r.amount, r.decides])).toEqual(waiting.map((a) => [id, 'refund', a.price, a.seq]));
    expect(added.every((r) => r.by_person !== id)).toBe(true);
    const asks = (await koin()).asks.waiting;
    expect(asks).toEqual(before.asks.waiting.filter((a) => a.user_id !== id));
    // Neither the parents' page nor the child's shop puts them down to a task taken back.
    expect((await koin()).asks.answered_today.filter((a) => a.user_id === id).map((a) => a.outcome)).toEqual(['archived', 'archived', 'archived']);
    expect(wallShop(house.app.db, id).answered.slice(0, 3).map((a) => a.outcome)).toEqual(['archived', 'archived', 'archived']);
    const late = await send(`/api/m/tasks/koin/requests/${waiting[0]!.seq}/yes`, parent);
    expect(await late.json()).toMatchObject({ state: 'already', outcome: 'archived' });

    await bringBack(asker);
    expect((await koin()).people.find((p) => p.id === id)!.balance).toBe(balance + held);
    // Archived again with nothing waiting, nothing more is written.
    await archive(asker);
    expect(ledger()).toHaveLength(after.length);

    // Their own coin page does not blame a task for it.
    const story = koinStory(house.app.db, id, null);
    expect(story.rows.slice(0, 3).map((r) => [r.kind, r.reason, r.because_task])).toEqual(Array(3).fill(['refund', 'released', null]));
  });
});

describe('the wall', () => {
  test('no longer shows a letter they sent to everyone, nor names them as the work calendar\'s person', async () => {
    const { viewFeeds, feedRow, seedFeeds } = await import('../server/modules/calendar/feeds.ts');
    const before = setEnv({ BURROW_CAL_WORK_PERSON: otherParent.username, BURROW_CAL_WORK_LABEL: undefined });
    try {
      const { db } = house.app;
      const { id } = await desk(otherParent);
      db.query("INSERT INTO owlery_owls (user_id, portrait, name, claimed_at) VALUES (?, 1, 'Pip', ?) ON CONFLICT DO NOTHING").run(id, new Date().toISOString());
      const sent = new Date(Date.now() - 3_600_000).toISOString();
      db.query("INSERT INTO owlery_letters (id, sender, audience, body_text, sent_at, deliver_at) VALUES ('made-up-letter', ?, 'everyone', 'A made-up hello', ?, ?)").run(id, sent, sent);
      seedFeeds(db, Date.now());
      const wall = async () => JSON.stringify(await house.get('/api/panel'));
      const work = () => viewFeeds(db, Date.now()).find((feed) => feed.id === 'work')!;
      expect(await wall()).toContain('A made-up hello');
      expect(feedRow(db, 'work')!.person_id).toBe(id);
      expect(work().label).toContain(otherParent.name);
      await archive(otherParent);
      expect(await wall()).not.toContain('A made-up hello');
      expect(await wall()).not.toContain(otherParent.name);
      expect(work()).toMatchObject({ person: null, label: 'Work · work' });
      // The house restarts meanwhile: the calendar is still theirs, unnamed, and no mistake is reported.
      seedFeeds(db, Date.now());
      expect(work()).toMatchObject({ person: null, label: 'Work · work', last_error: null });
      await bringBack(otherParent);
      expect(work().label).toContain(otherParent.name);
    } finally { setEnv(before); }
  });
});

describe('what no longer counts or reaches them', () => {
  test('a letter on its way to them is not among the wall\'s flights', async () => {
    const [{ id }, { id: from }] = [await desk(child), await desk(sibling)];
    const { db } = house.app;
    const later = new Date(Date.now() + 3_600_000).toISOString();
    db.query("INSERT INTO owlery_letters (id, sender, audience, body_text, sent_at, deliver_at) VALUES ('made-up-flight', ?, ?, 'On its way', ?, ?)").run(from, id, new Date().toISOString(), later);
    const { owlery } = await import('../server/modules/owlery/index.ts');
    const flights = () => (owlery.panel!({ db, today: new Date() } as never) as { flights: unknown[] }).flights.length;
    const before = flights();
    expect(before).toBeGreaterThan(0);
    await archive(child);
    expect(flights()).toBeLessThan(before);
  });

  test('no messenger can be claimed for them', async () => {
    const { claimOwl } = await import('../server/modules/owlery/index.ts');
    const { db } = house.app;
    const { id } = await desk(child);
    const claim = () => db.transaction(() => { db.query('DELETE FROM owlery_owls WHERE user_id = ?').run(id); claimOwl(db, id, 1, 'Pip'); throw new Error('claimed'); })();
    expect(claim).toThrow('claimed');
    await archive(child);
    expect(claim).toThrow('choose somebody who lives here');
  });

  test('their due cards and verses are not in the household\'s load', async () => {
    const { householdLoad } = await import('../server/modules/scriptorium/load.ts');
    const { db } = house.app;
    const { id } = await desk(child);
    const at = new Date();
    const verse = db.query<{ note_id: string }, [string]>('SELECT note_id FROM verse_state WHERE user_id = ? LIMIT 1').get(id)!;
    db.query('UPDATE verse_state SET due = ?, suspended = 0 WHERE user_id = ? AND note_id = ?').run(at.toISOString(), id, verse.note_id);
    const total = () => [...householdLoad(db, at, 1).values()].reduce((sum, n) => sum + n, 0);
    const before = total();
    await archive(child);
    expect(total()).toBeLessThan(before);
  });
});

describe('what they did', () => {
  test('keeps an archived person\'s name on the letters sent to them', async () => {
    const { id } = await desk(child);
    const sent = async () => (await house.get<{ letters: { audience: string; audience_name?: string }[] }>('/api/m/owlery/outbox', sibling)).letters.filter((l) => l.audience === id);
    const at = new Date(Date.now() - 3_600_000).toISOString();
    house.app.db.query("INSERT INTO owlery_letters (id, sender, audience, body_text, sent_at, deliver_at) VALUES ('made-up-note', ?, ?, 'A made-up note', ?, ?)").run((await desk(sibling)).id, id, at, at);
    expect(await sent()).not.toHaveLength(0);
    expect((await sent()).every((l) => l.audience_name === undefined)).toBe(true);
    await archive(child);
    const after = await sent();
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((l) => l.audience_name === child.name)).toBe(true);
  });

  test('keeps an archived person\'s name on the letters between them and others', async () => {
    const [{ id }, reader] = [await desk(sibling), child];
    const letters = async () => (await house.get<{ sealed: { sender: string; sender_name?: string }[] }>('/api/m/owlery/mailbox', reader)).sealed.filter((l) => l.sender === id);
    const before = await letters();
    expect(before.length).toBeGreaterThan(0);
    // Somebody on the people list is named from it.
    expect(before.every((l) => l.sender_name === undefined)).toBe(true);
    await archive(sibling);
    const after = await letters();
    expect(after).toHaveLength(before.length);
    expect(after.every((l) => l.sender_name === sibling.name)).toBe(true);
  });

  test('keeps an archived parent\'s name on a day they pardoned', async () => {
    const { id } = await desk(child);
    type Cells = { tasks: { id: string; cells: { day: string; state: string; pardon?: { by_name: string | null } | null }[] }[] };
    const record = () => house.get<Cells>(`/api/m/tasks/record?user=${id}`, parent);
    const made = await send('/api/m/tasks/tasks', parent, { name: 'A made-up job', who: [id], rule: { freq: 'daily', interval: 1 }, habit: true });
    const task = (await made.json() as { id: string }).id;
    const { day } = (await record()).tasks.find((t) => t.id === task)!.cells.at(-1)!;
    expect((await send('/api/m/tasks/pardons', otherParent, { task_id: task, user_id: id, day })).status).toBe(200);
    await archive(otherParent);
    expect((await record()).tasks.find((t) => t.id === task)!.cells.at(-1)).toMatchObject({ state: 'pardoned', pardon: { by_name: otherParent.name } });
  });

  test('keeps an archived parent\'s name on the coin they gave', async () => {
    const { id } = await desk(given);
    const gift = { user_id: id, amount: 7, reason: 'For a made-up kindness', request_key: crypto.randomUUID() };
    expect((await send('/api/m/tasks/koin/hand', otherParent, gift)).status).toBe(200);
    const newest = () => koinStory(house.app.db, id, null).rows[0]!;
    expect(newest()).toMatchObject({ kind: 'give', amount: 7, by: expect.any(String) });
    const { by } = newest();
    await archive(otherParent);
    expect(newest().by).toBe(by);
  });
});

describe('a task they share', () => {
  test('can still be changed, and is theirs again once they are back', async () => {
    const [{ id }, { id: other }] = [await desk(child), await desk(sibling)];
    const { id: task } = await (await send('/api/m/tasks/tasks', parent, { name: 'A shared made-up job', who: [id, other] })).json() as { id: string };
    const { id: theirs } = await (await send('/api/m/tasks/tasks', parent, { name: 'Another made-up job', who: [other] })).json() as { id: string };
    await archive(child);

    const renamed = await send(`/api/m/tasks/tasks/${task}`, parent, { name: 'A renamed job', who: [id, other], mode: 'each' }, 'PATCH');
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toMatchObject({ name: 'A renamed job', who: [id, other] });
    expect((await send(`/api/m/tasks/tasks/${task}/assign`, parent, { who: [other, id], mode: 'turns' })).status).toBe(200);
    // Nothing new is given to somebody archived.
    expect((await send(`/api/m/tasks/tasks/${theirs}`, parent, { who: [other, id] }, 'PATCH')).status).toBe(400);

    await send(`/api/m/tasks/tasks/${task}/assign`, parent, { who: [id, other], mode: 'each' });
    await bringBack(child);
    const today = await house.get<{ items: { name: string }[] }>(`/api/m/tasks/today?user=${id}`, parent);
    expect(today.items.map((i) => i.name)).toContain('A renamed job');
  });

  const today = async (id: string) => (await house.get<{ items: { name: string }[] }>(`/api/m/tasks/today?user=${id}`, parent)).items.map((i) => i.name);
  const turns = async (name: string, rule: object) => {
    const [{ id }, { id: other }] = [await desk(child), await desk(sibling)];
    const made = await send('/api/m/tasks/tasks', parent, { name, who: [id, other], mode: 'turns', rule });
    return { id, other, task: (await made.json() as { id: string }).id };
  };

  test('their turn goes to the next person while they are archived, and is theirs again once they are back', async () => {
    for (const rule of [{ freq: 'daily', interval: 1 }, { freq: 'once' }]) {
      const name = `A made-up ${rule.freq} turn`;
      const { id, other } = await turns(name, rule);
      expect([(await today(id)).includes(name), (await today(other)).includes(name)]).toEqual([true, false]);
      await archive(child);
      expect(await today(other)).toContain(name);
      const marks = JSON.stringify(await house.get('/api/panel'));
      expect(marks).toContain(name);
      await bringBack(child);
      expect([(await today(id)).includes(name), (await today(other)).includes(name)]).toEqual([true, false]);
    }
  });

  test('a turn they did before leaving is asked of nobody else', async () => {
    for (const rule of [{ freq: 'daily', interval: 1 }, { freq: 'once' }]) {
      const name = `A finished made-up ${rule.freq} turn`;
      const { other, task } = await turns(name, rule);
      expect((await send('/api/m/tasks/marks', child, { task_id: task, part: 'anytime', done: true })).status).toBe(200);
      await archive(child);
      expect(await today(other)).not.toContain(name);
      await bringBack(child);
    }
  });

  test('a deck no longer counts them among who studies it', async () => {
    const { id } = await desk(child);
    const { db } = house.app;
    const deck = db.query<{ deck_id: string }, [string]>('SELECT deck_id FROM deck_members WHERE user_id = ? LIMIT 1').get(id)!.deck_id;
    const studying = async () => (await house.get<{ id: string; members: number }[]>('/api/m/scriptorium/decks', parent)).find((d) => d.id === deck)!.members;
    const before = await studying();
    await archive(child);
    expect(await studying()).toBe(before - 1);
  });
});

describe('bringing back', () => {
  test('restores a child with their sign-in, letters and tasks, audited', async () => {
    const { id } = await desk(child);
    const tasks = async () => (await house.get<{ lists: { id: string; total: number }[] }>('/api/m/tasks/family', parent)).lists.find((l) => l.id === id)?.total;
    const [lists, assigned] = [await roster(parent), await tasks()];
    const letters = async () => (await house.get<{ sealed: unknown[] }>('/api/m/owlery/mailbox', parent)).sealed.length;
    const kept = await letters();
    expect(assigned).toBeGreaterThan(0);
    await archive(child);
    expect(await tasks()).toBeUndefined();
    expect((await bringBack(child)).status).toBe(200);
    expect(await roster(parent)).toEqual(lists);
    expect(await tasks()).toBe(assigned!);
    expect((await house.signIn(child)).status).toBe(200);
    expect(JSON.stringify(await house.get('/api/panel'))).toContain(child.name);
    expect(await letters()).toBe(kept);
    expect(await audited('admin.person.enable')).toBe(id);
  });

  test('is a parent\'s alone', async () => {
    await archive(otherParent);
    expect((await bringBack(otherParent, child)).status).toBe(403);
    expect((await bringBack(otherParent)).status).toBe(200);
    expect((await house.signIn(otherParent)).status).toBe(200);
  });
});
