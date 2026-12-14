/** Wall settings' base address, apart from sections.ts so a section may name it without an import cycle. */
export const WALL_SETTINGS_PATH = '/wall-settings';

/** An address under Wall settings, split once for everyone who reads one: /wall-settings/<id>/<tab>/<more...>. */
export function parseWallSettingsAddress(path: string): { id: string; tab: string | undefined; extra: boolean } | null {
  if (!path.startsWith(`${WALL_SETTINGS_PATH}/`)) return null;
  const [id = '', tab, ...rest] = path.slice(WALL_SETTINGS_PATH.length + 1).split('/');
  return { id, tab, extra: rest.length > 0 };
}
