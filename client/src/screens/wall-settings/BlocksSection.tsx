/**
 * Blocks on the wall (#116 for #45; approved mockup design/mockups/wall-blocks.html, `switches`):
 * the house's own wall setting, one page of /wall-settings. A parent switches a content block off
 * the kitchen wall and the block in its column grows into the space; the page's shell says when the
 * wall has it (#137). The header and the doors are never offered.
 *
 * One switch per block the wall can hide, and Tasks locked with its reason. A hidden block's
 * column partner is locked too: a column never empties. The rules are the route's own
 * (shared/wall-blocks.ts), so the page never offers a switch the route refuses. Each switch
 * saves the whole set at once.
 *
 * Beside the switches, a preview drawing (#118) shows the layout they make, from the wall's own
 * geometry function. A tap moves the switch and the preview at once, before the save answers;
 * a save the house refuses puts both back.
 *
 * A showing block whose source is not set up (#120) says why under its switch, with the two ways out.
 * The route answers which; the hint goes when the block is hidden or its source is set up.
 */
import { useEffect, useState } from 'react';
import { call } from '../../api.ts';
import { createAnswerOrder, type AnswerOrder } from '../../answer-order.ts';
import { word } from '../../skin.ts';
import { fillWords } from '../../../../shared/wall-settings.ts';
import { BLOCK_NAME_KEYS, BLOCK_PARTNER, BLOCK_SETUP_KEYS, blockLock, CONTENT_BLOCKS, SWITCHED_BLOCKS, type ContentBlock, type WallBlocksAnswer } from '../../../../shared/wall-blocks.ts';
// Types only from sections.ts: it imports this file, so a value from it would be read before it exists.
import type { WallSettingsSectionProps } from './sections.ts';
import { BlocksPreview } from './WallDrawing.tsx';
import './blocks-section.css';

export const READY: boolean = true;

/** The parents' route (server/app.ts): GET answers the set, PUT replaces it. */
export const BLOCKS_PATH = '/api/wall-settings/blocks';

/** The set after one tap on a block's switch, in the page's order. */
export function toggled(hidden: readonly ContentBlock[], id: ContentBlock): ContentBlock[] {
  const next = hidden.includes(id) ? hidden.filter((block) => block !== id) : [...hidden, id];
  return CONTENT_BLOCKS.filter((block) => next.includes(block));
}

export type BlocksViewProps = {
  hidden: readonly ContentBlock[] | null;
  /** The blocks the route says are not set up (#120); one switched off shows no hint. */
  notSetUp?: readonly ContentBlock[];
  busy: boolean;
  /** The last save was one the house did not take. */
  failed: boolean;
  problem: string;
  onToggle: (id: ContentBlock) => void;
};

/** The page as drawn from its state; BlocksSection below holds the state and talks to the Burrow. */
export function BlocksView({ hidden, notSetUp = [], busy, failed, problem, onToggle }: BlocksViewProps) {
  return (
    <section className="ws-blocks" aria-label={word('wallLabelBlocks')}>
      {problem ? <p className="ws-blocks-words" role="alert">{problem}</p> : null}
      {hidden === null ? (problem ? null : <p className="ws-blocks-words">{word('wallReadingBlocks')}</p>) : (
        <div className="ws-blocks-two">
          <BlocksPreview hidden={hidden} />
          <div className="card ws-blocks-card">
            <p className="ws-blocks-lead">{word('wallBlocksLead')}</p>
            {SWITCHED_BLOCKS.map((id) => {
              const lock = blockLock(id, hidden);
              const on = !hidden.includes(id);
              const partner = BLOCK_PARTNER[id];
              const sub = lock ? word(lock) : on ? word(partner && hidden.includes(partner) ? 'wallBlocksGrown' : 'wallBlocksOn') : word('wallBlocksOff');
              const hint = on && notSetUp.includes(id) ? BLOCK_SETUP_KEYS[id] : undefined;
              return (
                <button
                  key={id}
                  type="button"
                  role="switch"
                  className="ws-blocks-switch"
                  data-block={id}
                  aria-label={word(BLOCK_NAME_KEYS[id])}
                  aria-checked={on}
                  aria-disabled={lock || busy ? true : undefined}
                  aria-describedby={`ws-blocks-why-${id}${hint ? ` ws-blocks-hint-${id}` : ''}`}
                  onClick={() => { if (!lock && !busy) onToggle(id); }}
                >
                  <span className="ws-blocks-words-col">
                    <span className="ws-blocks-name">{word(BLOCK_NAME_KEYS[id])}</span>
                    <span className={`ws-blocks-sub${lock ? ' ws-blocks-locked' : ''}`} id={`ws-blocks-why-${id}`}>{sub}</span>
                    {hint ? <span className="ws-blocks-sub" id={`ws-blocks-hint-${id}`}>{word(hint)}</span> : null}
                  </span>
                  <span className="ws-blocks-knob" aria-hidden="true" />
                </button>
              );
            })}
            <p className="ws-blocks-failed" aria-live="polite">{failed ? word('wallBlocksSaveFailed') : ''}</p>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Reads the set once, then saves the whole set on each tap; an older answer never replaces a newer one.
 * The tapped set shows at once (switches and preview); a failed save puts back the set before the tap.
 */
export function BlocksSection({ onStatus }: WallSettingsSectionProps) {
  const [order] = useState<AnswerOrder>(() => createAnswerOrder());
  const [hidden, setHidden] = useState<ContentBlock[] | null>(null);
  const [notSetUp, setNotSetUp] = useState<readonly ContentBlock[]>([]);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    const asked = order.ask();
    call<WallBlocksAnswer>(BLOCKS_PATH)
      .then((answer) => { if (live && order.show(asked)) { setHidden(answer.hidden); setNotSetUp(answer.notSetUp); } })
      .catch(() => { if (live && order.current(asked)) setProblem(fillWords(word('wallSettingsUnreachable'), { house: word('houseName') })); });
    return () => { live = false; };
  }, [order]);

  async function toggle(id: ContentBlock) {
    if (!hidden) return;
    const before = hidden;
    const sent = toggled(hidden, id);
    setHidden(sent);
    setBusy(true);
    setFailed(false);
    const asked = order.ask();
    try {
      const answer = await call<WallBlocksAnswer>(BLOCKS_PATH, { method: 'PUT', body: JSON.stringify({ hidden: sent }) });
      if (order.show(asked)) { setHidden(answer.hidden); setNotSetUp(answer.notSetUp); onStatus?.(answer.status); }
    } catch {
      if (order.current(asked)) { setHidden(before); setFailed(true); }
    } finally {
      setBusy(false);
    }
  }

  return <BlocksView hidden={hidden} notSetUp={notSetUp} busy={busy} failed={failed} problem={problem} onToggle={(id) => void toggle(id)} />;
}
