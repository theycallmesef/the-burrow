// A house where the stress family lives: seeded into a throwaway database, asked
// through the app. Close it with `close()`: until then the family file and demo mode
// stay set, because the app reads its house words again on every request. Not all of
// it does: `FAMILY` (server/seed.ts) and `ZONES` (tasks/seed.ts) keep whichever family
// was set when their module first loaded in this test process.
import { createApp } from '../../server/app.ts';
import { issueSecrets, seed } from '../../server/seed.ts';
import { STRESS_FAMILY_FILE, type StressMember } from './stress-family.ts';

const HOUSE_ENV: Record<string, string | undefined> = {
  BURROW_FAMILY_CONFIG: STRESS_FAMILY_FILE,
  BURROW_DEMO_MODE: 'on',
  // Any of these would put another word over the stress family's own.
  BURROW_HOUSE_NAME: undefined,
  BURROW_DAILY_TITLE: undefined,
  BURROW_COIN_NAME: undefined,
  BURROW_THEME: undefined,
};

/** Sets each variable, or removes it when its value is undefined; answers what they held before, to set back. */
export function setEnv(values: Record<string, string | undefined>): Record<string, string | undefined> {
  const before = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  return before;
}

export async function stressHouse() {
  const before = setEnv(HOUSE_ENV);
  const app = createApp(':memory:');
  const close = () => { app.db.close(); setEnv(before); };
  try {
    seed(app.db);
    await issueSecrets(app.db);
  } catch (error) {
    close();
    throw error;
  }

  const send = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
    app.fetch(new Request(`http://burrow.local${path}`, { ...init, headers: { host: 'burrow.local', 'content-type': 'application/json', ...init.headers } }));
  /** Sign in as the login page does, with the username and password the family file gives. */
  const signIn = (member: StressMember) =>
    send('/api/session', { method: 'POST', body: JSON.stringify({ username: member.username, secret: member.password }) });

  const cookies = new Map<string, string>();
  /** What a member's screen reads at `path`; with no member, what the wall reads. A session that has ended (they were archived) is signed in again. */
  const get = async <T>(path: string, member?: StressMember): Promise<T> => {
    const read = async () => {
      if (member && !cookies.has(member.username)) {
        const res = await signIn(member);
        if (res.status !== 200) throw new Error(`sign in ${member.username}: ${res.status} ${await res.text()}`);
        cookies.set(member.username, res.headers.get('set-cookie')!.split(';')[0]!);
      }
      return send(path, member ? { headers: { cookie: cookies.get(member.username)! } } : {});
    };
    let res = await read();
    if (res.status === 401 && member && cookies.delete(member.username)) res = await read();
    if (res.status !== 200) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return await res.json() as T;
  };
  return { app, get, signIn, close };
}
