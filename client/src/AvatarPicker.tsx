/**
 * Choosing a person's avatar (#197; approved mockup design/mockups/family-profiles.html, #196): the active look's
 * badges first when it ships any, then a grid of picked emoji, then a field for any other emoji. The value is what a
 * person's glyph has always been: an emoji, or `badge:<id>` (shared/glyph.ts). Only a whole choice reaches
 * `onChange`; text that is not one emoji stays in the field, says why, and holds the form back from saving.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BADGE_PREFIX, isOneEmoji, parseGlyph } from '../../shared/glyph.ts';
import { badgeLabel, badges } from './badges.ts';
import { Icon } from './icons.tsx';
import { word } from './skin.ts';
import { PersonGlyph } from './ui.tsx';

const AVATAR_EMOJI = [
  '🦊', '🐻', '🐼', '🦁', '🐯', '🐸', '🐢', '🐙', '🦋', '🐝', '🐞', '🦉', '🐧', '🐣', '🐈', '🐕', '🐇', '🐴', '🦄', '🐬',
  '🐳', '🦖', '🌿', '🌻', '🌈', '⭐', '🌙', '🔥', '🍄', '🚀', '⚽', '🎨', '🎵', '📚', '🧁', '🍓', '🚲', '🏰', '👑', '🤖',
];

/** The grid's own spelling of an emoji: a keyboard may add the presentation selector ("⭐️" for "⭐"). */
const inGrid = (glyph: string) => AVATAR_EMOJI.find((emoji) => emoji === glyph.replace(/\ufe0f/g, ''));

export function AvatarPicker({ value, onChange, className, startOpen = false }: {
  value: string;
  onChange: (glyph: string) => void;
  className?: string;
  /** Whether the choices show at once, not behind their button. */
  startOpen?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(startOpen);
  // What is in the field since somebody typed there; null shows the avatar itself when the choices above lack it.
  const [typed, setTyped] = useState<string | null>(null);
  // Whether to say why bad text is refused: not while it is still being typed.
  const [sayWhy, setSayWhy] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  const current = parseGlyph(value);
  const listed = inGrid(value);
  const text = typed ?? (current.kind === 'badge' || listed ? '' : value);
  const entry = text.trim();
  const bad = entry !== '' && entry !== value && !isOneEmoji(entry);
  const showBad = bad && sayWhy;

  // The browser holds the form back, and puts the focus here, while the text is not one emoji.
  useEffect(() => { field.current?.setCustomValidity(bad ? word('avatarAnyBad') : ''); }, [bad]);

  function clearTyped() {
    setTyped(null);
    setSayWhy(false);
  }

  const pick = (glyph: string, face: ReactNode) => (
    <label className="av-pick" key={glyph}>
      <input
        className="pvisually-hidden"
        type="radio"
        name={`${id}-avatar`}
        value={glyph}
        checked={glyph === value || glyph === listed}
        onClick={clearTyped}
        onChange={() => onChange(glyph)}
      />
      {face}
      <span className="av-tick"><Icon name="check" /></span>
    </label>
  );

  const shipped = Object.keys(badges()).map((badge) => `${BADGE_PREFIX}${badge}`);
  return (
    <fieldset className={`av-field ${className ?? ''}`.trim()}>
      <legend>{word('profileAvatar')}</legend>
      <div className="av-now">
        {/* Not hidden from readers here, as an avatar beside a name is: this is the one place it is the content. */}
        <span className="av-face">{current.kind === 'emoji' ? current.text : <PersonGlyph glyph={value} />}</span>
        <button
          className="btn btn-quiet"
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-band`}
          onClick={() => { clearTyped(); setOpen(!open); }}
        >
          {word(open ? 'avatarClose' : 'avatarChange')}
        </button>
      </div>
      {current.kind === 'badge' && badgeLabel(current.id) === null ? <p className="av-hint">{word('avatarBadgeMissing')}</p> : null}
      <div className="av-band" id={`${id}-band`} hidden={!open}>
        {shipped.length > 0 ? (
          <div className="av-group" role="group" aria-labelledby={`${id}-badges`}>
            <p className="av-head" id={`${id}-badges`}>{word('avatarBadges')}</p>
            <div className="av-grid av-badges">
              {shipped.map((badge) => pick(badge, <PersonGlyph glyph={badge} />))}
            </div>
          </div>
        ) : null}
        <div className="av-group" role="group" aria-labelledby={`${id}-emoji`}>
          <p className="av-head" id={`${id}-emoji`}>{word('avatarEmoji')}</p>
          <div className="av-grid">{AVATAR_EMOJI.map((emoji) => pick(emoji, <span>{emoji}</span>))}</div>
        </div>
        <div className="av-group">
          <label className="av-head" htmlFor={`${id}-any`}>{word('avatarAny')}</label>
          <div className="av-any">
            <input
              ref={field}
              id={`${id}-any`}
              type="text"
              autoComplete="off"
              value={text}
              aria-invalid={showBad || undefined}
              aria-describedby={showBad ? `${id}-hint ${id}-bad` : `${id}-hint`}
              onChange={(event) => {
                const next = event.currentTarget.value;
                const emoji = next.trim();
                setTyped(next);
                setSayWhy(false);
                if (isOneEmoji(emoji)) onChange(inGrid(emoji) ?? emoji);
              }}
              onBlur={() => { if (entry === '') clearTyped(); else setSayWhy(true); }}
              onInvalid={() => setSayWhy(true)}
            />
            <p className="av-hint" id={`${id}-hint`}>{word('avatarAnyHint')}</p>
          </div>
          {showBad ? <p className="av-bad" id={`${id}-bad`} role="alert">{word('avatarAnyBad')}</p> : null}
        </div>
      </div>
    </fieldset>
  );
}
