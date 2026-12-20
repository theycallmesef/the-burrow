import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KEEPER_SCOPES } from '../server/auth.ts';
import type { BurrowModule, WallSetting } from '../server/module.ts';
import { MODULES } from '../server/modules/index.ts';
import { DEFAULT_SKIN, SKIN_KEYS } from '../shared/skin.ts';
import { WHOLE_WALL } from '../shared/wall-settings.ts';
import { ICON_NAMES } from '../client/src/icons.tsx';
import { WALL_BLOCKS, WALL_PLACES } from '../client/src/wall/home/places.ts';
import { WALL_SETTINGS_SECTIONS } from '../client/src/screens/wall-settings/sections.ts';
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
  blocks: ['wallStatusBlocksAll', 'wallStatusBlocksOne', 'wallStatusBlocksTwo'],
  note: ['wallStatusNoteBlank', 'wallStatusNoteJust', 'wallStatusNoteMinutes', 'wallStatusNoteHours', 'wallStatusNoteDay', 'wallStatusNoteDays'],
  // Not one setting's (#118): the summary answers it for any setting whose place sits in a hidden block.
  'in a hidden block': ['wallStatusNotOnWall'],
};

const declared: Declared[] = [
  ...MODULES.flatMap((module) => (module.wallSettings ?? []).map((setting) => ({ module, setting }))),
  ...CORE_WALL_SETTINGS.map((setting) => ({ module: null, setting })),
];
const real = {
  skins: Object.fromEntries(LOOKS.map((id) => [id, JSON.parse(readFileSync(join(ROOT, 'design/looks', id, 'skin.json'), 'utf8')) as Record<string, unknown>])),
  icons: ICON_NAMES as readonly string[],
  blocks: Object.keys(WALL_BLOCKS),
  places: Object.keys(WALL_PLACES),
  keeperScopes: KEEPER_SCOPES,
  pages: WALL_SETTINGS_SECTIONS.filter((section) => section.ready).map((section) => section.id),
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
    test('an unknown icon', () => expect(hit({ icon: 'unicorn' }).join()).toContain('not a known icon'));
    test('a block that is not on the wall', () => expect(hit({ block: 'garage' }).join()).toContain('not a block of the wall'));
    test('a place that is not on the wall', () => expect(hit({ place: 'garage' }).join()).toContain('not a place on the wall'));
    test('a scope that is not the keeper scope', () => expect(hit({ scope: 'tasks:keeper' }).join()).toContain('keeper scope'));
    test('no client page', () => expect(hit({ id: 'dinner' }, { ...real, pages: [] }).join()).toContain('no client page'));
    test('the whole wall is a block', () => expect(hit({ block: WHOLE_WALL })).toEqual([]));

    const core = CORE_WALL_SETTINGS[0]!;
    const plantedCore = (change: Record<string, unknown>) => complaints([{ module: null, setting: { ...core, ...change } as CoreWallSetting }], real);
    test('a core setting that names a keeper scope', () => expect(plantedCore({ scope: 'tasks:keeper' }).join()).toContain('parents only'));
    test('a core setting seen by anyone but parents', () => expect(plantedCore({ parentsOnly: false }).join()).toContain('parents only'));
    test('a core setting with no client page', () => expect(complaints([{ module: null, setting: core }], { ...real, pages: [] }).join()).toContain('no client page'));
  });
});
