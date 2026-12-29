/**
 * Archiving somebody who has left the household, and bringing them back (#201; approved mockup
 * design/mockups/family-profiles.html, #196). Both are the Keeper's Desk's own disable and enable; parents only.
 */
import { Fragment, useEffect, useId, useRef, useState, type RefObject } from 'react';
import { fillWords } from '../../../shared/wall-settings.ts';
import { api, type AdminPerson, type FamilyPerson } from '../api.ts';
import { Coin } from '../Coin.tsx';
import { Icon } from '../icons.tsx';
import { word, type SkinKey } from '../skin.ts';
import { PersonGlyph, PersonTitle } from '../ui.tsx';
import { whyFailed } from './PersonForm.tsx';
import { readKoinFamily } from './wall-settings/koin/koin-client.ts';

/**
 * A button that sends one thing: it keeps its width while it works, and a second press does nothing. A refusal is said
 * with the server's reason, in `refused`'s words; anything else in `failed`'s, which ask to try again.
 */
function useSendButton(refused: SkinKey, failed: SkinKey) {
  const button = useRef<HTMLButtonElement>(null);
  const sending = useRef(false);
  const [width, setWidth] = useState<number | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  return {
    failure,
    sending,
    isSending: width !== null,
    props: { ref: button, 'aria-disabled': width !== null || undefined, style: width ? { minWidth: width } : undefined },
    async send(work: () => Promise<unknown>, landed: () => void): Promise<void> {
      if (sending.current) return;
      sending.current = true;
      setFailure(null);
      setWidth(button.current?.offsetWidth ?? 0);
      const why = await work().then(() => null, (problem: unknown) => whyFailed(problem, refused, failed));
      sending.current = false;
      setWidth(null);
      if (why === null) landed(); else setFailure(why);
    },
  };
}

/** How many asks a child has waiting, which archiving cancels; 0 until it is known. */
function useWaitingAsks(person: FamilyPerson): number {
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    if (person.role !== 'member') return;
    let current = true;
    readKoinFamily()
      .then(({ asks }) => { if (current) setWaiting(asks.waiting.filter((ask) => ask.user_id === person.id).length); })
      .catch(() => {}); // The confirmation then says nothing of asks; archiving still returns their coin.
    return () => { current = false; };
  }, [person.id, person.role]);
  return waiting;
}

/** What archiving does to waiting asks, the coin's picture by the coin they get back. */
function HeldCoin({ asks }: { asks: number }) {
  const [before = '', ...after] = word(asks === 1 ? 'profileArchiveAsksOne' : 'profileArchiveAsks').split('{coin}');
  const said = (words: string) => fillWords(words, { n: asks });
  return <>{said(before)}{after.map((words, i) => <Fragment key={i}><Coin>{word('coin')}</Coin>{said(words)}</Fragment>)}</>;
}

/** The foot of a parent's edit form: Archive, or why there is none on their own. The confirmation is ArchiveDialog. */
export function ArchiveFoot({ own, onAsk }: { own: boolean; onAsk: () => void }) {
  return (
    <div className="pf-foot">
      <p>{word(own ? 'profileArchiveSelf' : 'profileArchiveLead')}</p>
      {own ? null : <button className="btn btn-danger" type="button" data-archive="" onClick={onAsk}>{word('profileArchive')}</button>}
    </div>
  );
}

/** Asks before archiving. It is a native modal: opened with `showModal()`, it takes the focus on its first button, the safe one. */
export function ArchiveDialog({ person, dialog, onArchived }: {
  person: FamilyPerson;
  dialog: RefObject<HTMLDialogElement | null>;
  onArchived: () => void;
}) {
  const id = useId();
  const asks = useWaitingAsks(person);
  const { failure, sending, isSending, props, send } = useSendButton('profileArchiveRefused', 'profileArchiveFailed');
  return (
    <dialog
      ref={dialog}
      className="pf-dialog"
      aria-labelledby={`${id}-ask`}
      aria-describedby={`${id}-what`}
      onCancel={(event) => { if (sending.current) event.preventDefault(); }}
    >
      <h1 id={`${id}-ask`} className="sentence-heading">{fillWords(word('profileArchiveAsk'), { name: person.name })}</h1>
      <div id={`${id}-what`}>
        <p>{word('profileArchiveWhat')}</p>
        {asks ? <p><HeldCoin asks={asks} /></p> : null}
        <p>{fillWords(word('profileArchiveUndo'), { familyArchived: word('familyArchived') })}</p>
      </div>
      {failure ? <p className="pf-err" role="alert">{failure}</p> : null}
      <div className="pf-dialog-buttons">
        <button className="btn btn-quiet" type="button" data-keep="" aria-disabled={isSending || undefined} onClick={() => { if (!sending.current) dialog.current?.close(); }}>
          {word('profileArchiveKeep')}
        </button>
        <button {...props} className="btn btn-danger" type="button" data-archive-yes="" onClick={() => { void send(() => api.adminDisablePerson(person.id), onArchived); }}>
          {word(isSending ? 'profileArchiving' : 'profileArchive')}
        </button>
      </div>
    </dialog>
  );
}

/** Who has left the household, folded at the foot of the family page. Nothing at all while nobody has. */
export function ArchivedSection({ people, onBroughtBack }: { people: readonly AdminPerson[]; onBroughtBack: (person: AdminPerson) => void }) {
  if (people.length === 0) return null;
  return (
    <details className="card pf-archived">
      <summary><Icon name="next" /><span>{word('familyArchived')}</span><span className="pf-archived-count">{people.length}</span></summary>
      <div className="pf-archived-in">
        <p>{word('familyArchivedLead')}</p>
        <ul>{people.map((person) => <ArchivedPerson key={person.id} person={person} onBroughtBack={() => onBroughtBack(person)} />)}</ul>
      </div>
    </details>
  );
}

function ArchivedPerson({ person, onBroughtBack }: { person: AdminPerson; onBroughtBack: () => void }) {
  const { failure, isSending, props, send } = useSendButton('familyBringBackRefused', 'familyBringBackFailed');
  return (
    <li>
      <div className="pf-archived-glyph"><PersonGlyph glyph={person.glyph} /></div>
      <div className="pf-archived-who"><strong>{person.name}</strong><PersonTitle title={person.title} /></div>
      <button
        {...props}
        className="btn btn-quiet"
        type="button"
        data-back={person.id}
        aria-label={fillWords(word('familyBringBackLabel'), { name: person.name })}
        onClick={() => { void send(() => api.adminEnablePerson(person.id), onBroughtBack); }}
      >
        {word(isSending ? 'familyBringingBack' : 'familyBringBack')}
      </button>
      {failure ? <p className="pf-err" role="alert">{fillWords(failure, { name: person.name })}</p> : null}
    </li>
  );
}
