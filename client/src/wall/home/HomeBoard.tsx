import { useRef, type ReactNode } from 'react';
import type { WallDoor, WallPanel } from '../contract.ts';
import { usePensieveTurn, wallSlides } from '../../screens/PensieveWall.tsx';
import { WallHeader } from './WallHeader.tsx';
import { TodayBlock } from './TodayBlock.tsx';
import { MusicBlock } from './MusicBlock.tsx';
import { TasksBlock } from './TasksBlock.tsx';
import { PhotoBlock } from './PhotoBlock.tsx';
import { VerseBlock } from './VerseBlock.tsx';
import { Dock } from './Dock.tsx';
import { WallLit } from './WallLit.tsx';
import { wallPlacesBesideHidden, wallPlacesOn, wallPlacesToday, WallPlacesShown, type WallPlaceId } from './places.ts';
import { wallBlockBoxes, wallBlockStyle, type WallBlockId } from './blocks.ts';
import { checkHidden } from '../../../../shared/wall-blocks.ts';
import { NoteSlip } from '../note/NoteSlip.tsx';
import { DinnerLine } from '../dinner/DinnerLine.tsx';
import { houseDay } from './header.ts';
import '../wall-places.css';

/** The blocks the panel hides, as the wall can draw them: a set it cannot draw (a newer server, a hand-made row) shows every block rather than a gap. */
export function wallHidden(hidden: readonly string[] | null | undefined): WallBlockId[] {
  const checked = checkHidden(hidden ?? []);
  return 'hidden' in checked ? checked.hidden : [];
}

/**
 * The places the home board draws today: the lanes that are on, less the ones with nothing to
 * show (places.ts `wallPlacesToday`) and the ones inside a hidden block. The stage's `data-places`
 * (WallPage) and the board read this one answer, so the two never disagree.
 */
export function wallBoardPlaces(places: readonly WallPlaceId[], panel: WallPanel | null | undefined, now: Date): WallPlaceId[] {
  const blocks = panel?.blocks;
  const today = wallPlacesToday(places, blocks?.grocery?.dinner, houseDay(now), blocks?.map?.weather, now, blocks?.pensieve?.people, blocks?.calendar?.countdowns);
  return wallPlacesBesideHidden(today, wallHidden(panel?.hidden));
}

/**
 * The home board, carrying the family's live GET /api/panel answer. Header,
 * Today, Music, Tasks, the photo, This week, and the dock, each in its own
 * place and size (blocks.ts) on the 1920 by 1080 stage. Nothing on it scrolls.
 *
 * The board's new places (places.ts, run ISA wall-kit): the
 * weather and the Timer control in the header, the faces and the dinner on
 * Today, the balances and a countdown on Tasks, and the family's note pinned
 * beside the photo. Each is drawn only while its lane is on, and the dinner
 * only on a day that has one, the faces only once a face is chosen, the
 * countdown only on a day with one to come (wallPlacesToday); the shell names those that are
 * in the stage's `data-places`, and wall-places.css makes room for them only
 * then. The Today block reads them from WallPlacesShown. Every block's box is
 * blocks.ts's for the places shown, set here as custom properties wall.css reads.
 *
 * Blocks on the wall (#116): a block the panel names in `hidden` is not mounted,
 * its column partner takes the variant box blocks.ts answers (and sizes its rows
 * or chips from it), and the places inside it go with it. The doors, the dock,
 * the front page and Memories read the same blocks' data and are unchanged. Either
 * column may hide one block (#117): a grown Verse fits its type to its box, and the
 * photo scales to its own. The note stays pinned on the stage when the Photo is hidden.
 * With a whole column hidden (#284, #285) the columns left widen: Tasks puts more children across, and the block that
 * runs under the note (a Verse alone in its column, or Tasks) steps around it.
 *
 * A wall setting saved away from the wall lights its place or block for 15 seconds
 * (#134, #135, WallLit.tsx), only while the board itself shows.
 */
export function HomeBoard({
  panel,
  now,
  lost,
  music,
  onDoor,
  onRing,
  onMemories,
  onNote,
  under = false,
  covered = false,
  pat,
  places = wallPlacesOn(),
}: {
  panel: WallPanel | null;
  now: Date;
  lost: string | null;
  music: { busy: boolean; problem: string; onMedia: (entityId: string, action: 'play' | 'pause') => void };
  onDoor: (door: WallDoor) => void;
  onRing: (id: string) => void;
  /** Open the memories viewer on the photo at this address. */
  onMemories?: (src: string) => void;
  /** Open the family's note board full screen (the note place). */
  onNote?: () => void;
  /** True while the memories viewer covers the board: it stays mounted, hidden and inert. */
  under?: boolean;
  /** True while the front page is drawn over the board. */
  covered?: boolean;
  pat: ReactNode;
  /** The places that are on: every lane's switch, unless a test names them. */
  places?: readonly WallPlaceId[];
}) {
  const board = useRef<HTMLDivElement>(null);
  const blocks = panel?.blocks;
  const turn = usePensieveTurn(wallSlides(blocks?.pensieve).length);
  const day = houseDay(now);
  const hidden = wallHidden(panel?.hidden);
  const shown = wallBoardPlaces(places, panel, now);
  const boxes = wallBlockBoxes(hidden, shown);
  return (
    <WallPlacesShown.Provider value={shown}>
    <div className="wall-home" inert={under} ref={board} style={wallBlockStyle(boxes)}>
      <WallHeader now={now} lost={lost} weather={blocks?.map?.weather} places={shown} />
      {boxes.today ? <TodayBlock calendar={blocks?.calendar} now={now} height={boxes.today.height} /> : null}
      {shown.includes('dinner') ? <div className="wall-place" data-place="dinner"><DinnerLine dinner={blocks?.grocery?.dinner} day={day} /></div> : null}
      {boxes.music ? <MusicBlock map={blocks?.map} busy={music.busy} problem={music.problem} onMedia={music.onMedia} height={boxes.music.height} /> : null}
      {boxes.tasks ? <TasksBlock board={blocks?.tasks} onRing={onRing} countdowns={blocks?.calendar?.countdowns} now={now} places={shown} box={boxes.tasks} /> : null}
      {shown.includes('note') ? <div className="wall-place" data-place="note"><NoteSlip note={blocks?.owlery?.note} onOpen={() => onNote?.()} /></div> : null}
      {boxes.photo ? <PhotoBlock pensieve={blocks?.pensieve} index={turn} onOpen={onMemories} /> : null}
      {boxes.verse ? <VerseBlock verse={blocks?.scriptorium?.verse} bread={blocks?.devotions} box={boxes.verse} /> : null}
      <Dock onDoor={onDoor} pat={pat} />
      <WallLit board={board} panel={panel} showing={!under && !covered} places={shown} boxes={boxes} hidden={hidden} />
    </div>
    </WallPlacesShown.Provider>
  );
}
