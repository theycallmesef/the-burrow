/**
 * The drawing of the kitchen wall at the top of the Wall settings hub (#50 for #23; approved
 * mockup design/mockups/wall-settings.html).
 *
 * It is built only from the wall's own geometry (`wallBlockBoxes` in client/src/wall/home/blocks.ts,
 * `WALL_PLACES` in client/src/wall/home/places.ts), so it cannot drift from the real wall: every block is
 * outlined, the block of any visible setting is lit, and an exact box is drawn only for a place
 * with fixed coordinates (the note, the dinner). A setting for the whole wall (night hours)
 * lights the stage's outer edge. The svg is a picture: it ignores pointer events and carries one
 * label. The tap areas over it are HTML buttons, pointer-only; the rows are the real controls.
 */
import { WHOLE_WALL, fillWords, type WallSettingView } from '../../../../shared/wall-settings.ts';
import type { SkinKey } from '../../../../shared/skin.ts';
import { word } from '../../skin.ts';
import { WALL_PLACES, type WallBox } from '../../wall/home/places.ts';
import { WALL_BLOCK_IDS, wallBlockBoxes } from '../../wall/home/blocks.ts';
import { WALL_H, WALL_W } from '../../wall/contract.ts';

/** The word each block wears as a group heading on the hub; the Tasks block wears the `tasks` word itself. */
export const GROUP_KEYS: Readonly<Record<string, SkinKey>> = {
  header: 'wallGroupHeader', today: 'wallGroupToday', tasks: 'tasks', music: 'wallGroupMusic', photo: 'wallGroupPhoto',
  verse: 'wallGroupVerse', dock: 'wallGroupDock', [WHOLE_WALL]: 'wallGroupWall',
};
/** The same words on the drawing, where the photo block is named short. */
const BLOCK_NAME: Readonly<Record<string, SkinKey>> = { ...GROUP_KEYS, photo: 'wallBlockPhoto' };
const PLACE_NAME: Readonly<Record<string, SkinKey>> = { note: 'wallPlaceNote', dinner: 'wallPlaceDinner' };

/** The id the drawing gives the whole wall's outer edge, for lighting it. */
export const STAGE = 'stage';

const hasBox = (id: string): id is keyof typeof WALL_PLACES => id in WALL_PLACES && 'left' in WALL_PLACES[id as keyof typeof WALL_PLACES];

/** What the drawing draws for these settings: every block, which are lit, the exact boxes and the stage's edge. */
export type Drawing = {
  blocks: { id: string; box: WallBox; lit: boolean }[];
  places: { id: string; box: WallBox }[];
  stageLit: boolean;
};

export function drawingOf(settings: readonly WallSettingView[]): Drawing {
  const litBlocks = new Set(settings.map((setting) => setting.block));
  const placeIds = new Set(settings.map((setting) => setting.place).filter((id): id is string => id !== undefined && hasBox(id)));
  // The wall's own boxes: the note narrows the photo, as it does on the wall.
  const boxes = wallBlockBoxes([], [...placeIds]);
  return {
    blocks: WALL_BLOCK_IDS.flatMap((id) => {
      const box = boxes[id];
      return box ? [{ id, box, lit: litBlocks.has(id) }] : [];
    }),
    places: [...placeIds].map((id) => ({ id, box: WALL_PLACES[id as keyof typeof WALL_PLACES] as WallBox })),
    stageLit: litBlocks.has(WHOLE_WALL),
  };
}

/** What a setting lights while its row is hovered or focused: its exact place if it has a box, else its block, else the stage. */
export function lightOf(setting: WallSettingView): string {
  if (setting.place && hasBox(setting.place)) return setting.place;
  return setting.block === WHOLE_WALL ? STAGE : setting.block;
}

/** What the row with this id lights (null when no such row). */
export function lightedBy(settings: readonly WallSettingView[], rowId: string | null | undefined): string | null {
  const setting = settings.find((one) => one.id === rowId);
  return setting ? lightOf(setting) : null;
}

/**
 * A tap on a block: the first row of its group takes focus. Returns that row (null when the block
 * has none), so the caller can mark the group and a test can see where focus went.
 */
export function jumpTo(rows: ParentNode | null | undefined, block: string): HTMLElement | null {
  const row = rows?.querySelector<HTMLElement>(`[data-wall-group="${block}"]`)?.querySelector<HTMLElement>('[data-item]') ?? null;
  row?.focus();
  return row;
}

const rotation = (box: WallBox) => (box.rotate ? `rotate(${box.rotate} ${box.left + box.width / 2} ${box.top + box.height / 2})` : undefined);
const percent = (n: number, of: number) => `${(n / of) * 100}%`;

export function WallDrawing({ settings, keeper, hovered, onJump }: {
  settings: readonly WallSettingView[];
  keeper: boolean;
  /** The block, place or stage a hovered or focused row lights. */
  hovered: string | null;
  /** A tap on a lit block (a pointer's shortcut to its rows). */
  onJump: (block: string) => void;
}) {
  const drawing = drawingOf(settings);
  const names = [
    ...drawing.blocks.filter((block) => block.lit).map((block) => word(BLOCK_NAME[block.id]!)),
    ...drawing.places.map((place) => word(PLACE_NAME[place.id]!)),
    ...(drawing.stageLit ? [word('wallGroupWall')] : []),
  ];
  const label = fillWords(word('wallDrawingLabel'), { lit: names.join(', ') });
  return (
    <div className="home-sheet wall-drawing">
      <div className="wall-drawing-box">
        <svg viewBox={`0 0 ${WALL_W} ${WALL_H}`} role="img" aria-label={label}>
          <rect className={`wd-stage${drawing.stageLit ? ' wd-lit' : ''}${hovered === STAGE ? ' wd-hover' : ''}`} x={0} y={0} width={WALL_W} height={WALL_H} rx={18} />
          {drawing.blocks.map(({ id, box, lit }) => (
            <g key={id} data-block={id} className={`wd-block${lit ? ' wd-lit' : ''}${hovered === id ? ' wd-hover' : ''}`}>
              <rect className="wd-box" x={box.left} y={box.top} width={box.width} height={box.height} rx={14} transform={rotation(box)} />
              <text className="wd-name" x={box.left + 28} y={box.top + 62}>{word(BLOCK_NAME[id]!)}</text>
            </g>
          ))}
          {drawing.places.map(({ id, box }) => (
            <g key={id} data-place={id} className={`wd-place wd-lit${hovered === id ? ' wd-hover' : ''}`}>
              <rect className="wd-box" x={box.left} y={box.top} width={box.width} height={box.height} rx={14} transform={rotation(box)} />
              <text className="wd-place-name" x={box.left + 16} y={box.top + (box.height < 100 ? 44 : 56)}>{word(PLACE_NAME[id]!)}</text>
            </g>
          ))}
        </svg>
        {drawing.blocks.filter((block) => block.lit).map(({ id, box }) => (
          <button
            key={id}
            type="button"
            className="wd-jump"
            data-jump={id}
            tabIndex={-1}
            aria-hidden="true"
            style={{ left: percent(box.left, WALL_W), top: percent(box.top, WALL_H), width: percent(box.width, WALL_W), height: percent(box.height, WALL_H) }}
            onClick={() => onJump(id)}
          />
        ))}
      </div>
      <p className="wall-drawing-cap">{word(keeper ? 'wallDrawingCaptionKeeper' : 'wallDrawingCaption')}</p>
    </div>
  );
}
