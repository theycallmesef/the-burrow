import { word } from '../skin.ts';
import { useRef } from 'react';
import type { TasksBoard } from '../api.ts';
import { moreWords, useFitRows, type FitSelectors } from '../wall/views/fit-rows.ts';
import { TASK_PART_LABEL, taskDayLabel, taskKey, taskPartGroups, type TaskPerson } from '../tasks-client.ts';
import { TaskPersonMark, TaskPictureMark } from './TaskMarks.tsx';
type BoardItem=TasksBoard['lists'][number]['items'][number];
type BoardPerson=TasksBoard['lists'][number];
type BoardActions={onFace:(person:TaskPerson)=>void;onParent:(person:TaskPerson)=>void};
function BoardRow({item,showPart=false,crowded=false}:{item:BoardItem;showPart?:boolean;crowded?:boolean}) {
  // A crowded board cuts a long name, so its part of the day stands beside the name, where the cut cannot take it.
  const part=showPart?<small className="tasks-meta">{TASK_PART_LABEL[item.part]}</small>:null;
  return <div className={`tasks-board-row${item.done?' is-done':''}`} data-done={item.done}>
    <span className="tasks-box" data-tick={item.done?'':undefined} aria-label={item.done?'done':'to do'}/><TaskPictureMark picture={item.picture} name={item.name} size={40}/><span className="tasks-name">{item.name}{crowded?null:part}</span>{crowded?part:null}
    {item.flame?<span className="tasks-flame" aria-label="habit, streak alive">streak</span>:null}{item.your_turn?<span className="chip">Your turn</span>:null}
  </div>;
}
/** On the wall a block never scrolls: the rows that fit, then the rest counted in words on the face button (ISC-2);
 *  a row taller than the whole card says "More below" there, and her open list shows it in full. */
const BOARD_FIT:FitSelectors={item:'.tasks-board-row, .label',label:'.label',group:'.tasks-board-part, .tasks-board-done, .tasks-board-done > div',done:'.is-done'};
function BoardCard({person,board,onFace,fit=false,crowded=false}:{person:BoardPerson;board:TasksBoard;onFace:BoardActions['onFace'];fit?:boolean;crowded?:boolean}) {
  const items=useRef<HTMLDivElement>(null),{hiddenRows,hiddenDone,more}=useFitRows(items,BOARD_FIT,fit);
  const left=person.items.filter(item=>!item.done).length;
  const open=taskPartGroups(person.items.filter(item=>!item.done),board.current_part),done=taskPartGroups(person.items.filter(item=>item.done),board.current_part);
  // On a crowded board a list all done leaves out "Done today" over its rows (0 left and the ticks say it), so a task keeps room for its chips.
  const shown=new Set(open.map(group=>group.part));
  return <article className="card tasks-board-card">
    <button className="btn btn-quiet tasks-who" aria-label={`Open ${person.name}’s list with a PIN`} onClick={()=>onFace(person)}><TaskPersonMark id={person.id} name={person.name} size={56}/><span className="tasks-who-name">{person.name}</span><span className="tasks-own-count"><b>{left} left</b><small>of {person.items.length} today</small></span></button>
    <div className="tasks-board-items" ref={items} tabIndex={fit?undefined:0} aria-label={`${person.name}’s tasks`}>
      {open.map(group=><section key={group.part} className="tasks-board-part"><p className={`label tasks-part${group.part===board.current_part?' tasks-part-now':''}`}>{TASK_PART_LABEL[group.part]}{group.part===board.current_part?' · now':''}</p>{group.items.map(item=><BoardRow key={taskKey(item)} item={item}/>)}</section>)}
      {done.length?<section className="tasks-board-done" aria-label="Done today">{crowded&&!open.length?null:<p className="label">Done today</p>}{done.map(group=><div key={group.part}>{!shown.has(group.part)?<p className="label tasks-part">{TASK_PART_LABEL[group.part]}</p>:null}{group.items.map(item=><BoardRow key={taskKey(item)} item={item} showPart={shown.has(group.part)} crowded={crowded}/>)}</div>)}</section>:null}
      {!person.items.length?<p className="tasks-meta">Nothing on your list today.</p>:null}
    </div><button className="btn btn-quiet tasks-tap" onClick={()=>onFace(person)}>{hiddenRows?`${moreWords(hiddenRows-hiddenDone,hiddenDone)} · tap my face ›`:more?'More below · tap my face ›':'Tap my face to open ›'}</button>
  </article>;
}
function BoardSummary({board,onFace}:{board:TasksBoard;onFace:BoardActions['onFace']}) {
  return <section className="tasks-summary" aria-label={`${word('tasks')} summary`}><header className="tasks-bar"><h2 className="page-title">{word('tasks')}</h2><a className="btn tasks-ground-button" href="/panel/tasks">Open board ›</a></header><div className="tasks-summary-grid">
    {board.lists.map(person=>{const open=taskPartGroups(person.items.filter(item=>!item.done),board.current_part).flatMap(group=>group.items);return <button key={person.id} className="card btn btn-quiet tasks-summary-person" onClick={()=>onFace(person)}><TaskPersonMark id={person.id} name={person.name} size={48}/><span className="tasks-summary-copy"><span className="tasks-summary-name">{person.name}<b>{open.length} left</b></span><span className="tasks-summary-next">{open[0]?<><TaskPictureMark picture={open[0].picture} name={open[0].name} size={32}/>{open[0].name}</>:'All done today'}</span></span></button>;})}
  </div></section>;
}
/** The most lists the plain grid holds: three a row in two rows. */
const MAX_PLAIN_LISTS=6;
/** The most columns wall-views.css draws (4, 5 or 6): a list narrower than that has no room for a name. */
const MAX_COLUMNS=6;
/** On the wall seven to twelve lists stay in two rows, on more columns: a third row leaves a list no room for a task. Past twelve a third row comes back. Null: the grid as it is. */
export function crowdedColumns(lists:number):number|null{return lists>MAX_PLAIN_LISTS?Math.min(MAX_COLUMNS,Math.ceil(lists/2)):null;}
/** `fit`: drawn on the wall behind FAMILY, where no card scrolls; everywhere else the board is as it was. */
export function TasksBoardView({board,compact=false,clock,onFace,onParent,fit=false}:{board:TasksBoard;compact?:boolean;clock?:string;fit?:boolean}&BoardActions) {
  if(compact)return <BoardSummary board={board} onFace={onFace}/>;
  const columns=fit?crowdedColumns(board.lists.length):null;
  return <section className="tasks-board" aria-label={`${word('tasks')} board`} data-wall-fit={fit?'':undefined}><header className="tasks-bar"><h2 className="page-title">{word('houseName')}</h2><span className="tasks-sub">{taskDayLabel(board.day)}</span><div className="tasks-now"><span className="chip">{TASK_PART_LABEL[board.current_part]} · now</span>{clock?<time>{clock}</time>:null}</div></header>
    <div className="tasks-board-grid" data-crowded={columns??undefined}>{board.lists.map(person=><BoardCard key={person.id} person={person} board={board} onFace={onFace} fit={fit} crowded={columns!==null}/>)}{board.lists.length?null:<p className="tasks-sub">No task lists today.</p>}</div>
    <footer className="tasks-board-foot"><p>Tap your face, then your PIN, to tick your list.</p><span className="tasks-key"><span><span className="tasks-box" aria-hidden="true"/>to do</span><span><span className="tasks-box" data-tick="" aria-hidden="true"/>done</span><span><span className="tasks-flame" aria-hidden="true">streak</span>habit, streak alive</span></span><div className="tasks-parents"><span className="label">Parent</span>{[{id:'mum',name:'Mommy',glyph:'M'},{id:'dad',name:'Daddy',glyph:'D'}].map(person=><button key={person.id} className="btn tasks-ground-button" aria-label={`Open with ${person.name}’s PIN`} onClick={()=>onParent(person)}><span aria-hidden="true">{person.name[0]}</span></button>)}</div></footer>
  </section>;
}
