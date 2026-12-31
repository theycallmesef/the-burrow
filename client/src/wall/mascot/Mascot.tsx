import './mascot.css';

/**
 * The look's mascot, drawn on the wall and the portal, beside a finished day, an empty list, an empty perch
 * or what waits in the shop.
 *
 * It is a presentation-only box: the words next to it carry the meaning (never colour or the picture alone), so it is
 * hidden from readers. Which picture it shows is the active look pack's business. The default look has none, so the box
 * stays `display: none` and nothing shifts; a pack turns it on in its tokens.css, for example
 * `:root[data-theme="starwars"] .look-mascot { display: block; background-image: url('/look/droid.svg'); }`.
 * Where it sits and how big it is belongs to each place that draws it (the `.look-mascot` rules beside that place's CSS).
 */
export function Mascot() {
  return <span className="look-mascot" aria-hidden="true" />;
}
