/**
 * The parents' wall settings (run ISA wall-kit, build plan
 * A-R2; approved mockup beats-9-parents.html): one section per thing a parent
 * sets for the kitchen wall from a signed-in phone, each its lane's file.
 *
 * The page /wall-settings lists the sections that are on, in the mockup's
 * order, and /wall-settings/<id> opens one. A section is on only while its
 * lane's file says READY; while every one is off there is no such page and
 * both addresses are what any unknown address is today.
 */
import type { ComponentType } from 'react';
import { WALL_SETTINGS_PATH, parseWallSettingsAddress } from './paths.ts';
import type { Person } from '../../api.ts';
import type { WallStatus } from '../../../../shared/wall-settings.ts';
import * as faces from './FacesSection.tsx';
import * as countdowns from './CountdownsSection.tsx';
import * as dinner from './DinnerSection.tsx';
import * as night from './NightHoursSection.tsx';
import * as calendar from './CalendarSection.tsx';
import * as note from './NoteSection.tsx';
import * as coin from './CoinSetting.tsx';
import * as blocks from './BlocksSection.tsx';
import { COUNTDOWNS_PATH } from './countdowns-api.ts';
import { DINNER_PATH } from './dinner-days.ts';
import { FACES_PATH } from './faces-api.ts';
import { koinSaved } from './koin/koin-client.ts';

/** What every section is handed: the signed-in parent and the app's navigation. */
export type WallSettingsSectionProps = {
  me: Person;
  go: (href: string) => void;
  /** The address being shown, for a section with tabs. */
  path?: string;
  /** A section whose save answers its new status hands it here, so the shell's status line follows without a reload. */
  onStatus?: (status: WallStatus) => void;
};

export type WallSettingsSection = {
  id: string;
  /** The ids of its tabs, in order, where it has them: /wall-settings/<id>/<tab> opens one; the first is what the bare address shows. */
  tabs?: readonly string[];
  lane: string;
  ready: boolean;
  /** The server-declared setting this page belongs to; a viewer opens it only while they may see that setting. */
  setting: string;
  /** Where its page sends its saves: a write to this address or under it is one, and the page then says whether the wall has it (#137). */
  savesTo: string;
  /** Did this answer save something? Only for a page whose routes can say no with a 200; unset, every answer did. */
  saved?: (answer: unknown) => boolean;
  Section: ComponentType<WallSettingsSectionProps>;
};

export { WALL_SETTINGS_PATH };

export const WALL_SETTINGS_SECTIONS: readonly WallSettingsSection[] = [
  // The coin setting: one page, five tabs, each at /wall-settings/coin/<tab>; the bare address opens Asks.
  { id: 'coin', lane: 'G', setting: 'coin', savesTo: '/api/m/tasks/koin', saved: koinSaved, ready: coin.READY, tabs: coin.COIN_TABS, Section: coin.CoinSetting },
  { id: 'faces', lane: 'C', setting: 'faces', savesTo: FACES_PATH, ready: faces.READY, Section: faces.FacesSection },
  { id: 'countdowns', lane: 'D4', setting: 'countdowns', savesTo: COUNTDOWNS_PATH, ready: countdowns.READY, Section: countdowns.CountdownsSection },
  { id: 'dinner', lane: 'D10', setting: 'dinner', savesTo: DINNER_PATH, ready: dinner.READY, Section: dinner.DinnerSection },
  { id: 'night', lane: 'F', setting: 'night', savesTo: night.NIGHT_PATH, ready: night.READY, Section: night.NightHoursSection },
  { id: 'calendar', lane: 'H', setting: 'calendar', savesTo: calendar.SWITCH_PATH, ready: calendar.READY, Section: calendar.CalendarSection },
  { id: 'note', lane: 'E', setting: 'note', savesTo: note.RESTORE_PATH, ready: note.READY, Section: note.NoteSection },
  // Blocks on the wall (#116): the house's own setting, parents only.
  { id: 'blocks', lane: 'core', setting: 'blocks', savesTo: blocks.BLOCKS_PATH, ready: blocks.READY, Section: blocks.BlocksSection },
];

/**
 * What an address opens: 'hub' for /wall-settings, a section's id for
 * /wall-settings/<id>, or null when it is not a page. `visible` is the ids of the
 * settings the server says this viewer may see (a parent sees all; a keeper only
 * their modules'); with none, every address here is an unknown address. A section
 * opens only while its setting is visible and its lane's file says READY.
 */
export function wallSettingsPage(
  path: string,
  visible: readonly string[] | null | undefined,
  sections: readonly WallSettingsSection[] = WALL_SETTINGS_SECTIONS,
): 'hub' | string | null {
  if (!visible || visible.length === 0) return null;
  if (path === WALL_SETTINGS_PATH) return 'hub';
  const address = parseWallSettingsAddress(path);
  if (!address) return null;
  const { id, tab, extra } = address;
  const section = sections.find((entry) => entry.id === id);
  if (!section || !section.ready || !visible.includes(section.setting) || extra) return null;
  return tab === undefined || section.tabs?.includes(tab) ? id : null;
}
