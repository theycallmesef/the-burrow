// A person edits their own profile (#199): what `PATCH /api/me/profile` lets each role change, and the trace it leaves.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { ActivityLogPage, AdminPerson } from '../client/src/api.ts';
import { LIMITS } from '../shared/limits.ts';
import { STRESS, type StressMember } from './fixtures/stress-family.ts';
import { stressHouse } from './fixtures/stress-house.ts';

const parent = STRESS.parents[0]!;
const [child, otherChild] = STRESS.earners as [StressMember, StressMember];
const guest = { ...child, name: 'Gus Guest', username: 'gus.guest', password: 'a-long-guest-password' };

let house: Awaited<ReturnType<typeof stressHouse>>;
const cookies = new Map<string, string>();
beforeAll(async () => { house = await stressHouse(); }, 60_000);
afterAll(() => house.close());

async function send(member: StressMember | null, method: string, path: string, body: unknown, headers: Record<string, string> = {}) {
  if (member && !cookies.has(member.username)) {
    cookies.set(member.username, (await house.signIn(member)).headers.get('set-cookie')!.split(';')[0]!);
  }
  const res = await house.app.fetch(new Request(`http://burrow.local${path}`, {
    method, body: JSON.stringify(body),
    headers: {
      host: 'burrow.local', origin: 'http://burrow.local', 'content-type': 'application/json',
      ...(member ? { cookie: cookies.get(member.username)! } : {}), ...headers,
    },
  }));
  return { status: res.status, body: await res.json() as any };
}
const edit = (member: StressMember | null, patch: unknown) => send(member, 'PATCH', '/api/me/profile', patch);
const desk = async (member: { username: string }) =>
  (await house.get<AdminPerson[]>('/api/admin/people', parent)).find((p) => p.username === member.username)!;
const selfEdits = () =>
  house.get<{ actor: string; target: string; meta: string }[]>('/api/admin/audit?action=profile.edit', parent);

describe('a child', () => {
  test('changes their avatar and title: audited, in the activity, and the wall\'s stamp moves', async () => {
    const before = await desk(child);
    const stamp = await house.get<{ stamp: number }>('/api/panel/stamp');
    const saved = await edit(child, { glyph: '🐙', title: ' Chief of Socks ' });
    expect(saved).toEqual({
      status: 200,
      body: { name: before.name, glyph: '🐙', title: 'Chief of Socks', birthday: before.birthday, blurb: before.blurb },
    });
    expect(await desk(child)).toEqual({ ...before, glyph: '🐙', title: 'Chief of Socks' });

    const [row] = await selfEdits();
    expect(row).toMatchObject({ actor: `user:${before.id}`, target: before.id });
    expect(JSON.parse(row!.meta)).toEqual({ glyph: '🐙', title: 'Chief of Socks' });
    const log = await house.get<ActivityLogPage>('/api/admin/stats/log', parent);
    expect(log.items.find((item) => item.user_id === before.id && item.what === 'changed their own profile')).toBeDefined();
    expect(await house.get<{ stamp: number }>('/api/panel/stamp')).not.toEqual(stamp);
  });

  test('is refused every other field, and nothing beside it is saved', async () => {
    const before = await desk(otherChild);
    const audits = await selfEdits();
    const others = {
      name: 'Max', birthday: '2011-06-12', blurb: 'Hello', role: 'admin', username: 'max', sort: 1,
      pronoun: 'him', called: 'Boss', id: 'x', slug: 'x', secret: 'a-long-password', grants: [], nonsense: 1,
    };
    for (const [field, value] of Object.entries(others)) {
      expect((await edit(otherChild, { title: 'Sneaky', [field]: value })).status, field).toBe(403);
    }
    expect(await desk(otherChild)).toEqual(before);
    expect(await selfEdits()).toEqual(audits);
  });

  test('meets the Keeper\'s Desk\'s own refusals', async () => {
    const { id } = await desk(otherChild);
    for (const patch of [
      { title: 'x'.repeat(LIMITS.title + 1) }, { title: 'two\nlines' }, { glyph: 'hello' }, { glyph: '🐙🐙' }, { glyph: 'badge:' }, { glyph: '' }, {}, [], null,
    ]) {
      const refused = await edit(otherChild, patch);
      expect(refused.status, JSON.stringify(patch)).toBe(400);
      expect(refused).toEqual(await send(parent, 'PATCH', `/api/admin/people/${encodeURIComponent(id)}`, patch));
    }
  });

  test('saving what is already there leaves no trace', async () => {
    const audits = await selfEdits();
    expect((await edit(otherChild, { title: otherChild.title })).status).toBe(200);
    expect(await selfEdits()).toEqual(audits);
  });
});

test('a mark somebody already carries stays, resent or not; a new one must be an emoji', async () => {
  const made = await send(parent, 'POST', '/api/admin/people', {
    name: 'Mark Keeper', username: 'mark.keeper', secret: 'a-long-mark-password', role: 'member', auth_kind: 'password', glyph: '✦',
  });
  expect(made.status).toBe(200);
  const mark = { ...child, name: 'Mark Keeper', username: 'mark.keeper', password: 'a-long-mark-password' };
  const kept = await edit(mark, { glyph: '✦', title: 'Stargazer' });
  expect(kept.status).toBe(200);
  expect(kept.body).toMatchObject({ glyph: '✦', title: 'Stargazer' });
  expect((await edit(mark, { glyph: '✧' })).status).toBe(400);
});

test('a parent also changes name, birthday and a few words, but no account field', async () => {
  const before = await desk(parent);
  const patch = { name: 'Bart', glyph: '🐻', title: null, birthday: '1980-02-03', blurb: 'Private words' };
  expect(await edit(parent, patch)).toEqual({ status: 200, body: patch });
  expect(await desk(parent)).toEqual({ ...before, ...patch });
  // The log names a birthday and a few words as changed, never what they say.
  expect(JSON.parse((await selfEdits())[0]!.meta)).toEqual({ name: 'Bart', glyph: '🐻', title: null, birthday: true, blurb: true });
  for (const account of [{ role: 'member' }, { username: 'bart' }, { sort: 3 }, { called: 'Dad' }, { pronoun: 'him' }]) {
    expect((await edit(parent, account)).status).toBe(403);
  }
});

test('a guest, an agent and somebody not signed in are refused', async () => {
  const made = await send(parent, 'POST', '/api/admin/people', {
    name: guest.name, username: guest.username, secret: guest.password, role: 'guest', auth_kind: 'password', glyph: '🧪',
  });
  expect(made.status).toBe(200);
  expect((await edit(guest, { title: 'Visitor' })).status).toBe(403);
  expect((await desk(guest)).title).toBeNull();

  const { id, title } = await desk(otherChild);
  const minted = await send(parent, 'POST', '/api/admin/tokens', { name: 'helper', scopes: ['core:read', 'core:write'], user_id: id });
  expect(minted.status).toBe(200);
  expect((await send(null, 'PATCH', '/api/me/profile', { title: 'Robot' }, { authorization: `Bearer ${minted.body.token}` })).status).toBe(403);
  expect((await desk(otherChild)).title).toBe(title!);

  expect((await edit(null, { title: 'Nobody' })).status).toBe(401);
});
