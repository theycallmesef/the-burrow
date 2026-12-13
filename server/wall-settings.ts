/**
 * The Wall settings summary (#49 for #23): every registered module's wall settings
 * the viewer may see, each with its live status.
 *
 * A setting is visible to a parent (an enabled admin) and to an agent bound to a
 * parent that holds the setting's module keeper scope: the same rule the module's
 * own grown-up gate uses (`keeperByProxy`). Reads only; nothing here writes.
 */
import type { DB } from './db.ts';
import { isAdmin } from './actor.ts';
import { keeperByProxy, type Actor } from './auth.ts';
import type { BurrowModule } from './module.ts';
import type { WallSettingView } from '../shared/wall-settings.ts';

export function wallSettingsFor(db: DB, actor: Actor, mods: readonly BurrowModule[], now: Date = new Date()): WallSettingView[] {
  const views: WallSettingView[] = [];
  for (const module of mods) {
    for (const setting of module.wallSettings ?? []) {
      if (!isAdmin(actor) && !keeperByProxy(db, actor, module.id)) continue;
      views.push({
        id: setting.id,
        label: setting.label,
        icon: setting.icon,
        block: setting.block,
        ...(setting.place ? { place: setting.place } : {}),
        status: setting.summary({ db, now }),
      });
    }
  }
  return views;
}
