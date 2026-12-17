/**
 * The Wall settings summary (#49 for #23): every registered module's wall settings
 * the viewer may see, each with its live status.
 *
 * A setting is visible to a parent (an enabled admin) and to an agent bound to a
 * parent that holds the setting's module keeper scope: the same rule the module's
 * own grown-up gate uses (`keeperByProxy`). The house's core settings (Blocks on the
 * wall, #45) follow, to a signed-in parent only. Reads only; nothing here writes.
 */
import type { DB } from './db.ts';
import { isAdmin } from './actor.ts';
import { keeperByProxy, type Actor } from './auth.ts';
import type { BurrowModule } from './module.ts';
import type { WallSettingView } from '../shared/wall-settings.ts';
import { offTheWall } from '../shared/wall-blocks.ts';
import { CORE_WALL_SETTINGS, hiddenBlocks, notOnTheWall, type CoreWallSetting } from './wall-blocks.ts';

/**
 * A parent signed in on the portal: the only viewer of a core wall setting (#45). Never a
 * token, whatever it holds: a core setting has no keeper scope to lend.
 */
export function parentSignedIn(actor: Actor): boolean {
  return actor.kind === 'user' && isAdmin(actor);
}

export function wallSettingsFor(
  db: DB,
  actor: Actor,
  mods: readonly BurrowModule[],
  now: Date = new Date(),
  core: readonly CoreWallSetting[] = CORE_WALL_SETTINGS,
): WallSettingView[] {
  const views: WallSettingView[] = [];
  const hidden = hiddenBlocks(db);
  for (const module of mods) {
    if (!isAdmin(actor) && !keeperByProxy(db, actor, module.id)) continue;
    for (const setting of module.wallSettings ?? []) {
      views.push({
        id: setting.id,
        label: setting.label,
        icon: setting.icon,
        block: setting.block,
        ...(setting.place ? { place: setting.place } : {}),
        // A setting whose block a parent took off the wall says so in place of its own line; it stays editable.
        status: offTheWall(setting.block, setting.place, hidden) ? notOnTheWall(setting.block) : setting.summary({ db, now }),
      });
    }
  }
  if (parentSignedIn(actor)) {
    for (const setting of core) {
      views.push({ id: setting.id, label: setting.label, icon: setting.icon, block: setting.block, status: setting.summary({ db, now }) });
    }
  }
  return views;
}
