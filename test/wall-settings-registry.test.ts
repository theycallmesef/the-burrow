import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KEEPER_SCOPES } from '../server/auth.ts';
import type { BurrowModule, WallSetting } from '../server/module.ts';
import { MODULES } from '../server/modules/index.ts';
import { DEFAULT_SKIN, SKIN_KEYS } from '../shared/skin.ts';
import { WHOLE_WALL } from '../shared/wall-settings.ts';
import { ICON_ROLE_NAMES } from '../shared/icon-roles.ts';
import { WALL_BLOCKS, WALL_PLACES } from '../client/src/wall/home/places.ts';
import { WALL_SETTINGS_SECTIONS } from '../client/src/screens/wall-settings/sections.ts';
import { BLOCK_SETUP_KEYS, type ContentBlock } from '../shared/wall-blocks.ts';
import { CORE_WALL_SETTINGS, type CoreWallSetting } from '../server/wall-blocks.ts';

// Seam 3 (#49): the registry sweep. Every wall setting a registered module declares is whole: its label
// and every status it can say are skin keys that every look can answer, its icon is drawn, its block is on the
// wall, its keeper scope is one a Keeper can hold, and a client page is registered for its id.
const ROOT = join(import.meta.dir, '..');
const LOOKS = readdirSync(join(ROOT, 'design/looks'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((id) => { try { readFileSync(join(ROOT, 'design/looks', id, 'skin.json')); return true; } catch { return false; } });

/** A module's setting, or a core one (the house's own, #116): `module` is null for a core setting. */
type Declared = { module: BurrowModule; setting: WallSetting } | { module: null; setting: CoreWallSetting };

/** What a registry holds, and every complaint about it, by name. Pure, so the planted-failure tests can feed it a bad one. */
export function complaints(declared: readonly Declared[], opts: {
  skins: Record<string, Partial<Record<string, unknown>>>;
  icons: readonly string[];
  blocks: readonly string[];
  places: readonly string[];
  keeperScopes: readonly string[];
  pages: readonly string[];
  /** The actions a module's own handler code passes to an audit call; for null, the house's own (server/app.ts). */
  audited: (moduleId: string | null) => ReadonlySet<string>;
}): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const { module, setting } of declared) {
    const name = `${module?.id ?? 'core'}/${setting.id}`;
    if (seen.has(setting.id)) out.push(`${name}: id is not unique`);
    seen.add(setting.id);
    const keys = [setting.label, ...allStatusKeys(setting)];
    for (const key of keys) {
      if (!(SKIN_KEYS as readonly string[]).includes(key)) out.push(`${name}: ${key} is not a skin key`);
      for (const [look, skin] of Object.entries(opts.skins)) {
        const word = skin[key];
        if (word !== undefined && (typeof word !== 'string' || !word.trim())) out.push(`${name}: ${key} is blank in the ${look} look`);
      }
    }
    if (!opts.icons.includes(setting.icon)) out.push(`${name}: ${setting.icon} is not a known icon`);
    if (setting.block !== WHOLE_WALL && !opts.blocks.includes(setting.block)) out.push(`${name}: ${setting.block} is not a block of the wall`);
    if (setting.place && !opts.places.includes(setting.place)) out.push(`${name}: ${setting.place} is not a place on the wall`);
    if (module === null) {
      // A core setting is the house's: parents only, and no keeper scope can open it.
      if (setting.parentsOnly !== true || 'scope' in setting) out.push(`${name}: a core setting is seen by parents only, never by a keeper scope`);
    } else if (setting.scope !== `${module.id}:keeper` || !opts.keeperScopes.includes(setting.scope)) out.push(`${name}: ${setting.scope} is not the module's keeper scope`);
    // A declared save action no handler writes would silently stop the wall lighting the setting (#134).
    for (const action of setting.saves ?? []) {
      if (!opts.audited(module?.id ?? null).has(action)) out.push(`${name}: ${action} is not audited in ${module ? "the module's" : "the house's"} handler code`);
    }
    if (!opts.pages.includes(setting.id)) out.push(`${name}: no client page is registered for ${setting.id}`);
  }
  return out;
}

/** Every status key a summary can answer, found by running it against the states the code can reach. */
function allStatusKeys(setting: { id: string; place?: string }): string[] {
  return [...(STATUS_KEYS[setting.id] ?? []), ...(setting.place ? STATUS_KEYS['in a hidden block']! : [])];
}
const STATUS_KEYS: Record<string, string[]> = {
  coin: ['wallStatusAsks', 'wallStatusAsksOne', 'wallStatusAsksNone'],
  faces: ['wallStatusFaces', 'wallStatusFacesNone'],
  night: ['wallStatusNight', 'wallStatusNightDefault'],
  countdowns: ['wallStatusCountdowns', 'wallStatusCountdownsTomorrow', 'wallStatusCountdownsToday', 'wallStatusCountdownsNone'],
  calendar: ['wallStatusEventsReady', 'wallStatusEventsCheck', 'wallStatusEventsOff'],
  dinner: ['wallStatusDinner', 'wallStatusDinnerNone'],
  blocks: ['wallStatusBlocksAll', 'wallStatusBlocksOne', 'wallStatusBlocksTwo', 'wallStatusBlocksThree', 'wallStatusBlocksNotSetUp'],
  note: ['wallStatusNoteBlank', 'wallStatusNoteJust', 'wallStatusNoteMinutes', 'wallStatusNoteHours', 'wallStatusNoteDay', 'wallStatusNoteDays'],
  // Not one setting's (#118): the summary answers it for any setting whose place sits in a hidden block.
  'in a hidden block': ['wallStatusNotOnWall'],
};

/** The actions an audit call in this source names: a string literal, or a choice of two (`cond ? 'a' : 'b'`); comments do not count. */
export function auditedActions(src: string): string[] {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return [...code.matchAll(/\baudit\w*\(\s*[\w.]+\s*,\s*(?:[\w.]+|\{[^}]*\})\s*,\s*(?:[\w.]+\s*\?\s*'([^']+)'\s*:\s*)?'([^']+)'/g)].flatMap((m) => (m[1] ? [m[1], m[2]!] : [m[2]!]));
}
/** Every action a module's sources audit, less its wall-settings.ts, so a declaration never vouches for itself; for null, the house's own handlers'. */
function auditedBy(moduleId: string | null): ReadonlySet<string> {
  if (moduleId === null) return new Set(auditedActions(readFileSync(join(ROOT, 'server/app.ts'), 'utf8')));
  const dir = join(ROOT, 'server/modules', moduleId);
  const files = (readdirSync(dir, { recursive: true }) as string[]).filter((file) => file.endsWith('.ts') && file !== 'wall-settings.ts');
  return new Set(files.flatMap((file) => auditedActions(readFileSync(join(dir, file), 'utf8'))));
}

const declared: Declared[] = [
  ...MODULES.flatMap((module) => (module.wallSettings ?? []).map((setting) => ({ module, setting }))),
  ...CORE_WALL_SETTINGS.map((setting) => ({ module: null, setting })),
];
const real = {
  skins: Object.fromEntries(LOOKS.map((id) => [id, JSON.parse(readFileSync(join(ROOT, 'design/looks', id, 'skin.json'), 'utf8')) as Record<string, unknown>])),
  icons: ICON_ROLE_NAMES,
  blocks: Object.keys(WALL_BLOCKS),
  places: Object.keys(WALL_PLACES),
  keeperScopes: KEEPER_SCOPES,
  pages: WALL_SETTINGS_SECTIONS.filter((section) => section.ready).map((section) => section.id),
  audited: auditedBy,
};

describe('the registry of wall settings', () => {
  test('audit the audit: the seven module settings are declared by their modules, and the one core setting by the house', () => {
    expect(declared.map(({ module, setting }) => `${module?.id ?? 'core'}/${setting.id}`).sort()).toEqual([
      'calendar/calendar', 'calendar/countdowns', 'core/blocks', 'grocery/dinner', 'owlery/note', 'pensieve/faces', 'pensieve/night', 'tasks/coin',
    ]);
    expect(LOOKS.length).toBeGreaterThan(0);
  });

  test('every declared setting is whole', () => {
    expect(complaints(declared, real)).toEqual([]);
  });

  test('every setting declares the actions that save it, except the night hours, which light nothing (#135)', () => {
    expect(declared.filter(({ setting }) => !setting.saves?.length).map(({ setting }) => setting.id)).toEqual(['night']);
    expect(declared.find(({ setting }) => setting.id === 'dinner')?.setting).toMatchObject({ saves: ['grocery.dinner.set', 'grocery.dinner.clear'] });
  });

  test('no two settings declare the same action', () => {
    const actions = declared.flatMap(({ setting }) => setting.saves ?? []);
    expect(actions.filter((action, at) => actions.indexOf(action) !== at)).toEqual([]);
  });

  test('every block a module says is set up or not has its hint words, and one module answers for it (#120)', () => {
    const blocks = MODULES.flatMap(({ wallBlockSetUp }) => wallBlockSetUp?.block ?? []);
    expect([...blocks].sort()).toEqual((Object.keys(BLOCK_SETUP_KEYS) as ContentBlock[]).sort());
  });

  test('an audited action is read from the call, never from a comment', () => {
    expect(auditedActions("audit(ctx.db, ctx.actor, 'a.real', day);\n// audit(db, actor, 'a.note')\n/* audit(db, actor, 'a.block') */ const x = 'a.word';")).toEqual(['a.real']);
    expect(auditedActions("audit(ctx.db, ctx.actor, on ? 'a.on' : 'a.off', id);")).toEqual(['a.on', 'a.off']);
  });

  test('every status key a summary can answer is listed here (the sweep is not blind to a new one)', () => {
    const statusKeys = new Set(Object.values(STATUS_KEYS).flat());
    const inSkin = SKIN_KEYS.filter((key) => key.startsWith('wallStatus'));
    expect([...statusKeys].sort()).toEqual([...inSkin].sort());
  });

  test('a status that needs a parent says so, so Home ranks it (no ranking by key name)', () => {
    for (const module of MODULES) {
      if (!module.wallSettings?.length) continue;
      const src = readFileSync(join(ROOT, 'server/modules', module.id, 'wall-settings.ts'), 'utf8');
      const bare = src.match(/\bsay\('wallStatus(?:\w*None|NoteBlank|Asks\w*)'/g) ?? [];
      expect(bare.filter((hit) => !hit.includes('AsksNone'))).toEqual([]);
    }
  });

  test('every default word is a non-empty string', () => {
    for (const key of SKIN_KEYS.filter((k) => k.startsWith('wall'))) expect(DEFAULT_SKIN[key].trim()).not.toBe('');
  });

  describe('a half-wired setting fails', () => {
    const good = declared.find(({ setting }) => setting.id === 'dinner') as { module: BurrowModule; setting: WallSetting };
    const planted = (change: Partial<WallSetting>): Declared[] => [{ module: good.module, setting: { ...good.setting, ...change } }];
    const hit = (change: Partial<WallSetting>, opts = real) => complaints(planted(change), opts);

    test('a label with no skin key', () => expect(hit({ label: 'noSuchKey' as never }).join()).toContain('not a skin key'));
    test('a label a look blanks', () => expect(hit({}, { ...real, skins: { ...real.skins, planted: { wallLabelDinner: '  ' } } }).join()).toContain('blank in the planted look'));
    test('an unknown icon', () => expect(hit({ icon: 'unicorn' as never }).join()).toContain('not a known icon'));
    test('a block that is not on the wall', () => expect(hit({ block: 'garage' }).join()).toContain('not a block of the wall'));
    test('a place that is not on the wall', () => expect(hit({ place: 'garage' }).join()).toContain('not a place on the wall'));
    test('a scope that is not the keeper scope', () => expect(hit({ scope: 'tasks:keeper' }).join()).toContain('keeper scope'));
    test('no client page', () => expect(hit({ id: 'dinner' }, { ...real, pages: [] }).join()).toContain('no client page'));
    test('a save action its module never audits', () => expect(hit({ saves: ['grocery.dinner.set', 'grocery.dinner.renamed'] })).toEqual(["grocery/dinner: grocery.dinner.renamed is not audited in the module's handler code"]));
    test('the whole wall is a block', () => expect(hit({ block: WHOLE_WALL })).toEqual([]));

    const core = CORE_WALL_SETTINGS[0]!;
    const plantedCore = (change: Record<string, unknown>) => complaints([{ module: null, setting: { ...core, ...change } as CoreWallSetting }], real);
    test('a core setting that names a keeper scope', () => expect(plantedCore({ scope: 'tasks:keeper' }).join()).toContain('parents only'));
    test('a core setting seen by anyone but parents', () => expect(plantedCore({ parentsOnly: false }).join()).toContain('parents only'));
    test('a core save action the house never audits', () => expect(plantedCore({ saves: ['wall.blocks', 'wall.renamed'] })).toEqual(["core/blocks: wall.renamed is not audited in the house's handler code"]));
    test('a core setting with no client page', () => expect(complaints([{ module: null, setting: core }], { ...real, pages: [] }).join()).toContain('no client page'));
  });
});
