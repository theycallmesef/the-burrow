#!/usr/bin/env bun
/**
 * `bun run stress [--look <id>]`: The Burrow with the stress family living in it.
 *
 * It has its own port and its own folder, var/stress/, rebuilt at every start and
 * left behind after. Nothing the household set (its database, its live keys, its
 * house words) reaches it.
 *
 * The family file is read as the server's modules load, and Bun has already read
 * `.env` into this process, so the environment is replaced first and every server
 * module is imported after. Keep static imports of server code out of this file.
 */
import { existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
export const STRESS_PORT = 7790;
const USAGE = 'usage: bun run stress [--look <id>]';

/** The household's settings a stress run may keep: where and when it is, never what it holds. */
const KEPT = ['BURROW_TZ', 'BURROW_HOST', 'BURROW_WALL_NETS'];

type Env = Record<string, string | undefined>;

const stressDir = (root: string) => join(root, 'var', 'stress');

/** The environment a stress run lives in, given the one it was started from. */
export function stressEnv(inherited: Env, root = ROOT, look?: string): Env {
  const dir = stressDir(root);
  const kept = Object.entries(inherited).filter(([key]) => KEPT.includes(key) || (key !== 'PORT' && !key.startsWith('BURROW_')));
  return {
    // Its passwords are public, so only this computer may reach it unless BURROW_HOST says otherwise.
    BURROW_HOST: '127.0.0.1',
    ...Object.fromEntries(kept),
    BURROW_PORT: String(STRESS_PORT),
    BURROW_FAMILY_CONFIG: join(root, 'data', 'family.stress.json'),
    BURROW_DEMO_MODE: 'on',
    BURROW_DB: join(dir, 'burrow.sqlite'),
    BURROW_MEDIA: join(dir, 'media'),
    BURROW_EXPORT: join(dir, 'export'),
    BURROW_BACKUP: join(dir, 'backups'),
    BURROW_PENSIEVE_CACHE: join(dir, 'pensieve-cache'),
    ...(look ? { BURROW_THEME: look } : {}),
  };
}

/** The look `--look <id>` or `--look=<id>` names, if any. */
export function stressLook(args: string[]): string | undefined {
  if (args.length === 0) return undefined;
  const [flag, value] = args.length === 1 && args[0]!.startsWith('--look=') ? ['--look', args[0]!.slice('--look='.length)] : args;
  if (flag !== '--look' || args.length > 2) throw new Error(USAGE);
  if (!value) throw new Error(`--look needs a look's id\n${USAGE}`);
  return value;
}

/**
 * Empties `dir` and seeds a new database at `dbPath` with the stress family. The
 * environment must already be the stress run's: the seed reads the family file it names.
 */
export async function rebuildStressHouse(dir: string, dbPath: string): Promise<void> {
  rmSync(dir, { recursive: true, force: true });
  const { openDb } = await import('../server/db.ts');
  const { allMigrations } = await import('../server/modules/index.ts');
  const { issueSecrets, seed } = await import('../server/seed.ts');
  const db = openDb(dbPath, allMigrations());
  try {
    seed(db);
    await issueSecrets(db);
  } finally {
    db.close();
  }
}

/** Throws when something already answers on the stress port. */
export function refuseTakenPort(hostname: string): void {
  try {
    Bun.serve({ port: STRESS_PORT, hostname, fetch: () => new Response() }).stop(true);
  } catch {
    throw new Error(`Port ${STRESS_PORT} is taken. Is another stress run still going? Stop it first.`);
  }
}

async function main(): Promise<void> {
  const look = stressLook(process.argv.slice(2));
  const env = stressEnv(process.env, ROOT, look);
  for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
  Object.assign(process.env, env);

  const { loadLooks } = await import('../server/looks.ts');
  const looks = [...loadLooks().keys()];
  if (look && !looks.includes(look)) throw new Error(`No look is called "${look}" (have: ${looks.join(', ')})`);
  // Before the rebuild: a stress run still going holds the database open.
  refuseTakenPort(env.BURROW_HOST!);

  // A missing file would fall back to the household's own family.
  const { readFamilyConfig } = await import('../server/seed.ts');
  if (!existsSync(env.BURROW_FAMILY_CONFIG!) || !readFamilyConfig().stress) throw new Error(`${env.BURROW_FAMILY_CONFIG} is not a stress family file.`);

  if (!existsSync(join(ROOT, 'client', 'dist', 'index.html'))) {
    console.log('No built client yet; building it.');
    const build = Bun.spawnSync(['bun', 'run', 'build'], { cwd: ROOT, stdout: 'inherit', stderr: 'inherit' });
    if (build.exitCode !== 0) throw new Error('The client did not build.');
  }

  await rebuildStressHouse(stressDir(ROOT), env.BURROW_DB!);

  await import('../server/index.ts');

  const host = ['0.0.0.0', '::'].includes(env.BURROW_HOST!) ? 'localhost' : env.BURROW_HOST!;
  console.log(`\nThe stress family: http://${host}:${STRESS_PORT}  (wall: http://${host}:${STRESS_PORT}/panel)`);
  console.log(`Look: ${look ?? 'the default'}. Database: ${env.BURROW_DB}, rebuilt at every start.\n`);
  if (env.BURROW_HOST !== '127.0.0.1') console.log(`BURROW_HOST is ${env.BURROW_HOST}: other computers may reach this house, and its passwords are public.\n`);
  for (const m of readFamilyConfig().members) {
    const kind = m.role === 'admin' ? 'parent' : m.tasks === false ? 'child with nothing' : 'child';
    console.log(`  ${m.username.padEnd(40)}  ${m.password}  PIN ${m.pin}  ${kind}`);
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
