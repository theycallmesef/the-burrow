/**
 * The Wall settings summary (#49 for #23): every registered module's wall settings
 * the viewer may see, each with its live status.
 *
 * A setting is visible to a parent (an enabled admin) and to an agent bound to a
 * parent that holds the setting's module keeper scope: the same rule the module's
 * own grown-up gate uses (`keeperByProxy`). Reads only; nothing here writes.
 *
 * The house's own (core) settings follow the modules' (#116): Blocks on the wall.
 * A core setting is seen by parents only, never by a keeper scope.
 */
import type { DB } from './db.ts';
import { isAdmin } from './actor.ts';
import { keeperByProxy, type Actor } from './auth.ts';
import type { BurrowModule } from './module.ts';
import type { WallSettingView } from '../shared/wall-settings.ts';
import { CORE_WALL_SETTINGS, type CoreWallSetting } from './wall-blocks.ts';

/** What the hub shows of one setting, module or core: its words, its place on the drawing, and its live status. */
function viewOf(setting: Pick<CoreWallSetting, 'id' | 'label' | 'icon' | 'block' | 'place' | 'summary'>, db: DB, now: Date): WallSettingView {
  return {
    id: setting.id,
    label: setting.label,
    icon: setting.icon,
    block: setting.block,
    ...(setting.place ? { place: setting.place } : {}),
    status: setting.summary({ db, now }),
  };
}

export function wallSettingsFor(db: DB, actor: Actor, mods: readonly BurrowModule[], now: Date = new Date(), core: readonly CoreWallSetting[] = CORE_WALL_SETTINGS): WallSettingView[] {
  const views: WallSettingView[] = [];
  for (const module of mods) {
    if (!isAdmin(actor) && !keeperByProxy(db, actor, module.id)) continue;
    for (const setting of module.wallSettings ?? []) views.push(viewOf(setting, db, now));
  }
  if (isAdmin(actor)) for (const setting of core) views.push(viewOf(setting, db, now));
  return views;
}
