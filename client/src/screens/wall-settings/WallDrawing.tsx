/**
 * The drawing of the kitchen wall at the top of the Wall settings hub (#50 for #23; approved
 * mockup design/mockups/wall-settings.html).
 *
 * It is built only from the wall's own geometry (`wallBlockBoxes` in client/src/wall/home/blocks.ts
 * and `WALL_PLACES` in client/src/wall/home/places.ts), so it cannot drift from the real wall: every block is
 * outlined, the block of any visible setting is lit, and an exact box is drawn only for a place
 * with fixed coordinates (the note, the dinner). A setting for the whole wall (night hours)
 * lights the stage's outer edge. The svg is a picture: it ignores pointer events and carries one
 * label. The tap areas over it are HTML buttons, pointer-only; the rows are the real controls.
 *
 * A block a parent hid (Blocks on the wall, #118; approved mockup design/mockups/wall-blocks.html)
 * stays drawn where it would sit, greyed with its places, so the drawing matches the real wall;
 * a tap on it still jumps to its rows and never toggles it. With a whole column hidden (#284) the
 * others are drawn as they widen, and the hidden block is an outline over them. `BlocksPreview` is the same picture
 * for the setting page: the layout a set of switches makes, from the same geometry function.
 */
import { WHOLE_WALL, fillWords, hiddenStatus, type WallSettingView } from '../../../../shared/wall-settings.ts';
import type { SkinKey } from '../../../../shared/skin.ts';
import { word } from '../../skin.ts';
import { dinnerBox, WALL_PLACES, wallPlacesBesideHidden, wallPlacesOn, type WallBox, type WallPlaceId } from '../../wall/home/places.ts';
import { BLOCK_NAME_KEYS, hiddenColumns, type ContentBlock } from '../../../../shared/wall-blocks.ts';
import { stepPath, WALL_BLOCK_IDS, wallBlockBoxes } from '../../wall/home/blocks.ts';
import { grownBlocks } from '../../wall/home/lit.ts';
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

/** What the drawing draws for these settings: every block, which are lit and which hidden, the exact boxes and the stage's edge. */
export type Drawing = {
  /** `over`: a hidden block outlined over the blocks that took its space. */
  blocks: { id: string; box: WallBox; lit: boolean; hidden: boolean; over: boolean }[];
  places: { id: string; box: WallBox; hidden: boolean }[];
  stageLit: boolean;
  hidden: readonly ContentBlock[];
};

/** The hidden set in the look's words: the route's own status line. */
export function hiddenWords(hidden: readonly ContentBlock[]): string {
  const status = hiddenStatus(hidden, (id) => word(BLOCK_NAME_KEYS[id]));
  return fillWords(word(status.key), status.values);
}

/** `placesOn` is the wall's own places, not the viewer's settings: a keeper who may not see the note's setting still gets the blocks as the note shapes them. */
export function drawingOf(settings: readonly WallSettingView[], hidden: readonly ContentBlock[] = [], placesOn: readonly WallPlaceId[] = wallPlacesOn()): Drawing {
  const litBlocks = new Set(settings.map((setting) => setting.block));
  const placeIds = new Set(settings.map((setting) => setting.place).filter((id): id is string => id !== undefined && hasBox(id)));
  const off = (block: string) => (hidden as readonly string[]).includes(block);
  // A place greys exactly when the board leaves it out (the board's own `wallPlacesBesideHidden`), so the drawing tells the wall's truth.
  const shown = new Set(wallPlacesBesideHidden([...placeIds] as WallPlaceId[], hidden));
  // The full wall's boxes for the places that are on, a hidden block where it would sit: the note narrows the photo, as it does on the wall.
  const full = wallBlockBoxes([], placesOn);
  // With a whole column hidden (#284) the shown blocks are drawn as the wall widens them, and the hidden ones over them.
  const over = hiddenColumns(hidden).length > 0;
  const now = over ? wallBlockBoxes(hidden, placesOn) : full;
  const ids = over ? [...WALL_BLOCK_IDS.filter((id) => !off(id)), ...WALL_BLOCK_IDS.filter(off)] : WALL_BLOCK_IDS;
  const placeBox = (id: string) => (id === 'dinner' ? dinnerBox(now.today ?? full.today!) : WALL_PLACES[id as keyof typeof WALL_PLACES] as WallBox);
  return {
    blocks: ids.map((id) => ({ id, box: now[id] ?? full[id]!, lit: litBlocks.has(id), hidden: off(id), over: over && off(id) })),
    places: [...placeIds].map((id) => ({ id, box: placeBox(id), hidden: !shown.has(id as WallPlaceId) })),
    stageLit: litBlocks.has(WHOLE_WALL),
    hidden,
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

/** Where a block's name goes: the box's top line; under the step of a stepped box; for a box over others a line lower, or, too narrow for its words, ending at its right edge by its foot. */
function nameSpot({ left, top, width, height, step }: WallBox, over: boolean): { x: number; y: number; textAnchor?: 'end' } {
  if (over && width < 400) return { x: left + width - 16, y: top + height - 36, textAnchor: 'end' };
  return { x: left + 28, y: (step ? step.top + step.height : top) + (over ? 130 : 62) };
}

/** One block on a drawing: its box and its name. */
function BlockShape({ id, box, className, name, over = false }: { id: string; box: WallBox; className: string; name: string; over?: boolean }) {
  return (
    <g data-block={id} className={className}>
      {box.step
        ? <path className="wd-box" d={stepPath({ ...box, step: box.step }, 0, 14)} transform={`translate(${box.left} ${box.top})`} />
        : <rect className="wd-box" x={box.left} y={box.top} width={box.width} height={box.height} rx={14} transform={rotation(box)} />}
      <text className="wd-name" {...nameSpot(box, over)}>{name}</text>
    </g>
  );
}

/** One exact place on a drawing: its box and its name. */
function PlaceShape({ id, box, className }: { id: string; box: WallBox; className: string }) {
  return (
    <g data-place={id} className={className}>
      <rect className="wd-box" x={box.left} y={box.top} width={box.width} height={box.height} rx={14} transform={rotation(box)} />
      <text className="wd-place-name" x={box.left + 16} y={box.top + (box.height < 100 ? 44 : 56)}>{word(PLACE_NAME[id]!)}</text>
    </g>
  );
}

export function WallDrawing({ settings, hidden = [], keeper, hovered, onJump }: {
  settings: readonly WallSettingView[];
  /** The blocks a parent hid from the wall: greyed where they would sit, with their places. */
  hidden?: readonly ContentBlock[];
  keeper: boolean;
  /** The block, place or stage a hovered or focused row lights. */
  hovered: string | null;
  /** A tap on a lit block (a pointer's shortcut to its rows). */
  onJump: (block: string) => void;
}) {
  const drawing = drawingOf(settings, hidden);
  const names = [
    ...drawing.blocks.filter((block) => block.lit).map((block) => word(BLOCK_NAME[block.id]!)),
    ...drawing.places.map((place) => word(PLACE_NAME[place.id]!)),
    ...(drawing.stageLit ? [word('wallGroupWall')] : []),
  ];
  const off = drawing.hidden.length > 0;
  const label = fillWords(word('wallDrawingLabel'), { lit: names.join(', ') }) + (off ? ` ${hiddenWords(drawing.hidden)}.` : '');
  return (
    <div className="home-sheet wall-drawing">
      <div className="wall-drawing-box">
        <svg viewBox={`0 0 ${WALL_W} ${WALL_H}`} role="img" aria-label={label}>
          <rect className={`wd-stage${drawing.stageLit ? ' wd-lit' : ''}${hovered === STAGE ? ' wd-hover' : ''}`} x={0} y={0} width={WALL_W} height={WALL_H} rx={18} />
          {drawing.blocks.map(({ id, box, lit, hidden: greyed, over }) => (
            <BlockShape
              key={id}
              id={id}
              box={box}
              over={over}
              className={`wd-block${greyed ? ` wd-hidden${over ? ' wd-over' : ''}` : lit ? ' wd-lit' : ''}${hovered === id ? ' wd-hover' : ''}`}
              name={greyed ? fillWords(word('wallDrawingHiddenBlock'), { block: word(BLOCK_NAME[id]!) }) : word(BLOCK_NAME[id]!)}
            />
          ))}
          {drawing.places.map(({ id, box, hidden: greyed }) => (
            <PlaceShape key={id} id={id} box={box} className={`wd-place${greyed ? ' wd-hidden' : ' wd-lit'}${hovered === id ? ' wd-hover' : ''}`} />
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
      <p className="wall-drawing-cap">{word(keeper ? 'wallDrawingCaptionKeeper' : 'wallDrawingCaption')}{off ? ` ${word('wallDrawingHidden')}` : ''}</p>
    </div>
  );
}

/** What the setting page's preview draws: each shown block's box for this set (the wall's own function), the grown ones lit, and the note while it is on. */
export function previewOf(hidden: readonly ContentBlock[], placesOn: readonly WallPlaceId[] = wallPlacesOn()) {
  const note = placesOn.includes('note');
  const places: WallPlaceId[] = note ? ['note'] : [];
  const grown: readonly string[] = grownBlocks([], hidden, places);
  return {
    blocks: Object.entries(wallBlockBoxes(hidden, places)).map(([id, box]) => ({ id, box: box!, grown: grown.includes(id) })),
    places: note ? [{ id: 'note', box: WALL_PLACES.note as WallBox }] : [],
  };
}

/**
 * The setting page's preview (#118): the kitchen wall as these switches make it, before the save
 * answers. One labelled picture: the switches beside it name each block and its state.
 */
export function BlocksPreview({ hidden, placesOn }: { hidden: readonly ContentBlock[]; placesOn?: readonly WallPlaceId[] }) {
  const preview = previewOf(hidden, placesOn);
  return (
    <div className="home-sheet wall-drawing ws-blocks-preview">
      <div className="wall-drawing-box">
        <svg viewBox={`0 0 ${WALL_W} ${WALL_H}`} role="img" aria-label={fillWords(word('wallBlocksDrawingLabel'), { status: hiddenWords(hidden) })}>
          <rect className="wd-stage" x={0} y={0} width={WALL_W} height={WALL_H} rx={18} />
          {preview.blocks.map(({ id, box, grown }) => (
            <BlockShape key={id} id={id} box={box} className={`wd-block${grown ? ' wd-lit' : ''}`} name={grown ? fillWords(word('wallBlocksDrawingGrown'), { block: word(BLOCK_NAME[id]!) }) : word(BLOCK_NAME[id]!)} />
          ))}
          {preview.places.map(({ id, box }) => <PlaceShape key={id} id={id} box={box} className="wd-place" />)}
        </svg>
      </div>
      <p className="wall-drawing-cap">{word('wallBlocksDrawingCaption')}</p>
    </div>
  );
}
