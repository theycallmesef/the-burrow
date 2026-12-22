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
 *
 * A module setting whose place sits in a block a parent hid (#118) answers
 * "Not on the wall · <Block> is hidden" in the warning tone in place of its own
 * status, in the look's words; it stays editable.
 */
import type { DB } from './db.ts';
import { isAdmin } from './actor.ts';
import { auditAwayFromWall } from './audit.ts';
import { keeperByProxy, type Actor } from './auth.ts';
import type { BurrowModule } from './module.ts';
import { say, type RecentSave, type WallSettingView, type WallStatus } from '../shared/wall-settings.ts';
import { CORE_WALL_SETTINGS, hiddenBlocks, type CoreWallSetting } from './wall-blocks.ts';
import { readSkin } from './seed.ts';
import { BLOCK_NAME_KEYS, hiddenHome, type ContentBlock } from '../shared/wall-blocks.ts';

/** What the hub shows of one setting, module or core: its words, its place on the drawing, and its live status. */
function viewOf(setting: Pick<CoreWallSetting, 'id' | 'label' | 'icon' | 'block' | 'place' | 'summary'>, db: DB, now: Date, status?: WallStatus): WallSettingView {
  return {
    id: setting.id,
    label: setting.label,
    icon: setting.icon,
    block: setting.block,
    ...(setting.place ? { place: setting.place } : {}),
    status: status ?? setting.summary({ db, now }),
  };
}

/** The warning a setting in a hidden block answers, naming the block in the look's words. */
function notOnWall(block: ContentBlock): WallStatus {
  return say('wallStatusNotOnWall', { block: readSkin()[BLOCK_NAME_KEYS[block]] }, 'warning');
}

export function wallSettingsFor(db: DB, actor: Actor, mods: readonly BurrowModule[], now: Date = new Date(), core: readonly CoreWallSetting[] = CORE_WALL_SETTINGS): WallSettingView[] {
  const views: WallSettingView[] = [];
  const hidden = hiddenBlocks(db);
  for (const module of mods) {
    if (!isAdmin(actor) && !keeperByProxy(db, actor, module.id)) continue;
    for (const setting of module.wallSettings ?? []) {
      const home = hiddenHome(setting, hidden);
      views.push(viewOf(setting, db, now, home ? notOnWall(home) : undefined));
    }
  }
  if (isAdmin(actor)) for (const setting of core) views.push(viewOf(setting, db, now));
  return views;
}

/** How long a save stays on the panel: one the wall first sees later than this never lights. */
export const RECENT_SAVE_MS = 30_000;

/**
 * The recent saves (#134 for #46): each audit row of the last RECENT_SAVE_MS whose action a wall
 * setting, a module's or the house's own, declares in `saves`, as that setting's id and the row's id,
 * oldest first, with the child a coin row names (#135). The wall actor's
 * writes are left out: whoever made one is standing there. Read from the audit log, so nothing is stored.
 */
export function recentSaves(db: DB, mods: readonly BurrowModule[], now: Date): RecentSave[] {
  const settings = [...mods.flatMap((module) => module.wallSettings ?? []), ...CORE_WALL_SETTINGS];
  const since = new Date(now.getTime() - RECENT_SAVE_MS).toISOString();
  return auditAwayFromWall(db, since).flatMap(({ id, action, child }) => {
    const saved = settings.filter((setting) => setting.saves?.includes(action));
    return saved.map((setting) => ({ setting: setting.id, id, ...(child ? { child } : {}) }));
  });
}
