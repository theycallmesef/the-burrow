import { useEffect, useRef, useState } from 'react';
import {
  api,
  type ActivityPerson,
  type FamilyPerson,
  type Letter,
  type OutboxLetter,
  type Owl,
  type Person,
  type ProfileFields,
  type Progress,
} from '../api.ts';
import { readBalances } from '../balances.ts';
import { CoinBalance } from '../Coin.tsx';
import { Masthead, PersonGlyph, PersonTitle } from '../ui.tsx';
import { word, Word, wordBare, wordInSentence } from '../skin.ts';
import { Icon } from '../icons.tsx';
import { fillWords } from '../../../shared/wall-settings.ts';
import { useTypeFit, type TypeStep } from '../wall/home/fit.ts';
import { ProfileEdit } from './ProfileEdit.tsx';
import { back } from '../navigation.ts';
import { familyLine, formatBirthday, studiedLine } from './Family.tsx';
import { LayeredLetter, letterLayers, positionedTextReadingOrder, postDay, voiceLength } from './Owlery.tsx';

/** The name at the head of the page, the everyday type first (app.css `.wordmark`): the letters close up, then the type steps down. */
const PROFILE_NAME_STEPS: readonly TypeStep[] = [
  { size: 22, tracking: .18 },
  { size: 22, tracking: .1 },
  { size: 20, tracking: .08 },
  { size: 18, tracking: .06 },
  { size: 18, tracking: .02 },
  { size: 17, tracking: 0 },
  { size: 16, tracking: 0 },
];

function ProfileName({ name }: { name: string }) {
  const mark = useRef<HTMLSpanElement>(null);
  useTypeFit(mark, PROFILE_NAME_STEPS, name);
  return <span ref={mark} className="pf-name">{name}</span>;
}

export type ProfileLetter = {
  direction: 'from' | 'to';
  letter: Letter | OutboxLetter;
};

export function lettersBetween(
  viewerId: string,
  personId: string,
  received: readonly Letter[],
  sent: readonly OutboxLetter[],
): ProfileLetter[] {
  if (viewerId === personId) return [];
  return [
    ...received
      .filter((letter) => letter.sender === personId && letter.audience === viewerId)
      .map((letter) => ({ direction: 'from' as const, letter })),
    ...sent
      .filter((letter) => letter.sender === viewerId && letter.audience === personId)
      .map((letter) => ({ direction: 'to' as const, letter })),
  ].sort(
    (a, b) =>
      new Date(b.letter.sent_at).getTime() - new Date(a.letter.sent_at).getTime(),
  );
}

type ProfileData = {
  person: FamilyPerson;
  people: FamilyPerson[];
  progress: Progress | null;
  owl: Owl | null;
  letters: ProfileLetter[];
  activity: ActivityPerson | null;
  /** Null when they have none, or the viewer may not see it. */
  balance: number | null;
};

export function canSeeProfileActivity(
  viewer: Pick<Person, 'id' | 'role'>,
  personId: string,
): boolean {
  return viewer.id === personId || viewer.role === 'admin';
}

/** A parent edits anyone's profile, a child their own; a guest none. */
export function canEditProfile(viewer: Pick<Person, 'id' | 'role'>, personId: string): boolean {
  return viewer.role === 'admin' || (viewer.role === 'member' && viewer.id === personId);
}

export function Profile({
  me,
  slug,
  justAdded,
  go,
  onSelfSaved,
  onArchived,
}: {
  me: Person;
  slug: string;
  /** They were added a moment ago, on the family page: say so. */
  justAdded: boolean;
  go: (path: string) => void;
  /** The viewer changed their own profile, which the shell shows too. */
  onSelfSaved: () => void;
  /** This person was archived: leave for the family page, which says so. */
  onArchived: (name: string) => void;
}) {
  const [data, setData] = useState<ProfileData | null>(null);
  const [missing, setMissing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  /** What just happened to them, said once above their profile. */
  const [done, setDone] = useState<'profileAdded' | 'profileSaved' | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    setData(null);
    setMissing(false);
    setNotice(null);
    setEditing(false);
    setDone(justAdded ? 'profileAdded' : null);

    api.people()
      .then(async (people) => {
        const person = people.find((candidate) => candidate.slug === slug);
        if (!person) {
          if (current) setMissing(true);
          return;
        }
        const activityResult = !canSeeProfileActivity(me, person.id)
          ? Promise.resolve(null)
          : me.role === 'admin'
            ? api.adminActivityOverview().then(
                (overview) =>
                  overview.people.find((row) => row.user_id === person.id) ?? null,
              )
            : api.myActivity();
        const [progress, owlResult, chestResult, outboxResult, activity, balances] =
          await Promise.all([
            api.progress(),
            api.owls(),
            person.id === me.id ? Promise.resolve({ letters: [] as Letter[] }) : api.chest(person.id),
            person.id === me.id
              ? Promise.resolve({ letters: [] as OutboxLetter[] })
              : api.outbox(person.id),
            activityResult,
            readBalances(me).catch(() => new Map<string, number>()), // The page opens without it.
          ]);
        if (!current) return;
        setData({
          person,
          people,
          progress: progress.find((row) => row.id === person.id) ?? null,
          owl: owlResult.owls.find((owl) => owl.user_id === person.id) ?? null,
          letters: lettersBetween(me.id, person.id, chestResult.letters, outboxResult.letters),
          activity,
          balance: balances.get(person.id) ?? null,
        });
      })
      .catch((error: unknown) => {
        if (current) {
          setNotice(error instanceof Error ? error.message : word('profileOpenFailed'));
        }
      });

    return () => {
      current = false;
    };
  }, [me.id, me.role, slug]);

  useEffect(() => {
    if (data || missing) headingRef.current?.focus();
  }, [data, missing, editing]);

  function landed(fields: ProfileFields | null) {
    setEditing(false);
    if (!fields || !data) return;
    const person = { ...data.person, ...fields };
    setData({ ...data, person, people: data.people.map((row) => (row.id === person.id ? person : row)) });
    setDone('profileSaved');
    if (person.id === me.id) onSelfSaved();
  }

  if (missing) {
    return (
      <main className="touch fc-profile">
        <h1 className="pvisually-hidden" ref={headingRef} tabIndex={-1}>{word('profileNotFound')}</h1>
        <Masthead title={word('familyPageTitle')} />
        <div className="fc-ground-actions">
          <button className="pf-ground-btn" type="button" onClick={() => back('/family', go)}>{word('profileBack')}</button>
        </div>
        <p className="fc-ground-note">{fillWords(word('profileNobody'), { houseName: wordInSentence('houseName') })}</p>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="touch fc-profile">
        <h1 className="pvisually-hidden" tabIndex={-1}>{word('profileOpening')}</h1>
        <Masthead title={word('familyPageTitle')} />
        {notice ? <p className="fc-ground-note" aria-live="polite">{notice}</p> : null}
      </main>
    );
  }

  const { person, people, progress, owl, letters, activity, balance } = data;

  const heading = fillWords(word('profileHeading'), { name: person.name });
  const head = (
    <>
      <h1 className="pvisually-hidden" ref={headingRef} tabIndex={-1}>{heading}</h1>
      <Masthead title={<ProfileName name={person.name} />} sub={familyLine(person, people)} />
    </>
  );

  if (editing) {
    return (
      <main className="touch fc-profile" aria-label={heading}>
        {head}
        <div className="fc-profile-stack">
          <ProfileEdit person={person} own={person.id === me.id} byParent={me.role === 'admin'} onDone={landed} onArchived={() => onArchived(person.name)} />
        </div>
      </main>
    );
  }

  return (
    <main className="touch fc-profile" aria-label={heading}>
      {head}
      <div className="fc-ground-actions">
        <button className="pf-ground-btn" type="button" onClick={() => back('/family', go)}>{word('profileBack')}</button>
        {canEditProfile(me, person.id) ? (
          <button
            className="pf-ground-btn"
            type="button"
            data-edit=""
            aria-label={fillWords(word('profileEditLabel'), { name: person.name })}
            onClick={() => { setDone(null); setEditing(true); }}
          >
            <Icon name="edit" />{word('profileEdit')}
          </button>
        ) : null}
      </div>
      {done ? <p className="pf-notice" role="status"><Icon name="check" /><span>{fillWords(word(done), { name: person.name })}</span></p> : null}

      <div className="fc-profile-stack">
        <section className="card fc-profile-card" aria-labelledby="fc-facts">
          <div className="fc-profile-glyph"><PersonGlyph glyph={person.glyph} /></div>
          <PersonTitle title={person.title} />
          {person.blurb ? <p className="pf-blurb">{person.blurb}</p> : null}
          <h2 id="fc-facts">{word('profileFacts')}</h2>
          <dl className="fc-facts">
            <div><dt>{word('profileBirthday')}</dt><dd>{formatBirthday(person.birthday)}</dd></div>
            <div><dt>{word('profileJoined')}</dt><dd>{formatJoined(person.created_at)}</dd></div>
            {balance === null ? null : <div><dt>{Word('coin')}</dt><dd><CoinBalance balance={balance} named /></dd></div>}
          </dl>
          {owl ? <p className="fc-owl-line">{fillWords(word('profileOwlLine'), { owl: word('owl'), name: owl.name })}</p> : null}
        </section>

        <section className="card fc-profile-card" aria-labelledby="fc-memory">
          <h2 id="fc-memory">{word('profileMemorisation')}</h2>
          <dl className="fc-facts">
            <div><dt>{word('profileVersesKnown')}</dt><dd>{progress?.mastered ?? '—'}</dd></div>
            <div><dt>{word('profileDueToday')}</dt><dd>{progress?.due ?? '—'}</dd></div>
            <div>
              <dt>{word('profileStudiedToday')}</dt>
              <dd>{progress ? studiedLine(progress.studied_today) : '—'}</dd>
            </div>
          </dl>
        </section>

        {activity ? <ProfileActivity activity={activity} /> : null}

        {person.id !== me.id ? (
          <section className="card fc-profile-card" aria-labelledby="fc-letters">
            <h2 id="fc-letters">{fillWords(word('profileLettersBetween'), { Letters: Word('letters') })}</h2>
            {letters.length > 0 ? (
              <div className="fc-letters">
                {letters.map(({ direction, letter }) => (
                  <article className="fc-letter" key={letter.id}>
                    <div className="fc-letter-route">
                      {fillWords(word(direction === 'from' ? 'profileLetterFrom' : 'profileLetterTo'), { name: person.name })}
                      {' · '}
                      {postDay(letter.sent_at)}
                    </div>
                    <FamilyLetterPreview
                      letter={letter}
                      from={direction === 'from' ? person.name : me.name}
                    />
                    {letter.voice ? (
                      <audio
                        className="fc-letter-voice"
                        controls
                        preload="none"
                        aria-label={`${direction === 'from' ? person.name : 'Your'} voice · ${voiceLength(letter.voice.seconds)}`}
                        src={`/api/media/${letter.voice.media_id}`}
                      />
                    ) : null}
                  </article>
                ))}
              </div>
            ) : (
              <p className="fc-empty">—</p>
            )}
          </section>
        ) : null}
      </div>
    </main>
  );
}

export function FamilyLetterPreview({ letter, from }: { letter: Letter | OutboxLetter; from: string }) {
  const layers = letterLayers(letter);
  const objects = letter.objects?.objects ?? [];
  const positionedTexts = positionedTextReadingOrder(objects);
  const texts = positionedTexts.length ? positionedTexts.map((object) => object.text)
    : layers.text ? [layers.text] : [];
  const stamps = [...layers.stamps, ...objects.filter((object) => object.type === 'stamp')];
  const hasDrawing = layers.inkLines.length > 0;
  if (!hasDrawing && texts.length === 0 && stamps.length === 0) return null;
  return (
    <div className="fc-letter-preview">
      {hasDrawing ? (
        <div className="fc-letter-art">
          <LayeredLetter letter={letter} from={from} className="fc-letter-body" />
        </div>
      ) : null}
      {texts.length > 0 || stamps.length > 0 ? (
        <div className="fc-letter-copy">
          {texts.map((text, index) => <p key={index}>{text}</p>)}
          {stamps.length > 0 ? (
            <div className="fc-letter-stamps" aria-hidden="true">
              {stamps.map((stamp, index) => <span key={index}>{stamp.g}</span>)}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** This week's activity as the profile lists it, one line per kind of work done, in the skin's words. */
export function weekLines(week: ActivityPerson['weeks'][number] | undefined): string[] {
  if (!week) return [];
  return [
    week.reviews ? `${week.reviews} memory ${week.reviews === 1 ? 'card' : 'cards'} this week` : null,
    week.letters ? `${week.letters} ${week.letters === 1 ? word('letter') : word('letters')} sent this week` : null,
    week.map ? `${week.map} ${wordBare('theMapShort')} ${week.map === 1 ? 'change' : 'changes'} this week` : null,
    week.other ? `${week.other} other ${wordBare('houseName')} ${week.other === 1 ? 'change' : 'changes'} this week` : null,
  ].filter((line): line is string => line !== null);
}

export function ProfileActivity({ activity }: { activity: ActivityPerson }) {
  const lines = weekLines(activity.weeks.at(-1));

  return (
    <section className="card fc-profile-card fc-activity" aria-labelledby="fc-activity">
      <h2 id="fc-activity" className="sentence-heading">{word('profileActivity')}</h2>
      {lines.length ? <ul className="fc-activity-list">{lines.map((line) => <li key={line}>{line}</li>)}</ul> : (
        <p className="fc-empty">{word('profileActivityNone')}</p>
      )}
    </section>
  );
}

export function formatJoined(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}
