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
import { word, Word } from '../../skin.ts';
import type { ComponentType } from 'react';
import type { Person } from '../../api.ts';
import * as asks from './koin/AsksSection.tsx';
import * as give from './koin/GiveSection.tsx';
import * as pay from './koin/PaySection.tsx';
import * as shop from './koin/ShopSection.tsx';
import * as earners from './koin/EarnersSection.tsx';
import * as faces from './FacesSection.tsx';
import * as countdowns from './CountdownsSection.tsx';
import * as dinner from './DinnerSection.tsx';
import * as night from './NightHoursSection.tsx';
import * as calendar from './CalendarSection.tsx';
import * as note from './NoteSection.tsx';
import * as coin from './CoinSetting.tsx';

/** What every section is handed: the signed-in parent and the app's navigation. */
export type WallSettingsSectionProps = { me: Person; go: (href: string) => void };

export type WallSettingsSection = {
  id: string;
  /** The hub row's words, as the mockup names it. */
  label: string;
  lane: string;
  ready: boolean;
  /** The server-declared setting this page belongs to; a viewer opens it only while they may see that setting. */
  setting: string;
  Section: ComponentType<WallSettingsSectionProps>;
};

export const WALL_SETTINGS_PATH = '/wall-settings';

export const WALL_SETTINGS_SECTIONS: readonly WallSettingsSection[] = [
  // The coin setting's own address, until its five tabs land (#52): Asks, with links to the other four.
  { id: 'coin', get label() { return word('coinName'); }, lane: 'hub', setting: 'coin', ready: coin.READY, Section: coin.CoinSetting },
  { id: 'asks', label: 'Asks', lane: 'G', setting: 'coin', ready: asks.READY, Section: asks.AsksSection },
  { id: 'give', get label() { return `Give or take ${word('coin')}`; }, lane: 'G', setting: 'coin', ready: give.READY, Section: give.GiveSection },
  { id: 'pay', label: 'What jobs pay', lane: 'G', setting: 'coin', ready: pay.READY, Section: pay.PaySection },
  { id: 'shop', get label() { return Word('theShop'); }, lane: 'G', setting: 'coin', ready: shop.READY, Section: shop.ShopSection },
  { id: 'earners', get label() { return `Who earns ${word('coin')}`; }, lane: 'G', setting: 'coin', ready: earners.READY, Section: earners.EarnersSection },
  { id: 'faces', label: 'Faces', lane: 'C', setting: 'faces', ready: faces.READY, Section: faces.FacesSection },
  { id: 'countdowns', label: 'Countdowns', lane: 'D4', setting: 'countdowns', ready: countdowns.READY, Section: countdowns.CountdownsSection },
  { id: 'dinner', label: 'Dinner', lane: 'D10', setting: 'dinner', ready: dinner.READY, Section: dinner.DinnerSection },
  { id: 'night', label: 'Night hours', lane: 'F', setting: 'night', ready: night.READY, Section: night.NightHoursSection },
  { id: 'calendar', label: 'Adding events at the wall', lane: 'H', setting: 'calendar', ready: calendar.READY, Section: calendar.CalendarSection },
  { id: 'note', label: 'The note', lane: 'E', setting: 'note', ready: note.READY, Section: note.NoteSection },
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
  if (!path.startsWith(`${WALL_SETTINGS_PATH}/`)) return null;
  const id = path.slice(WALL_SETTINGS_PATH.length + 1);
  return sections.some((section) => section.id === id && section.ready && visible.includes(section.setting)) ? id : null;
}
