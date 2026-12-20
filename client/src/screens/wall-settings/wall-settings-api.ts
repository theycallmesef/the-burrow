/** The Wall settings summary's call (#49): which settings this viewer may see, and what each says now. */
import { call } from '../../api.ts';
import type { WallSettingView, WallSettingsAnswer } from '../../../../shared/wall-settings.ts';

export type { WallSettingView } from '../../../../shared/wall-settings.ts';

/**
 * The settings the viewer may see and the blocks hidden from the wall, or null when there are
 * no settings: the server answers that like any unknown address.
 */
export async function readWallSettings(): Promise<WallSettingsAnswer | null> {
  try {
    const answer = await call<WallSettingsAnswer>('/api/wall-settings');
    return { settings: answer.settings, hidden: answer.hidden ?? [] };
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 404 || status === 401 || status === 403) return null;
    throw error;
  }
}
