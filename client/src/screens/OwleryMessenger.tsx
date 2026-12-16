/**
 * The messenger's pictures: the four portraits a person picks from and the
 * flying messenger, drawn from look art rather than inline drawings.
 *
 * Each picture is an SVG file the Burrow serves from
 * `client/public/owlery/messenger/` (the default look's owls). A look replaces
 * any of them by a file at the same path in its art
 * (`design/looks/<id>/art/owlery/messenger/<file>.svg`); a file it leaves out
 * falls back to the owl, because the server answers a look's art ahead of
 * client/public.
 *
 * The files are one-colour line art in `currentColor`. An `<img>` would paint
 * them black, so each is drawn as a CSS mask over `background-color:
 * currentColor`: the look's tokens and the ring's care states (hungry recolours,
 * ruffled tilts) still colour and turn it.
 *
 * Schema, API and export keep `owl`; these components take messenger names.
 */
import type { CSSProperties } from 'react';
import type { Owl } from '../api.ts';
import { Word } from '../skin.ts';

/** Where the messenger's pictures are served from: client/public/owlery/messenger/ in the build. */
export const MESSENGER_ROOT = '/owlery/messenger';

/** The portrait numbers the database accepts. */
export const MESSENGER_PORTRAITS = [1, 2, 3, 4] as const;

type MessengerPicture = Owl['portrait'] | 'flying';

/** One picture's file name under MESSENGER_ROOT, without `.svg`. */
function messengerFile(picture: MessengerPicture): string {
  return picture === 'flying' ? 'flying' : `portrait-${picture}`;
}

/** The file names under MESSENGER_ROOT, without `.svg`: one per portrait plus the flying messenger. */
export const MESSENGER_FILES: readonly string[] = [...MESSENGER_PORTRAITS, 'flying' as const].map(messengerFile);

/** The served path of one messenger picture. */
export function messengerArt(picture: MessengerPicture): string {
  return `${MESSENGER_ROOT}/${messengerFile(picture)}.svg`;
}

function maskStyle(src: string): CSSProperties {
  const image = `url("${src}")`;
  return { maskImage: image, WebkitMaskImage: image };
}

/** One portrait, the size its ring gives it. Presentational: the ring or button around it carries the words. */
export function MessengerPortrait({ portrait }: { portrait: Owl['portrait'] }) {
  return (
    <span
      className="ow-art ow-portrait"
      style={maskStyle(messengerArt(portrait))}
      aria-hidden="true"
    />
  );
}

/** The messenger in flight with a letter: the mailbox's and the wall post panel's. */
export function FlyingMessenger() {
  return <span className="ow-art ow-fly" style={maskStyle(messengerArt('flying'))} aria-hidden="true" />;
}

/**
 * The first visit's four portraits. The chosen one carries a tick in its corner
 * as well as the accent border and tint, so the choice never rests on colour
 * alone; `aria-pressed` says it to a screen reader.
 */
export function MessengerPicker({
  selected,
  onChoose,
}: {
  selected: Owl['portrait'] | null;
  onChoose: (portrait: Owl['portrait']) => void;
}) {
  return (
    <div className="ow-grid">
      {MESSENGER_PORTRAITS.map((option) => (
        <button
          className="ow-pick"
          type="button"
          key={option}
          aria-label={`${Word('owl')} portrait ${option}`}
          aria-pressed={selected === option}
          onClick={() => onChoose(option)}
        >
          <span className="ow-ring">
            <MessengerPortrait portrait={option} />
          </span>
          {selected === option ? (
            <span className="ow-tick" aria-hidden="true">
              <svg viewBox="0 0 16 16">
                <path d="M3.5 8.5l3 3 6-7" />
              </svg>
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}
