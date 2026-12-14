/**
 * The one frame every Wall settings page wears (#51 for #23; approved mockup
 * design/mockups/wall-settings.html, `shellHead`): the back link to Wall settings, the
 * setting's title, its live status (the same line the hub's row shows), then the page's body.
 * A page draws only its body; it keeps no bar and no back button of its own.
 */
import type { ReactNode } from 'react';
import { fillWords, type WallSettingView } from '../../../../shared/wall-settings.ts';
import { word } from '../../skin.ts';
import { WALL_SETTINGS_PATH } from './sections.ts';

export function SettingShell({ setting, go, children }: { setting: WallSettingView; go: (href: string) => void; children: ReactNode }) {
  const warn = setting.status.tone === 'warning';
  return (
    <section className="wall-settings wall-setting-page" data-setting={setting.id} aria-labelledby="wall-setting-title">
      <div className="wall-shell-head">
        <a className="wall-shell-back" href={WALL_SETTINGS_PATH} onClick={(event) => { event.preventDefault(); go(WALL_SETTINGS_PATH); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          {word('wallBack')}
        </a>
        <h1 className="wall-shell-title" id="wall-setting-title">{word(setting.label)}</h1>
        <p className={`wall-shell-status${warn ? ' wall-shell-warn' : ''}`} role="status">{fillWords(word(setting.status.key), setting.status.values)}</p>
      </div>
      <div className="wall-shell-body">{children}</div>
    </section>
  );
}
