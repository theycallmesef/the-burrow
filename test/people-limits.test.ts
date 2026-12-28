// A name or a few words over the limit are refused when a parent adds or edits someone (#213); what somebody already
// has stays until it is changed.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { AdminPerson } from '../client/src/api.ts';
import { STRESS } from './fixtures/stress-family.ts';
import { stressHouse } from './fixtures/stress-house.ts';

const parent = STRESS.parents[0]!;
const says = { name: 'name must be at most 40 characters', blurb: 'blurb must be at most 40 characters' };

let house: Awaited<ReturnType<typeof stressHouse>>;
let cookie: string;
beforeAll(async () => {
  house = await stressHouse();
  cookie = (await house.signIn(parent)).headers.get('set-cookie')!.split(';')[0]!;
}, 60_000);
afterAll(() => house.close());

async function send(method: string, path: string, body: unknown) {
  const res = await house.app.fetch(new Request(`http://burrow.local${path}`, {
    method, body: JSON.stringify(body),
    headers: { host: 'burrow.local', origin: 'http://burrow.local', 'content-type': 'application/json', cookie },
  }));
  return { status: res.status, body: await res.json() as any };
}
const people = () => house.get<AdminPerson[]>('/api/admin/people', parent);
const audits = () => house.get<unknown[]>('/api/admin/audit', parent);
const edit = (id: string, patch: unknown) => send('PATCH', `/api/admin/people/${encodeURIComponent(id)}`, patch);

describe('adding someone', () => {
  const made = { name: 'Odalys', username: 'odalys', secret: 'a-long-password', role: 'member', auth_kind: 'password', glyph: '🐙' };

  test('a name or blurb over the limit is refused: nobody is made, nothing is audited', async () => {
    const before = [await people(), await audits()];
    for (const field of ['name', 'blurb'] as const) {
      const refused = await send('POST', '/api/admin/people', { ...made, [field]: 'x'.repeat(41) });
      expect(refused.status, field).toBe(400);
      expect(refused.body.message).toBe(says[field]);
    }
    expect([await people(), await audits()]).toEqual(before);
  });

  test('both at the limit are saved, an emoji counted as one', async () => {
    const saved = await send('POST', '/api/admin/people', { ...made, name: 'y'.repeat(40), blurb: ` ${'🦊'.repeat(40)} ` });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ name: 'y'.repeat(40), blurb: '🦊'.repeat(40) });
  });
});

describe('editing someone', () => {
  test('a parent\'s own profile edit has the same limits', async () => {
    const before = [await people(), await audits()];
    for (const field of ['name', 'blurb'] as const) {
      const refused = await send('PATCH', '/api/me/profile', { [field]: 'x'.repeat(41) });
      expect(refused.status, field).toBe(400);
      expect(refused.body.message).toBe(says[field]);
    }
    expect([await people(), await audits()]).toEqual(before);
  });

  test('a new name or blurb over the limit is refused, and nothing beside it is saved or audited', async () => {
    const { id } = (await people()).find((p) => p.username === STRESS.earners[0]!.username)!;
    const before = [await people(), await audits()];
    for (const field of ['name', 'blurb'] as const) {
      const refused = await edit(id, { title: 'Chief', [field]: 'x'.repeat(41) });
      expect(refused.status, field).toBe(400);
      expect(refused.body.message).toBe(says[field]);
    }
    expect([await people(), await audits()]).toEqual(before);
  });

  test('what is stored over the limit may be sent back unchanged, but not changed to something else over it', async () => {
    const { id } = (await people()).find((p) => p.username === STRESS.earners[1]!.username)!;
    // From before the limits, or seeded: a family file's words are stored as they were written, spaces and all.
    const old = { name: `${'n'.repeat(45)} `, blurb: 'b'.repeat(45), called: 'c'.repeat(30) };
    house.app.db.query('UPDATE users SET name = ?, blurb = ?, called = ? WHERE id = ?').run(old.name, old.blurb, old.called, id);

    const saved = await edit(id, { ...old, title: 'Chief' });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ ...old, title: 'Chief' });
    // The Profile page sends a name without the spaces around it.
    expect((await edit(id, { name: old.name.trim(), title: 'Captain' })).body).toMatchObject({ name: old.name.trim(), title: 'Captain' });

    for (const field of ['name', 'blurb'] as const) {
      const refused = await edit(id, { [field]: 'z'.repeat(44) });
      expect(refused.status, field).toBe(400);
      expect(refused.body.message).toBe(says[field]);
    }
    const shorter = await edit(id, { name: 'n'.repeat(40) });
    expect(shorter.body.name).toBe('n'.repeat(40));
  });
});
