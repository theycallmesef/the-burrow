import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { WallPanel } from '../contract.ts';
import { stepPath, type WallBlockId, type WallBox } from './blocks.ts';
import type { WallPlaceId } from './places.ts';
import { createSaveLights, grownBlocks, litRings, litTargets, type LitTarget } from './lit.ts';
import '../wall-lit.css';

/** Each drawn balance by its child: the pill itself, not its place, which runs into the next one's. */
function balances(board: HTMLElement): { child: string; pill: HTMLElement }[] {
  return [...board.querySelectorAll<HTMLElement>('[data-wall-ring]')].flatMap((girl) => {
    const child = girl.getAttribute('data-wall-ring'), pill = girl.querySelector<HTMLElement>('.wall-koin');
    return child !== null && pill ? [{ child, pill }] : [];
  });
}

const placesDrawn = (board: HTMLElement, place: WallPlaceId) => [...board.querySelectorAll<HTMLElement>(`[data-place="${place}"]`)];

/** The elements a target in a block's flow lights. */
function elementsOf(board: HTMLElement, target: LitTarget): HTMLElement[] {
  if (target === 'countdown' || target === 'people') return placesDrawn(board, target);
  return balances(board).filter(({ child }) => target === `koin:${child}`).map(({ pill }) => pill);
}

/** An element's box on the board, by its layout: neither the stage's scale nor a balance swelling as coins land moves it. */
function boxOn(board: HTMLElement, element: HTMLElement): WallBox {
  let left = 0, top = 0;
  for (let at: HTMLElement | null = element; at && at !== board; at = at.offsetParent as HTMLElement | null) {
    left += at.offsetLeft;
    top += at.offsetTop;
  }
  return { left, top, width: element.offsetWidth, height: element.offsetHeight };
}

/**
 * The home board's highlight rings (#134, #135; lit.ts holds the rules). Each is an
 * element of its own over the board, never inside a place, which would clip it:
 * it takes no room and no taps and says nothing. The lights live and end with
 * the board, so a save that lands behind a door is one the returning board has
 * already met. `showing` is false while the front page or Memories covers the board.
 */
export function WallLit({ board, panel, showing, places, boxes, hidden }: {
  /** The board's own element, for the boxes of what sits in a block's flow. */
  board: RefObject<HTMLElement | null>;
  panel: WallPanel | null;
  showing: boolean;
  places: readonly WallPlaceId[];
  boxes: Partial<Record<WallBlockId, WallBox>>;
  hidden: readonly WallBlockId[];
}) {
  const [lit, setLit] = useState<ReadonlyMap<LitTarget, number>>(() => new Map());
  const [drawn, setDrawn] = useState<ReadonlyMap<LitTarget, readonly WallBox[]>>(() => new Map());
  const [lights] = useState(() => createSaveLights({
    changed: setLit,
    schedule: (run, ms) => window.setTimeout(run, ms),
    cancel: (id) => window.clearTimeout(id),
  }));
  useEffect(() => () => lights.stop(), [lights]);
  // The hidden set of the panel before, kept from every panel, so a block that grew under a layer is not lit later.
  const hiddenBefore = useRef<readonly WallBlockId[]>(hidden);
  // Every panel is handed over as it arrives, with what the board shows at that moment; one handed over twice changes nothing.
  useEffect(() => {
    const root = board.current;
    if (!panel || !root) return;
    const grew = grownBlocks(hiddenBefore.current, hidden, places);
    hiddenBefore.current = hidden;
    const shown = { places, boxes, grew, koin: balances(root).map(({ child }) => child), people: placesDrawn(root, 'people').length > 0 };
    lights.take(panel.recentSaves ?? [], (save) => (showing ? litTargets(save, shown) : []));
  }, [panel]);
  // The lit things in a block's flow are measured after each drawing, so their rings follow a row or a balance that moves.
  useLayoutEffect(() => {
    const root = board.current;
    if (!root || !showing || lit.size === 0) return;
    const next = new Map([...lit.keys()].map((target) => [target, elementsOf(root, target).map((element) => boxOn(root, element))] as const));
    setDrawn((before) => (JSON.stringify([...before]) === JSON.stringify([...next]) ? before : next));
  });
  if (!showing) return null;
  return [...lit].flatMap(([target, id]) => litRings(target, { places, boxes }, (one) => drawn.get(one) ?? []).map(({ on, lights: what, rotate, step, ...box }, at) => {
    // Keyed by the save, so a repeat save starts the pulse again with its 15 seconds.
    const key = `${target}:${id}:${at}`;
    // A shadow only follows a rectangle, so a stepped block's ring is its outline, drawn: 5 px outside its edge and 5 inside.
    if (step) return (
      <svg key={key} className="wall-lit wall-lit-step" data-lit={what} aria-hidden="true" style={box}>
        <path className="wall-lit-out" d={stepPath({ ...box, step }, -2.5, 10)} />
        <path className="wall-lit-in" d={stepPath({ ...box, step }, 2.5, 6)} />
      </svg>
    );
    return <i key={key} className={`wall-lit wall-lit-${on}`} data-lit={what} aria-hidden="true" style={{ ...box, ...(rotate ? { transform: `rotate(${rotate}deg)` } : {}) }} />;
  }));
}
