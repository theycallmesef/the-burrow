/**
 * The one frame every Wall settings page wears (#51 for #23; approved mockup
 * design/mockups/wall-settings.html, `shellHead`): the back link to Wall settings, the
 * setting's title, its live status (the same line the hub's row shows), after a save whether the
 * wall has it (#137), then the page's body.
 * A page draws only its body; it keeps no bar and no back button of its own.
 */
import type { ReactNode } from 'react';
import { fillWords, type WallSettingView } from '../../../../shared/wall-settings.ts';
import type { SkinKey } from '../../../../shared/skin.ts';
import type { WallSeen } from '../../../../shared/wall-seen.ts';
import { word } from '../../skin.ts';
import { longestWord } from './long-words.ts';
import { WALL_SETTINGS_PATH } from './sections.ts';

/** The longest word a phone holds on one line at the title's full size; one longer takes smaller letters there (`data-long`). */
const TITLE_WORD_MAX = 13;

const SEEN_KEYS: Readonly<Record<WallSeen, SkinKey>> = { waiting: 'wallSeenWaiting', on: 'wallSeenOn', asleep: 'wallSeenAsleep' };

export function SettingShell({ setting, seen = null, go, children }: {
  setting: WallSettingView;
  /** Whether a wall has the last save made on this page; null before one. */
  seen?: WallSeen | null;
  go: (href: string) => void;
  children: ReactNode;
}) {
  const warn = setting.status.tone === 'warning';
  const title = word(setting.label);
  return (
    <section className="wall-settings wall-setting-page" data-setting={setting.id} aria-labelledby="wall-setting-title">
      <div className="wall-shell-head">
        <a className="wall-shell-back" href={WALL_SETTINGS_PATH} onClick={(event) => { event.preventDefault(); go(WALL_SETTINGS_PATH); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          {word('wallBack')}
        </a>
        <h1 className="wall-shell-title" id="wall-setting-title" data-long={longestWord(title) > TITLE_WORD_MAX ? '' : undefined}>{title}</h1>
        <p className={`wall-shell-status${warn ? ' wall-shell-warn' : ''}`} role="status">{fillWords(word(setting.status.key), setting.status.values)}</p>
        {/* Always drawn, so a screen reader hears the words when they come. */}
        <p className="wall-shell-seen" role="status">{seen ? word(SEEN_KEYS[seen]) : ''}</p>
      </div>
      <div className="wall-shell-body">{children}</div>
    </section>
  );
}
