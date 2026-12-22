import { useEffect, useState } from 'react';
import type { WallPanel } from '../contract.ts';
import type { WallBlockId, WallBox } from './blocks.ts';
import type { WallPlaceId } from './places.ts';
import { createSaveLights, litRing } from './lit.ts';
import '../wall-lit.css';

/**
 * The home board's highlight rings (#134; lit.ts holds the rules). Each is an
 * element of its own over the board, never inside a place, which would clip it:
 * it takes no room and no taps and says nothing. The lights live and end with
 * the board, so a save that lands behind a door is one the returning board has
 * already met. `showing` is false while the front page or Memories covers the board.
 */
export function WallLit({ panel, showing, places, boxes }: {
  panel: WallPanel | null;
  showing: boolean;
  places: readonly WallPlaceId[];
  boxes: Partial<Record<WallBlockId, WallBox>>;
}) {
  const [lit, setLit] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [lights] = useState(() => createSaveLights({
    changed: setLit,
    schedule: (run, ms) => window.setTimeout(run, ms),
    cancel: (id) => window.clearTimeout(id),
  }));
  useEffect(() => () => lights.stop(), [lights]);
  // Every panel is handed over as it arrives, with what the board shows at that moment; one handed over twice changes nothing.
  useEffect(() => {
    if (panel) lights.take(panel.recentSaves ?? [], (setting) => showing && litRing(setting, places, boxes) !== null);
  }, [panel]);
  if (!showing) return null;
  return [...lit].map(([setting, id]) => {
    const ring = litRing(setting, places, boxes);
    if (!ring) return null;
    const { place, ...box } = ring;
    // Keyed by the save, so a repeat save starts the pulse again with its 15 seconds.
    return <i key={`${setting}:${id}`} className="wall-lit" data-lit={place} aria-hidden="true" style={box} />;
  });
}
