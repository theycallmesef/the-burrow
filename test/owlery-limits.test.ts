// The Owlery's text limits from the shared list (#296): an owl's name, a text box, and a letter's plain body.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { openDb } from '../server/db.ts';
import { writeExport } from '../server/export.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import { claimOwl, MAX_POSITIONED_TEXTS, sendLetter } from '../server/modules/owlery/index.ts';
import { restore } from '../server/restore-drill.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { FirstVisitView } from '../client/src/screens/Owlery.tsx';
import { LIMITS } from '../shared/limits.ts';

let tmp: string;
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-owlery-limits-'));
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function household() {
  const app = createApp(join(tmp, `${rid('app')}.sqlite`));
  seedUsers(app.db);
  return app;
}

function cookieFor(app: ReturnType<typeof createApp>, name: string): string {
  const raw = rid('sid') + crypto.randomUUID().replaceAll('-', '');
  const at = new Date();
  app.db
    .query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), userId(name), at.toISOString(), new Date(at.getTime() + 60_000).toISOString(), 'owlery-limits');
  return `${COOKIE}=${raw}`;
}

function call(app: ReturnType<typeof createApp>, path: string, method: string, cookie: string, body: unknown) {
  return app.fetch(
    new Request(`http://burrow.local/api/m/owlery${path}`, {
      method,
      headers: { origin: 'http://burrow.local', host: 'burrow.local', cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

const box = (id: string, text: string) => ({ id, type: 'text', x: 500, y: 500, text });
const count = (app: ReturnType<typeof createApp>) =>
  app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM owlery_letters').get()!.n;

describe('an owl name', () => {
  test('at the limit it is claimed, one more is refused with the shared message', async () => {
    const app = household();
    const over = await call(app, '/owl', 'POST', cookieFor(app, 'Maya'), { portrait: 1, name: '🦉'.repeat(LIMITS.owl_name + 1) });
    expect(over.status).toBe(400);
    expect(JSON.stringify(await over.json())).toContain(`owl_name must be at most ${LIMITS.owl_name} characters`);
    const at = await call(app, '/owl', 'POST', cookieFor(app, 'Maya'), { portrait: 1, name: ` ${'🦉'.repeat(LIMITS.owl_name)} ` });
    expect(at.status).toBe(200);
    expect((await at.json()).owl.name).toBe('🦉'.repeat(LIMITS.owl_name));
  });

  test('a rename: at the limit saves, one more is refused', async () => {
    const app = household();
    claimOwl(app.db, userId('Maya'), 1, 'Athena');
    const parent = cookieFor(app, 'Alex');
    const rename = (name: string) => call(app, `/owl/${userId('Maya')}`, 'PATCH', parent, { name });
    const over = await rename('x'.repeat(LIMITS.owl_name + 1));
    expect(over.status).toBe(400);
    expect(JSON.stringify(await over.json())).toContain(`owl_name must be at most ${LIMITS.owl_name} characters`);
    expect((await rename('x'.repeat(LIMITS.owl_name))).status).toBe(200);
    expect((await call(app, `/owl/${userId('Maya')}`, 'PATCH', parent, { portrait: 3, name: 'x'.repeat(LIMITS.owl_name) })).status).toBe(200);
  });

  test("the owls table's own name check holds the same limit, so no owl name is ever longer", () => {
    const schema = readFileSync(join(import.meta.dir, '..', 'server/modules/owlery/schema.sql'), 'utf8');
    expect(schema).toContain(`name       TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND ${LIMITS.owl_name})`);
  });

  test('a blank name is still asked for', () => {
    const app = household();
    expect(() => claimOwl(app.db, userId('Maya'), 1, '   ')).toThrow('give her a name');
  });
});

describe('a letter', () => {
  test("a plain body holds as much as a letter's text boxes", () => {
    expect(LIMITS.body_text as number).toBe(MAX_POSITIONED_TEXTS * LIMITS.text_box);
  });

  test('a text box at its limit sends, one more is refused with the shared message', () => {
    const app = household();
    const maya = userId('Maya');
    claimOwl(app.db, maya, 1, 'Athena');
    const objects = (text: string) => JSON.stringify({ objects: [box('t', text)] });
    expect(() => sendLetter(app.db, maya, { audience: userId('Leo'), objects_json: objects('x'.repeat(LIMITS.text_box + 1)) }, new Date(), 120)).toThrow(
      `text_box must be at most ${LIMITS.text_box} characters`,
    );
    expect(count(app)).toBe(0);
    sendLetter(app.db, maya, { audience: userId('Leo'), objects_json: objects('x'.repeat(LIMITS.text_box)) }, new Date(), 120);
    expect(count(app)).toBe(1);
  });

  test('a plain body at its limit sends, one more is refused with the shared message', () => {
    const app = household();
    const maya = userId('Maya');
    claimOwl(app.db, maya, 1, 'Athena');
    expect(() => sendLetter(app.db, maya, { audience: userId('Leo'), body_text: 'é'.repeat(LIMITS.body_text + 1) }, new Date(), 120)).toThrow(
      `body_text must be at most ${LIMITS.body_text} characters`,
    );
    expect(count(app)).toBe(0);
    sendLetter(app.db, maya, { audience: userId('Leo'), body_text: ` ${'é'.repeat(LIMITS.body_text)}\n` }, new Date(), 120);
    expect(count(app)).toBe(1);
  });

  test('eight full text boxes send, though their words joined run past the plain body limit', () => {
    const app = household();
    const maya = userId('Maya');
    claimOwl(app.db, maya, 1, 'Athena');
    const boxes = Array.from({ length: 8 }, (_, i) => ({ ...box(`t${i}`, 'x'.repeat(LIMITS.text_box)), y: i * 100 }));
    const joined = boxes.map((b) => b.text).join('\n\n');
    expect(joined.length).toBeGreaterThan(LIMITS.body_text);
    sendLetter(app.db, maya, { audience: userId('Leo'), body_text: joined, objects_json: JSON.stringify({ objects: boxes }) }, new Date(), 120);
    expect(count(app)).toBe(1);
  });

  test('letters already longer than the limits still export and restore whole', () => {
    const app = household();
    const maya = userId('Maya');
    claimOwl(app.db, maya, 1, 'Athena');
    const body = 'y'.repeat(LIMITS.body_text + 500);
    const objects = JSON.stringify({ objects: [box('t', 'z'.repeat(LIMITS.text_box + 500))] });
    const at = new Date(Date.now() - 60_000).toISOString();
    app.db
      .query(
        `INSERT INTO owlery_letters (id, sender, audience, body_text, objects_json, sent_at, deliver_at)
         VALUES ('long', ?, ?, ?, ?, ?, ?)`,
      )
      .run(maya, userId('Leo'), body, objects, at, at);
    const dir = join(tmp, rid('export'));
    writeExport(app.db, dir);
    const target = join(tmp, `${rid('restored')}.sqlite`);
    restore(dir, target, join(tmp, rid('media')));
    const restored = openDb(target, allMigrations());
    try {
      expect(restored.query<{ body_text: string; objects_json: string }, []>("SELECT body_text, objects_json FROM owlery_letters WHERE id = 'long'").get()).toEqual({
        body_text: body,
        objects_json: objects,
      });
    } finally {
      restored.close();
    }
  });
});

describe('the inputs take their limit from the shared list', () => {
  test('the owl name input stops at the limit and says how many are left near it', () => {
    const view = (owlName: string) =>
      renderToStaticMarkup(
        createElement(FirstVisitView, {
          me: { name: 'Maya' },
          portrait: 1,
          onPortrait: () => {},
          owlName,
          onName: () => {},
          notice: null,
          pending: false,
          onSubmit: () => {},
        }),
      );
    expect(view('Athena')).toContain(`maxLength="${LIMITS.owl_name}"`);
    expect(view('Athena')).not.toContain('data-left');
    expect(view('x'.repeat(LIMITS.owl_name - 3))).toContain('3 left');
  });

  test('no Owlery text limit number is written outside the shared list', () => {
    const read = (path: string) => readFileSync(join(import.meta.dir, '..', path), 'utf8');
    const server = read('server/modules/owlery/index.ts');
    const client = read('client/src/screens/Owlery.tsx');
    expect(server).not.toMatch(/MAX_POSITIONED_TEXT_LENGTH|\b2_?000\b|> 40\b/);
    expect(client).not.toMatch(/MAX_POSITIONED_TEXT_LENGTH|maxLength=\{\d/);
    expect(client).toContain('maxLength={LIMITS.text_box}');
    expect(client).toContain("leftHint('text_box', box.text)");
  });
});
