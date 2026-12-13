/**
 * The coin setting's page (#49 for #23), for now: Asks, the most time-sensitive coin job, with
 * links to the other coin pages the hub's single coin row used to list. The five become tabs of
 * one page in #52, which removes this and the old addresses.
 */
import { WALL_SETTINGS_PATH, WALL_SETTINGS_SECTIONS, type WallSettingsSectionProps } from './sections.ts';
import { AsksSection } from './koin/AsksSection.tsx';

export const READY: boolean = true;

export function CoinSetting(props: WallSettingsSectionProps) {
  // Read at render: sections.ts imports this file, so the list is not there as this file loads.
  const more = WALL_SETTINGS_SECTIONS.filter((section) => section.setting === 'coin' && section.id !== 'coin' && section.id !== 'asks');
  return (
    <>
      <AsksSection {...props} />
      <nav className="wall-settings-more">
        {more.map((section) => <a key={section.id} href={`${WALL_SETTINGS_PATH}/${section.id}`}>{section.label}</a>)}
      </nav>
    </>
  );
}
