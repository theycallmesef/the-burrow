/**
 * Which family file this house reads, and whether it is the stress family's.
 *
 * A leaf on purpose: the demo data asks from inside the modules, which
 * `seed.ts` itself loads, so nothing here may import the seed or a module.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function resolveFamilyConfigPath(): string {
  const envPath = process.env.BURROW_FAMILY_CONFIG?.trim();
  if (envPath && existsSync(envPath)) return envPath;
  const dbLocalPath = join(
    dirname(process.env.BURROW_DB || join(import.meta.dir, '../var/burrow.sqlite')),
    'family.local.json',
  );
  if (existsSync(dbLocalPath)) return dbLocalPath;
  const dataLocalPath = join(import.meta.dir, '../data/family.local.json');
  if (existsSync(dataLocalPath)) return dataLocalPath;
  return join(import.meta.dir, '../data/family.json');
}

let lastRead: { path: string; mtimeMs: number; stress: boolean } | null = null;

/** Whether the family file says `"stress": true`. Asked on every demo read, so the file is parsed again only when it changed. */
export function isStressFamily(): boolean {
  const path = resolveFamilyConfigPath();
  const { mtimeMs } = statSync(path);
  if (lastRead?.path !== path || lastRead.mtimeMs !== mtimeMs) {
    lastRead = { path, mtimeMs, stress: (JSON.parse(readFileSync(path, 'utf8')) as { stress?: unknown }).stress === true };
  }
  return lastRead.stress;
}
