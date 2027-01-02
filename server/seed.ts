import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { openDb, defaultDbPath, hasTable, type DB } from './db.ts';
import { resolveFamilyConfigPath } from './family-file.ts';
import { allMigrations } from './modules/index.ts';
import {
  addMember,
  ensureStates,
  ensureVerseStates,
  upsertDeck,
  upsertNote,
} from './modules/scriptorium/index.ts';
import { did, now, slugify } from './lib/ids.ts';
import { joinLines } from './lib/text.ts';
import { activeLook, type LookPack } from './looks.ts';
import { brandingOf, DEFAULT_SKIN, resolveSkin, type HouseBranding, type Skin } from '../shared/skin.ts';
import { setSecret } from './auth.ts';
import { glyphProblem, titleProblem } from '../shared/glyph.ts';
import { skinWordProblems, tooLong } from '../shared/limits.ts';
import { seedTasks } from './modules/tasks/seed.ts';
import { seedStressLetters } from './modules/owlery/seed.ts';

function repoRoot(): string {
  return resolve(import.meta.dir, '..');
}

export type RawFamilyRole = 'admin' | 'member' | 'parent' | 'child' | 'guest';

export function normalizeFamilyRole(role: unknown): 'admin' | 'member' | 'guest' {
  if (role === 'admin' || role === 'parent') return 'admin';
  if (role === 'guest') return 'guest';
  if (role === 'member' || role === 'child') return 'member';
  return 'member';
}

export function normalizePronoun(pronoun: unknown): 'her' | 'him' | null {
  if (typeof pronoun !== 'string') return null;
  const p = pronoun.trim().toLowerCase();
  if (p === 'him' || p === 'he' || p === 'he/him' || p === 'his') return 'him';
  if (p === 'her' || p === 'she' || p === 'she/her' || p === 'hers') return 'her';
  return null;
}

export { resolveFamilyConfigPath };

export function familyConfigPath(): string {
  return resolveFamilyConfigPath();
}

const CATECHISM = join(repoRoot(), 'data', 'family-catechism.md');

export type SeedUser = {
  name: string;
  username: string;
  role: 'admin' | 'member' | 'guest';
  auth: 'password';
  glyph: string;
  birthday: string | null;
  blurb: string;
  sort: number;
  deck: boolean;
  pronoun?: 'him' | 'her' | null;
  called?: string;
  title?: string;
  pin?: string;
  earnsKoin?: boolean;
  /** `false` leaves this child out of the seeded habits, and out of the stress family's mail. */
  tasks?: boolean;
  /** A fixed sign-in, used only for a stress family; everyone else gets a generated one. */
  password?: string;
};

export type FamilyConfig = {
  /** The stress family says so in its file; no real household does. */
  stress: boolean;
  houseName: string;
  dailyTitle: string;
  coinName: string;
  /** The file in data/ that fills the Family Verses deck. */
  versesFile: string;
  members: SeedUser[];
  zones: [string, string[]][];
  habits: [string, number, number][];
  shop: [string, number][];
};

export type { HouseBranding } from '../shared/skin.ts';

/** A branding word as the family config gives it: trimmed, or '' when it is unset or not text. */
function configWord(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * The family file as a server reads it: a name, blurb or house word over its limit is let through,
 * so a house already living with one still starts. The seed reads it with `readFamilyConfig`.
 */
export function readFamilyConfigUnchecked(configPath = resolveFamilyConfigPath()): FamilyConfig {
  const raw = JSON.parse(readFileSync(configPath, 'utf8')) as Partial<FamilyConfig> & {
    members?: (Partial<SeedUser> & { role?: RawFamilyRole; pronoun?: string | null })[];
  };
  return {
    stress: raw.stress === true,
    houseName: configWord(raw.houseName) || DEFAULT_SKIN.houseName,
    dailyTitle: configWord(raw.dailyTitle) || DEFAULT_SKIN.dailyTitle,
    coinName: configWord(raw.coinName) || DEFAULT_SKIN.coinName,
    // Written here, not as a constant: tasks/seed.ts reads the config while this module is still loading.
    versesFile: configWord(raw.versesFile) || 'family-verses.md',
    members: (raw.members ?? []).map((m, idx) => {
      // A roster with a malformed badge glyph or a bad title is refused, not half-seeded (verify-custom says the same).
      const bad = (typeof m.glyph === 'string' ? glyphProblem(m.glyph.trim()) : null) ?? (m.title === undefined ? null : titleProblem(m.title));
      if (bad) throw new Error(`family config: ${String(m.name ?? `member ${idx + 1}`)}: ${bad}`);
      const pronoun = normalizePronoun(m.pronoun);
      return {
        name: joinLines(String(m.name ?? '')),
        username: String(m.username ?? ''),
        role: normalizeFamilyRole(m.role),
        auth: 'password' as const,
        glyph: typeof m.glyph === 'string' && m.glyph.trim() ? m.glyph : '🙂',
        birthday: m.birthday ?? null,
        blurb: typeof m.blurb === 'string' ? joinLines(m.blurb) : '',
        sort: typeof m.sort === 'number' ? m.sort : (idx + 1) * 10,
        deck: m.deck ?? true,
        ...(pronoun ? { pronoun } : {}),
        ...(m.called ? { called: m.called } : {}),
        ...(typeof m.title === 'string' && m.title.trim() ? { title: m.title.trim() } : {}),
        ...(m.pin ? { pin: m.pin } : {}),
        ...(m.earnsKoin !== undefined ? { earnsKoin: m.earnsKoin } : {}),
        ...(m.tasks !== undefined ? { tasks: m.tasks } : {}),
        ...(m.password ? { password: m.password } : {}),
      };
    }),
    zones: raw.zones ?? [],
    habits: raw.habits ?? [],
    shop: raw.shop ?? [],
  };
}

/** The family file as the seed reads it: refused when a name, a blurb or a house word from any source is over its limit. */
export function readFamilyConfig(configPath = resolveFamilyConfigPath()): FamilyConfig {
  const config = readFamilyConfigUnchecked(configPath);
  const problems = [
    ...houseWordProblems(config),
    ...config.members.flatMap((m) => personTextProblems(m).map((problem) => `${m.name}: ${problem}`)),
    ...envHouseWordProblems(),
    ...lookHouseWordProblems(activeLook(), configPath),
  ];
  if (problems.length) throw new Error(`family config: ${problems.join('; ')}`);
  return config;
}

/** Why a person's name or blurb is too long, measured as the seed would store it. */
export function personTextProblems(person: { name?: unknown; blurb?: unknown }): string[] {
  return (['name', 'blurb'] as const).flatMap((field) => {
    const value = person[field];
    return (typeof value === 'string' && tooLong(field, joinLines(value))) || [];
  });
}

/** Why any of these house words is too long; one that is absent is fine. */
export function houseWordProblems(words: Partial<Record<keyof HouseBranding, unknown>>): string[] {
  return BRANDING_ENV.flatMap(([field]) => tooLong(field, configWord(words[field])) ?? []);
}

/** The same for the house words the environment sets, naming the variable. */
export function envHouseWordProblems(): string[] {
  return BRANDING_ENV.flatMap(([field, env]) => houseWordProblems({ [field]: process.env[env] }).map((problem) => `${env}: ${problem}`));
}

/** The same for a look's own house words, with this family's surname filled in. */
export function lookHouseWordProblems(look: LookPack, configPath = resolveFamilyConfigPath()): string[] {
  return houseWordProblems(fillSurname(look.skin, familySurname(configPath)))
    .map((problem) => `looks/${look.id}/skin.json: ${problem} (with {surname} filled in)`);
}

/** What is wrong with a look's other words (#212): one over its limit, or a placeholder dropped or invented, with this family's surname filled in. */
export function lookWordProblems(look: LookPack, configPath = resolveFamilyConfigPath()): string[] {
  return lookWordProblemsWith(look, familySurname(configPath));
}

function lookWordProblemsWith(look: LookPack, surname: string): string[] {
  return skinWordProblems(fillSurname(look.skin, surname)).map((problem) => `looks/${look.id}/skin.json: ${problem}`);
}

export function readBranding(configPath?: string): HouseBranding {
  return brandingOf(readSkin(configPath));
}

/** Each branding word and the env var that sets it over the family config. */
const BRANDING_ENV = [
  ['houseName', 'BURROW_HOUSE_NAME'],
  ['dailyTitle', 'BURROW_DAILY_TITLE'],
  ['coinName', 'BURROW_COIN_NAME'],
] as const;

/**
 * The branding words the family config or the env actually set. A word left
 * unset is absent, so the skin's own word shows instead.
 */
export function brandingOverrides(configPath = resolveFamilyConfigPath()): Partial<HouseBranding> {
  const raw = JSON.parse(readFileSync(configPath, 'utf8')) as Partial<Record<keyof HouseBranding, unknown>>;
  const out: Partial<HouseBranding> = {};
  for (const [field, env] of BRANDING_ENV) {
    const fromEnv = process.env[env]?.trim();
    // A word left at the shipped default is not a choice: the demo file spells them out, and a look's own word must show.
    const written = configWord(raw[field]);
    const fromConfig = written === DEFAULT_SKIN[field] ? '' : written;
    if (fromEnv || fromConfig) out[field] = fromEnv || fromConfig;
  }
  return out;
}

/**
 * The family's surname, for a look's `{surname}` ("Clan {surname}"): the config's own `surname`,
 * else the last word of its house name ("The Burrow" gives "Burrow").
 */
function familySurname(configPath: string): string {
  const raw = JSON.parse(readFileSync(configPath, 'utf8')) as { surname?: unknown; houseName?: unknown };
  const own = configWord(raw.surname);
  if (own) return own;
  const house = configWord(process.env.BURROW_HOUSE_NAME) || configWord(raw.houseName) || DEFAULT_SKIN.houseName;
  return house.split(/\s+/).pop() ?? house;
}

/** A look's words with `{surname}` filled in. */
function fillSurname(words: Readonly<Partial<Record<string, string>>>, surname: string): Record<string, string> {
  return Object.fromEntries(Object.entries(words).map(([name, word]) => [name, (word ?? '').replaceAll('{surname}', surname)]));
}

/** The resolved skin the client is served: the chosen look's skin (BURROW_THEME) under the family's branding words. */
export function readSkin(configPath = resolveFamilyConfigPath()): Readonly<Skin> {
  // Read on every session, panel, home and habit request: parse the file again only when it
  // or a branding env var changed, so an edit still shows without a restart.
  // `activeLook()` hands back the same pack object until the packs folder changes, so identity is the cache check.
  const look = activeLook();
  const key = [configPath, statSync(configPath).mtimeMs, ...BRANDING_ENV.map(([, env]) => process.env[env] ?? '')].join('\u0000');
  if (skinCache?.key !== key || skinCache.look !== look) {
    const surname = familySurname(configPath);
    skinCache = { key, look, skin: Object.freeze(resolveSkin(fillSurname(look.skin, surname), brandingOverrides(configPath))) };
    // Never a refusal: a typo must not turn the kitchen wall off.
    for (const problem of houseWordProblems(skinCache.skin)) {
      console.warn(`[burrow] WARNING: ${problem}, so screens may cut it. Shorten it in ${configPath}, the environment or the look (bun run verify-custom says which).`);
    }
    for (const problem of lookWordProblemsWith(look, surname)) {
      console.warn(`[burrow] WARNING: ${problem}, so a screen may cut it or show a gap. Fix it in the look (bun run verify-custom says which).`);
    }
  }
  return skinCache.skin;
}

let skinCache: { key: string; look: LookPack; skin: Readonly<Skin> } | null = null;

export function initialCredentialsPath(dbPath = defaultDbPath()): string {
  return join(dirname(dbPath), 'initial-credentials.txt');
}

export const FAMILY: SeedUser[] = readFamilyConfigUnchecked().members;

export function userId(name: string): string {
  return did('user', slugify(name));
}

/**
 * Bootstrap people once. Existing rows now belong to the Keeper's Desk: edits
 * to FAMILY deliberately no longer propagate into a database after creation.
 */
export function seedUsers(db: DB): void {
  const members = readFamilyConfig().members;
  // Older schemas (rehearsed by the migration tests) predate core 012's words and 013's title.
  const columns = new Set(db.query<{ name: string }, []>('PRAGMA table_info(users)').all().map((column) => column.name));
  const words = columns.has('called');
  const hasTitle = columns.has('title');
  for (const u of members) {
    const created = db.query(
      `INSERT INTO users (id, slug, username, name, role, auth_kind, secret_hash, glyph, birthday, blurb, sort, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO NOTHING`,
    ).run(
      userId(u.name),
      slugify(u.name),
      u.username,
      u.name,
      normalizeFamilyRole(u.role),
      u.auth,
      u.glyph,
      u.birthday,
      u.blurb,
      u.sort,
      now(),
    ).changes;
    // Only on the bootstrap insert, so a Keeper's later edit is never undone.
    const pronoun = normalizePronoun(u.pronoun);
    if (created && words && (pronoun || u.called || u.title)) {
      if (hasTitle) {
        db.query('UPDATE users SET pronoun = ?, called = ?, title = ? WHERE id = ?')
          .run(pronoun ?? 'her', u.called ?? null, u.title ?? null, userId(u.name));
      } else {
        db.query('UPDATE users SET pronoun = ?, called = ? WHERE id = ?')
          .run(pronoun ?? 'her', u.called ?? null, userId(u.name));
      }
    }
  }
  seedTasks(db);
}

// Whole descriptions, notes, needs and answers intentionally trim outer whitespace;
// every inner line (including blank lines) survives unchanged. Escape before framing,
// and unescape only after parsing metadata in files that explicitly carry esc:1.
export function escapeExportText(text: string): string {
  return text.trim().replace(/^\\*(#|— asked by |\*\*Answered |<!--)/gm, '\\$&');
}

export function unescapeExportText(text: string): string {
  return text.replace(/^\\+(#|— asked by |\*\*Answered |<!--)/gm, (line) => line.slice(1));
}

export function readExportText(escaped: boolean, text: string): string {
  return escaped ? unescapeExportText(text) : text;
}

/** Parse the `## Reference` / body shape used by the verse list. */
export function parseSections(markdown: string, allowEmptyHeading = false): { heading: string; body: string }[] {
  return markdown
    .split(/^## /m)
    .slice(1)
    .map((part) => {
      const nl = part.indexOf('\n');
      return { heading: part.slice(0, nl).trim(), body: part.slice(nl).trim() };
    })
    .filter((s) => (s.heading || allowEmptyHeading) && s.body);
}

/**
 * The catechism file writes its questions as `**1. Question?**`, not `## `.
 * A single shared parser returned zero for it and the zero was swallowed by a
 * catch meant for a missing file — so both got their own handling.
 */
export function parseCatechism(markdown: string): { heading: string; body: string }[] {
  // A capturing split yields [prefix, q1, body1, q2, body2, …].
  const parts = markdown.split(/^\*\*\s*(?:\d+\.\s*)?(.+?)\s*\*\*\s*$/gm);
  const out: { heading: string; body: string }[] = [];
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const heading = parts[i]?.trim();
    const body = parts[i + 1]?.trim();
    if (heading && body) out.push({ heading, body });
  }
  return out;
}

/** The verses in the file a family config names: a plain `.md` name in this repo's data/, never a path. */
export function readVerses(file: unknown): { reference: string; text: string }[] {
  if (typeof file !== 'string' || !/^[\w-][\w.-]*\.md$/.test(file)) throw new Error(`"versesFile" must be the name of a .md file in data/, not "${String(file)}"`);
  const path = join(repoRoot(), 'data', file);
  if (!existsSync(path)) throw new Error(`"versesFile" names data/${file}, which does not exist`);
  return parseSections(readFileSync(path, 'utf8'))
    .map((s) => ({ reference: s.heading, text: s.body.replace(/\s+/g, ' ').trim() }));
}

/** How many verses and catechism questions a seed put into the shared decks. */
export type SeedCounts = { verses: number; catechism: number };

export function seedContent(db: DB): SeedCounts {
  const { members, versesFile } = readFamilyConfig();
  const verseDeck = upsertDeck(
    db,
    'Family Verses',
    'What the family is memorising together.',
  );
  const verses = readVerses(versesFile);
  verses.forEach((verse, i) => {
    upsertNote(db, verseDeck, {
      ...verse,
      kind: 'verse',
      source: versesFile,
      sort: i,
    });
  });

  // The catechism file may legitimately be absent. It may NOT be present and
  // silently parse to nothing — that swallowed a real bug the first time.
  let catechism = 0;
  let catechismRaw: string | null = null;
  try {
    catechismRaw = readFileSync(CATECHISM, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  if (catechismRaw !== null) {
    const qs = parseCatechism(catechismRaw);
    if (qs.length === 0) {
      throw new Error(`${CATECHISM} exists but no questions parsed out of it — check the format`);
    }
    const catDeck = upsertDeck(db, 'Catechism', 'Questions and answers.');
    qs.forEach((s, i) => {
      upsertNote(db, catDeck, {
        prompt: s.heading,
        text: s.body.replace(/\s+/g, ' ').trim(),
        kind: 'basic',
        source: 'family-catechism.md',
        sort: i,
      });
      catechism++;
    });
    for (const u of members.filter((f) => f.deck)) addMember(db, catDeck, userId(u.name));
  }

  for (const u of members.filter((f) => f.deck)) {
    addMember(db, verseDeck, userId(u.name));
    ensureStates(db, userId(u.name));
    ensureVerseStates(db, userId(u.name));
  }

  return { verses: verses.length, catechism };
}

export function seed(db: DB): SeedCounts {
  seedUsers(db);
  seedStressLetters(db);
  // A house that removed the scriptorium module never ran its migrations, so
  // there are no decks to fill: seed the family and skip the verses.
  if (!hasScriptorium(db)) return { verses: 0, catechism: 0 };
  return seedContent(db);
}

/** Whether the scriptorium module's migrations ran: its first one creates decks, cards and review_state together. */
export function hasScriptorium(db: DB): boolean {
  return hasTable(db, 'decks');
}

/** The lines `bun run seed` prints after seeding; the card line needs scriptorium's tables. */
export function seedSummary(db: DB, counts: SeedCounts, peopleCount: number): string[] {
  const lines = [`Seeded ${peopleCount} people, ${counts.verses} verses, ${counts.catechism} catechism questions.`];
  if (hasScriptorium(db)) {
    const cards = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM cards').get()?.n ?? 0;
    const states = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM review_state').get()?.n ?? 0;
    lines.push(`${cards} shared cards → ${states} personal review states.`);
  }
  return lines;
}

// ── first-run credentials ────────────────────────────────────────────────────

export const PASSPHRASE_WORDS = [
  'burrow',
  'kestrel',
  'lantern',
  'harbour',
  'thistle',
  'meadow',
  'copper',
  'willow',
  'badger',
  'hearth',
  'orchard',
  'acorn',
  'bramble',
  'cinder',
  'clover',
  'compass',
  'falcon',
  'fern',
  'flint',
  'garnet',
  'granite',
  'hazel',
  'juniper',
  'linden',
  'maple',
  'marigold',
  'pebble',
  'poppy',
  'quartz',
  'river',
  'sparrow',
  'timber',
] as const;

export const passphrase = (): string => {
  const rand = crypto.getRandomValues(new Uint32Array(5));
  const pick = (n: number) => PASSPHRASE_WORDS[n % PASSPHRASE_WORDS.length]!;
  const digits = (rand[4]! % 9000) + 1000;
  return `${pick(rand[0]!)}-${pick(rand[1]!)}-${pick(rand[2]!)}-${pick(rand[3]!)}-${digits}`;
};

/**
 * Give every account a secret, once.
 *
 * Nothing is hardcoded and nothing secret reaches the repository: the values are
 * generated here, hashed with argon2id into the database, and written in clear
 * to a gitignored mode-600 file so the operator can deliver the passwords — then
 * delete it. Accounts that already have a secret are left alone.
 *
 * The stress family is the exception: nobody lives there, so its made-up
 * passwords are fixed in its tracked file.
 */
export async function issueSecrets(db: DB): Promise<string[]> {
  const { members, stress } = readFamilyConfig();
  const lines: string[] = [];
  for (const u of members) {
    const id = userId(u.name);
    const row = db
      .query<{ secret_hash: string | null }, [string]>('SELECT secret_hash FROM users WHERE id = ?')
      .get(id);
    if (row?.secret_hash) continue;
    const secret = (stress && u.password) || passphrase();
    await setSecret(db, id, secret);
    lines.push(`${u.username.padEnd(16)} ${secret}`);
  }
  return lines;
}

if (import.meta.main) {
  const dbPath = defaultDbPath();
  const setSecretFlag = process.argv.indexOf('--set-secret');
  // Before the database is opened: a refused family must not leave an empty house behind, which Docker would then start.
  const members = setSecretFlag === -1 ? readFamilyConfig().members : [];
  const db = openDb(dbPath, allMigrations());

  if (setSecretFlag !== -1) {
    const slug = process.argv[setSecretFlag + 1];
    const value = process.argv[setSecretFlag + 2];
    if (!slug || !value) {
      console.error('usage: bun server/seed.ts --set-secret <name> <secret>');
      process.exit(1);
    }
    const row = db
      .query<{ id: string; name: string }, [string]>('SELECT id, name FROM users WHERE slug = ?')
      .get(slugify(slug));
    if (!row) {
      console.error(`no one called "${slug}" lives here`);
      process.exit(1);
    }
    await setSecret(db, row.id, value);
    console.log(`Set a new secret for ${row.name}.`);
    process.exit(0);
  }

  const counts = seed(db);
  const issued = await issueSecrets(db);

  for (const line of seedSummary(db, counts, members.length)) console.log(line);

  if (issued.length) {
    const credentialsPath = initialCredentialsPath(dbPath);
    const body =
      `The Burrow — first-run sign-ins, generated ${now()}\n\n` +
      `Deliver these passwords securely, then delete this file. They are hashed in the database;\n` +
      `this is the only plain copy. Change any of them with:\n` +
      `  bun server/seed.ts --set-secret <name> <secret>\n\n` +
      issued.join('\n') +
      '\n';
    mkdirSync(dirname(credentialsPath), { recursive: true });
    writeFileSync(credentialsPath, body, { mode: 0o600 });
    console.log(
      `\nIssued ${issued.length} sign-ins → ${credentialsPath} (mode 600, gitignored)\n`,
    );
  } else {
    console.log('\nEveryone already has a sign-in; left untouched.');
  }
}
