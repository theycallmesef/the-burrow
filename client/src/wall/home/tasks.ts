import type { TasksBoard } from '../../api.ts';
import { word } from '../../skin.ts';
import { TASK_PART_LABEL } from '../../tasks-client.ts';

/**
 * One ring per child on the home board (ISC-17, ISC-18). A ring counts exactly
 * what the Burrow's tasks board counts for her: every item on her list today,
 * done or not ("<left> left · of <total> today" there, "<done> of <total>" here),
 * so the home board and the board behind FAMILY never disagree.
 */
export type TaskRing = {
  id: string;
  name: string;
  /** Her cosmetic title, when she has one (display-only). */
  title?: string;
  /** Her initial: the Pi had no emoji face, so the glyph is never drawn. */
  initial: string;
  done: number;
  total: number;
  /** 0 to 100, rounded. */
  pct: number;
  finished: boolean;
  /** The day is finished or empty: the places a look draws its mascot. */
  mascot: boolean;
  /** "2 of 4", "All done!", or "Nothing today". */
  words: string;
};

export function taskRings(board: TasksBoard): TaskRing[] {
  return board.lists.map((list) => {
    const total = list.items.length;
    const done = list.items.filter((item) => item.done).length;
    const finished = total > 0 && done === total;
    return {
      id: list.id,
      name: list.name,
      ...(list.title ? { title: list.title } : {}),
      initial: (Array.from(list.name.trim())[0] ?? '?').toUpperCase(),
      done,
      total,
      pct: total === 0 ? 0 : Math.round((done / total) * 100),
      finished,
      mascot: finished || total === 0,
      words: total === 0 ? word('tasksNone') : finished ? word('tasksDone') : `${done} of ${total}`,
    };
  });
}

/** The block's small label: the count covers the whole day; the part of the day that is now, when the board has one. `brief`, beside the note, keeps only that part: the step leaves it little room. */
export function tasksPartLine(board: TasksBoard, brief = false): string {
  if (board.current_part === 'anytime') return 'today';
  const now = `${TASK_PART_LABEL[board.current_part].toLowerCase()} now`;
  return brief ? now : `today · ${now}`;
}
