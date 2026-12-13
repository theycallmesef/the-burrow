/**
 * The Wall settings pages (#49 for #23; approved mockup design/mockups/wall-settings.html).
 *
 * `WallSettingsHub` draws the front page from the settings the server answered: a masthead
 * (the house's word for the kitchen wall) and divided rows grouped by block, each with its
 * live status. It is a pure render from props, so a test needs no fetch. `WallSettings` asks
 * the server which settings this viewer may see and then draws the hub, one section's page,
 * or (when there is nothing to see) the unknown address.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { fillWords, WHOLE_WALL, type WallSettingView } from '../../../../shared/wall-settings.ts';
import type { SkinKey } from '../../../../shared/skin.ts';
import type { Person } from '../../api.ts';
import type { IconName } from '../../icons.tsx';
import { word } from '../../skin.ts';
import { Masthead, Row, Wordmark, type RowItem } from '../../ui.tsx';
import { WALL_SETTINGS_PATH, WALL_SETTINGS_SECTIONS, wallSettingsPage } from './sections.ts';
import { WallDrawing, lightOf } from './WallDrawing.tsx';
import { readWallSettings } from './wall-settings-api.ts';
import './hub.css';

/** The groups, in the order the hub shows them; any other block follows. The Tasks block's heading is the `tasks` word itself. */
const GROUP_ORDER: readonly string[] = ['today', 'tasks', 'photo', WHOLE_WALL];
const GROUP_KEYS: Readonly<Record<string, SkinKey>> = {
  header: 'wallGroupHeader', today: 'wallGroupToday', tasks: 'tasks', music: 'wallGroupMusic', photo: 'wallGroupPhoto',
  verse: 'wallGroupVerse', dock: 'wallGroupDock', [WHOLE_WALL]: 'wallGroupWall',
};
const WHERE_KEYS: Readonly<Record<string, SkinKey>> = {
  today: 'wallWhereToday', tasks: 'wallWhereTasks', photo: 'wallWherePhoto', [WHOLE_WALL]: 'wallWhereWall',
};

/** A setting's row, as the shared Row draws it. */
export function rowOf(setting: WallSettingView): RowItem {
  return {
    key: setting.id,
    icon: setting.icon as IconName,
    title: word(setting.label),
    meta: fillWords(word(setting.status.key), setting.status.values),
    href: `${WALL_SETTINGS_PATH}/${setting.id}`,
    ...(setting.status.tone === 'warning' ? { tone: 'warning' as const } : {}),
  };
}

/** The settings grouped by block, in the hub's order. */
export function groupsOf(settings: readonly WallSettingView[]): { block: string; settings: WallSettingView[] }[] {
  const blocks = [...new Set(settings.map((setting) => setting.block))]
    .sort((a, b) => (GROUP_ORDER.indexOf(a) + 1 || 99) - (GROUP_ORDER.indexOf(b) + 1 || 99));
  return blocks.map((block) => ({ block, settings: settings.filter((setting) => setting.block === block) }));
}

export function WallSettingsHub({ settings, keeper, go }: { settings: readonly WallSettingView[]; keeper: boolean; go: (href: string) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const rows = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // A row (hovered or focused) lights its block or place. Capture the row's id first: the event is gone by the time state flushes.
  const light = (target: EventTarget) => {
    const id = (target as HTMLElement).closest?.('[data-item]')?.getAttribute('data-item');
    const setting = settings.find((one) => one.id === id);
    setHover(setting ? lightOf(setting) : null);
  };
  // A tapped block moves focus to its first row and marks its group.
  const jump = (block: string) => {
    const group = rows.current?.querySelector<HTMLElement>(`[data-wall-group="${block}"]`);
    group?.querySelector<HTMLElement>('[data-item]')?.focus();
    setFlash(block);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setFlash(null), 1200);
  };
  return (
    <section className="wall-settings" aria-label={word('navWall')}>
      <Masthead title={<Wordmark name={word('navWall')} emphasis="drop" />} sub={word(keeper ? 'wallSettingsKeeperSubline' : 'wallSettingsSubline')} />
      <div className="wall-settings-hub">
        <WallDrawing settings={settings} keeper={keeper} hover={hover} onJump={jump} />
        <div
          ref={rows}
          className="home-sheet wall-settings-sheet"
          onMouseOver={(event) => light(event.target)}
          onMouseLeave={() => setHover(null)}
          onFocus={(event) => light(event.target)}
          onBlur={() => setHover(null)}
        >
          {groupsOf(settings).map((group) => {
            const where = WHERE_KEYS[group.block];
            const id = `wall-group-${group.block}`;
            return (
              <section key={group.block} className={`wall-settings-group${flash === group.block ? ' wall-settings-flash' : ''}`} data-wall-group={group.block} aria-labelledby={id}>
                <h2 className="wall-settings-group-head" id={id}>
                  {word(GROUP_KEYS[group.block] ?? 'wallGroupWall')}
                  {where ? <small>{word(where)}</small> : null}
                </h2>
                <ul className="home-rows">
                  {group.settings.map((setting) => <Row key={setting.id} item={rowOf(setting)} go={go} end="chev" />)}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/**
 * The route: App.tsx renders this for every /wall-settings address. `unknown` is what any unknown
 * address shows; it is drawn when the viewer has no setting to see, and while the answer is on its
 * way nothing is drawn, so a parent never sees an unknown address and a child never sees a hub.
 */
export function WallSettings({ me, path, go, unknown }: { me: Person; path: string; go: (href: string) => void; unknown: ReactNode }) {
  const [seen, setSeen] = useState<{ settings: WallSettingView[] | null } | 'failed' | undefined>(undefined);
  useEffect(() => {
    let live = true;
    readWallSettings().then(
      (settings) => { if (live) setSeen({ settings }); },
      () => { if (live) setSeen('failed'); },
    );
    return () => { live = false; };
  }, [path, me.id]);
  if (seen === undefined) return <section className="wall-settings" aria-busy="true" />;
  if (seen === 'failed') return <section className="wall-settings"><p role="alert">{fillWords(word('wallSettingsUnreachable'), { house: word('houseName') })}</p></section>;
  const settings = seen.settings;
  const page = wallSettingsPage(path, settings?.map((setting) => setting.id));
  if (page === null || !settings) return <>{unknown}</>;
  if (page === 'hub') return <WallSettingsHub settings={settings} keeper={me.role !== 'admin'} go={go} />;
  const open = WALL_SETTINGS_SECTIONS.find((section) => section.id === page)!;
  return <open.Section me={me} go={go} />;
}
