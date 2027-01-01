import { word } from '../../skin.ts';
import type { CSSProperties } from 'react';
import type { CalendarCountdown, TasksBoard } from '../../api.ts';
import { taskRings, tasksPartLine } from './tasks.ts';
import type { WallPlaceId } from './places.ts';
import type { WallBox } from './blocks.ts';
import { tasksLayout } from './tasks-grid.ts';
import { StepShape, stepProps } from './StepShape.tsx';
import { Mascot } from '../mascot/Mascot.tsx';
import { PersonTitle } from '../../ui.tsx';
import { PersonMark } from '../people/PersonMark.tsx';
import { KoinBadge } from '../koin/KoinBadge.tsx';
import { CountdownLine } from '../countdowns/CountdownLine.tsx';

/**
 * TASKS on the home board: one ring per child, filled to how much she has done,
 * the count in words, a gold ring and "All done!" when she finishes (ISC-17,
 * ISC-18). A ring is a button: it opens her list behind her PIN (ISC-21).
 * No hooks here, so the block renders the same on the server and in a test.
 *
 * Two places wait on it (places.ts): each child's Burrow Koin under her name
 * (lane G, laid out for up to two rows of three), and the nearest countdown in
 * place of the foot's "Tap your name" line (lane D4). While their lanes are
 * off neither is drawn and the block is as it was. With lane G on, the balances
 * take their room only while some girl on the board earns (her list carries
 * `koin`): a house where nobody is switched on to earn keeps the block as it was.
 *
 * With a side column hidden (#285) the box is wider and the rings go more across (tasks-grid.ts); with the right
 * one hidden and the note on, the block steps around the note.
 */
export function TasksBlock({ board, onRing, countdowns, now, places = [], box }: {
  board: TasksBoard | null | undefined;
  onRing: (id: string) => void;
  /** The calendar block's countdowns, for the countdown place. */
  countdowns?: CalendarCountdown[];
  now?: Date;
  /** The board's places that are on. */
  places?: readonly WallPlaceId[];
  /** The block's box on the board (blocks.ts); the everyday box when not given. */
  box?: WallBox;
}) {
  const rings = board ? taskRings(board) : [];
  const { rows, koin, grid } = tasksLayout(rings.length, box, places.includes('koin') && Boolean(board?.lists.some((list) => list.koin)));
  const countdown = places.includes('countdown');
  return (
    <section className="wall-block wall-tasks" data-wall-block="tasks" data-rows={rows} data-koin={koin ? 'true' : undefined} data-wide={grid ? 'true' : undefined} {...stepProps(box)} aria-label={word('tasks')}>
      <StepShape box={box} />
      <h2 className="wall-label">{word('tasks')} {board ? <em>{tasksPartLine(board, Boolean(box?.step))}</em> : null}</h2>
      {/* No board is not an empty board: the wall does not have today's (ISC-178), in FAMILY's words. */}
      {!board ? <p className="wall-tasks-none">No task lists are on the wall today</p> : rings.length === 0 ? <p className="wall-tasks-none">No task lists today</p> : (
        <div className="wall-girls" style={grid ? { gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))` } : undefined}>
          {rings.map((ring, at) => (
            <button
              key={ring.id}
              type="button"
              className="wall-girl"
              data-wall-ring={ring.id}
              data-done={ring.finished ? 'true' : 'false'}
              style={grid ? { gridRow: grid.cells[at]![0], gridColumn: grid.cells[at]![1] } : undefined}
              aria-label={`${ring.name}: ${ring.mascot ? ring.words : `${ring.words} tasks done`}. Open her list with her PIN`}
              onClick={() => onRing(ring.id)}
            >
              <span className="wall-ring" style={{ '--p': ring.finished ? 100 : ring.pct } as CSSProperties}><PersonMark shape="ring" id={ring.id} initial={ring.initial} />{ring.mascot ? <Mascot /> : null}</span>
              <b>{ring.name}</b>
              <PersonTitle title={ring.title} wall as="span" />
              <span className="wall-girl-count">{ring.words}</span>
              {koin ? <span className="wall-place" data-place="koin"><KoinBadge koin={board.lists.find((list) => list.id === ring.id)?.koin} name={ring.name} /></span> : null}
            </button>
          ))}
        </div>
      )}
      {countdown
        ? <div className="wall-place" data-place="countdown"><CountdownLine countdowns={countdowns} now={now ?? new Date()} /></div>
        : <p className="wall-tasks-foot">Tap your name to tick your tasks</p>}
    </section>
  );
}
