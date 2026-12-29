/**
 * Pieces the Burrow Koin phone pages share (run ISA wall-kit F9;
 * approved mockup beats-9-parents.html): the page head with its way back, the
 * row of girls to pick from, and the read of the parents' Koin page. Lane G's file.
 * A girl's state is always said in words beside her name, never by colour alone.
 */
import { word } from '../../../skin.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CoinBalance } from '../../../Coin.tsx';
import { longestWord } from '../long-words.ts';
import { readKoinFamily, type KoinFamily, type KoinGirl } from './koin-client.ts';
import './koin-settings.css';

/** A coin page's own heading under the shared shell: no bar, no back button (the shell has the way back). */
export function KoinHead({ title, sub }: { title: string; sub: string }) {
  return (
    <header className="koin-head">
      <div><h2 className="koin-title">{title}</h2><p className="koin-sub">{sub}</p></div>
    </header>
  );
}

/** The longest words a small button holds whole at any width in every look (Star Wars letters are the widest), in the name's capitals and in the coin line's smaller letters; one longer gives every girl a wide button (`data-long`). */
const SMALL_BUTTON_NAME_MAX = 6;
const SMALL_BUTTON_COIN_MAX = 7;

/** What the picker says under a girl's name. */
export type GirlNote = 'balance' | 'none';

export function GirlPicker({ girls, picked, onPick, note }: { girls: KoinGirl[]; picked: string | null; onPick: (id: string) => void; note: GirlNote }) {
  const long = longestWord(word('coin')) > SMALL_BUTTON_COIN_MAX || girls.some((girl) => longestWord(girl.name) > SMALL_BUTTON_NAME_MAX);
  return (
    <div className="card koin-girls" role="group" aria-label="Pick a kid" data-long={long ? '' : undefined}>
      {girls.map((girl) => (
        <button type="button" key={girl.id} className="btn btn-quiet koin-girl" aria-pressed={girl.id === picked} data-koin-girl={girl.id} onClick={() => onPick(girl.id)}>
          <span className="koin-ring" aria-hidden="true">{girl.name.slice(0, 1)}</span>
          <b>{girl.name}</b>
          <span className="koin-girl-note">{!girl.earns ? 'not earning' : note === 'balance' ? <CoinBalance balance={girl.balance} /> : 'earning'}</span>
          {girl.id === picked ? <span className="koin-picked">picked</span> : null}
        </button>
      ))}
    </div>
  );
}

/** A page with no numbers to show: opening, or stopped by a failed read, with what the last tap did still said. */
export function KoinWaiting({ problem, message, opening }: { problem: string; message: string; opening: string }) {
  return (
    <>
      <p role="status">{problem || opening}</p>
      {message ? <p className="koin-message" role="status">{message}</p> : null}
    </>
  );
}

/**
 * The parents' Koin page read once on open and again after each change; a failed read says so in words.
 * A re-read that fails after the page has loaded takes the page's numbers away with it, so no change is
 * ever made from numbers the house may no longer hold.
 */
export type KoinFamilyState = ReturnType<typeof useKoinFamily>;

export function useKoinFamily() {
  const [family, setFamily] = useState<KoinFamily | null>(null);
  const [problem, setProblem] = useState('');
  const live = useRef(true);
  const reads = useRef(0);
  const loaded = useRef(false);
  const reload = useCallback(async () => {
    const mine = ++reads.current;
    try {
      const value = await readKoinFamily();
      // An older read never writes over a newer one.
      if (live.current && mine === reads.current) { loaded.current = true; setFamily(value); setProblem(''); }
    } catch (error) {
      if (!live.current || mine !== reads.current) return;
      const words = error instanceof Error && error.message ? error.message : `${word('houseName')} did not answer.`;
      if (loaded.current) setFamily(null);
      setProblem(loaded.current ? `${words} This page could not read the newest ${word('coin')}, so it stopped. Go back and open it again.` : words);
    }
  }, []);
  useEffect(() => { live.current = true; void reload(); return () => { live.current = false; }; }, [reload]);
  return { family, problem, reload, setFamily };
}
