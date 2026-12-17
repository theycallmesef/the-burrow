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
import { BLOCKS_SETTING, CORE_WALL_SETTINGS, type CoreWallSetting } from '../server/wall-blocks.ts';
import { BLOCK_NAME_KEYS } from '../shared/wall-blocks.ts';

// Seam 3 (#49): the registry sweep. Every wall setting a registered module declares is whole: its label
// and every status it can say are skin keys that every look can answer, its icon is drawn, its block is on the
// wall, its keeper scope is one a Keeper can hold, and a client page is registered for its id.
const ROOT = join(import.meta.dir, '..');
const LOOKS = readdirSync(join(ROOT, 'design/looks'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((id) => { try { readFileSync(join(ROOT, 'design/looks', id, 'skin.json')); return true; } catch { return false; } });

type Declared = { module: BurrowModule; setting: WallSetting };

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
    const name = `${module.id}/${setting.id}`;
    if (seen.has(setting.id)) out.push(`${name}: id is not unique`);
    seen.add(setting.id);
    const keys = [setting.label, ...allStatusKeys(module, setting)];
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
    if (setting.scope !== `${module.id}:keeper` || !opts.keeperScopes.includes(setting.scope)) out.push(`${name}: ${setting.scope} is not the module's keeper scope`);
    if (!opts.pages.includes(setting.id)) out.push(`${name}: no client page is registered for ${setting.id}`);
  }
  return out;
}

/** Every status key a summary can answer, found by running it against the states the code can reach. */
function allStatusKeys(_module: BurrowModule, setting: WallSetting): string[] {
  return STATUS_KEYS[setting.id] ?? [];
}
const STATUS_KEYS: Record<string, string[]> = {
  coin: ['wallStatusAsks', 'wallStatusAsksOne', 'wallStatusAsksNone'],
  faces: ['wallStatusFaces', 'wallStatusFacesNone'],
  night: ['wallStatusNight', 'wallStatusNightDefault'],
  countdowns: ['wallStatusCountdowns', 'wallStatusCountdownsTomorrow', 'wallStatusCountdownsToday', 'wallStatusCountdownsNone'],
  calendar: ['wallStatusEventsReady', 'wallStatusEventsCheck', 'wallStatusEventsOff'],
  dinner: ['wallStatusDinner', 'wallStatusDinnerNone'],
  note: ['wallStatusNoteBlank', 'wallStatusNoteJust', 'wallStatusNoteMinutes', 'wallStatusNoteHours', 'wallStatusNoteDay', 'wallStatusNoteDays'],
  // The core setting (#45), and the line any module setting says in place of its own while its block is hidden.
  blocks: ['wallStatusBlocksAll', 'wallStatusBlocksOne', 'wallStatusBlocksTwo'],
  '*': ['wallStatusNotOnWall'],
};

const declared: Declared[] = MODULES.flatMap((module) => (module.wallSettings ?? []).map((setting) => ({ module, setting })));
const real = {
  skins: Object.fromEntries(LOOKS.map((id) => [id, JSON.parse(readFileSync(join(ROOT, 'design/looks', id, 'skin.json'), 'utf8')) as Record<string, unknown>])),
  icons: ICON_NAMES as readonly string[],
  blocks: Object.keys(WALL_BLOCKS),
  places: Object.keys(WALL_PLACES),
  keeperScopes: KEEPER_SCOPES,
  pages: WALL_SETTINGS_SECTIONS.filter((section) => section.ready).map((section) => section.id),
};

describe('the registry of wall settings', () => {
  test('audit the audit: the seven settings are declared, by their modules', () => {
    expect(declared.map(({ module, setting }) => `${module.id}/${setting.id}`).sort()).toEqual([
      'calendar/calendar', 'calendar/countdowns', 'grocery/dinner', 'owlery/note', 'pensieve/faces', 'pensieve/night', 'tasks/coin',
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

  // The core kind (#45): a setting the house owns, not a module. It has no keeper scope (parents
  // only), is about the whole wall, and is listed only once its client page is on.
  const coreComplaints = (settings: readonly CoreWallSetting[], pages: readonly string[]): string[] => settings.flatMap((setting) => {
    const out: string[] = [];
    for (const key of [setting.label, ...(STATUS_KEYS[setting.id] ?? [])]) {
      if (!(SKIN_KEYS as readonly string[]).includes(key)) out.push(`core/${setting.id}: ${key} is not a skin key`);
    }
    if (!(ICON_NAMES as readonly string[]).includes(setting.icon)) out.push(`core/${setting.id}: ${setting.icon} is not a known icon`);
    if (setting.block !== WHOLE_WALL) out.push(`core/${setting.id}: a core setting is about the whole wall`);
    if ('scope' in setting) out.push(`core/${setting.id}: a core setting has no keeper scope`);
    if (!pages.includes(setting.id)) out.push(`core/${setting.id}: no client page is registered`);
    return out;
  });

  test('Blocks on the wall is a whole core setting, and every core setting listed has its page', () => {
    expect(coreComplaints([BLOCKS_SETTING], [BLOCKS_SETTING.id])).toEqual([]);
    expect(coreComplaints(CORE_WALL_SETTINGS, real.pages)).toEqual([]);
    expect(coreComplaints([{ ...BLOCKS_SETTING, icon: 'unicorn' }], []).join()).toContain('not a known icon');
    expect(coreComplaints([BLOCKS_SETTING], []).join()).toContain('no client page');
    expect(new Set(declared.map(({ setting }) => setting.id)).has(BLOCKS_SETTING.id)).toBe(false);
  });

  test('every block a status names is a skin key', () => {
    for (const key of Object.values(BLOCK_NAME_KEYS)) expect(SKIN_KEYS).toContain(key);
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
    const good = declared.find(({ setting }) => setting.id === 'dinner')!;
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
  });
});
