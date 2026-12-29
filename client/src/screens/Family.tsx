import { useEffect, useRef, useState } from 'react';
import {
  api,
  isRefusal,
  type AdminPerson,
  type FamilyPerson,
  type Mailbox,
  type Owl,
  type Person,
  type PrayerWeek,
  type Progress,
  type StudiedToday,
  type WellnessDay,
} from '../api.ts';
import { readBalances } from '../balances.ts';
import { CoinAmount } from '../Coin.tsx';
import { kept } from '../kept.ts';
import { Masthead, PersonGlyph, PersonTitle } from '../ui.tsx';
import { word, Word, type SkinKey } from '../skin.ts';
import { Icon } from '../icons.tsx';
import { fillWords } from '../../../shared/wall-settings.ts';
import { useTypeFit, type TypeStep } from '../wall/home/fit.ts';
import { AddPerson } from './AddPerson.tsx';
import { ArchivedSection } from './Archive.tsx';
import { owlCornerCopy, owleryWords } from './Owlery.tsx';

const CHILD_LINES: readonly SkinKey[] = [
  'familyLineChild1', 'familyLineChild2', 'familyLineChild3', 'familyLineChild4', 'familyLineChild5', 'familyLineChild6',
];

/** A card name's type, the everyday one first (app.css `.fcard h2`): the letters close up, then the type steps down. */
export const FAMILY_NAME_STEPS: readonly TypeStep[] = [
  { size: 23, tracking: .16 },
  { size: 23, tracking: .1 },
  { size: 23, tracking: .06 },
  { size: 21, tracking: .06 },
  { size: 19, tracking: .06 },
  { size: 18, tracking: .04 },
  { size: 17, tracking: .04 },
  { size: 16, tracking: .02 },
  { size: 16, tracking: 0 },
];

/** The name on a family card; however long its longest word, it stays inside the card (#172). */
export function FamilyCardName({ name }: { name: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useTypeFit(heading, FAMILY_NAME_STEPS, name);
  return <h2 ref={heading}>{name}</h2>;
}

export type FamilyMailboxState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; mailbox: Mailbox };

export type FamilySendState =
  | { kind: 'none' }
  | { kind: 'send'; label: string }
  | { kind: 'disabled'; label: string };

export function familySendState(
  meId: string,
  personId: string,
  state: FamilyMailboxState,
): FamilySendState {
  if (personId === meId) return { kind: 'none' };
  if (state.kind === 'loading') {
    return { kind: 'disabled', label: fillWords(word('familyOwleryOpening'), { TheOwlery: Word('theOwlery') }) };
  }
  if (state.kind === 'failed') {
    return { kind: 'disabled', label: fillWords(word('familyOwleryFailed'), { TheOwlery: Word('theOwlery') }) };
  }
  if (state.mailbox.owl && state.mailbox.owl_away) {
    return {
      kind: 'disabled',
      label: owleryWords('owleryFamilyAway', { name: state.mailbox.owl.name }),
    };
  }
  return { kind: 'send', label: fillWords(word('profileSendLetter'), { letter: word('letter') }) };
}

export function prayerCountWords(count: number): string {
  return `${count} ${count === 1 ? 'prayer' : 'prayers'}`;
}

export function prayersToday(week: PrayerWeek | null, personId: string): number | null {
  if (!week) return null;
  const days = week.people.find((row) => row.person === personId)?.days;
  return days?.find((entry) => entry.day === week.today)?.count ?? null;
}

export function familyLine(person: FamilyPerson, people: readonly FamilyPerson[]): string {
  if (person.role === 'admin') return word('familyLineParent');
  const rank = people.filter((candidate) => candidate.role === 'member').indexOf(person);
  return word(CHILD_LINES[rank] ?? 'familyLineChildMore');
}

/** Today's study as the family page and a profile say it. */
export function studiedLine(today: StudiedToday): string {
  const underAMinute = today.reviews > 0 && today.minutes < 1;
  return fillWords(word(underAMinute ? 'profileStudiedShort' : 'profileStudied'), {
    reviews: today.reviews,
    minutes: today.reviews === 0 ? 0 : Math.round(today.minutes),
  });
}

export function familyOwlLine(owl: Owl & { care: NonNullable<Owl['care']> }): {
  dt: string;
  dd: string;
} {
  const status = owlCornerCopy(owl.care, owl.name).status;
  // The name is the card's own heading, so the line shows the status after it (every status starts "{name} ").
  const lead = `${owl.name} `;
  return {
    dt: owl.name,
    dd: owleryWords('owleryFamilyFlown', {
      status: status.startsWith(lead) ? status.slice(lead.length) : status,
      n: owl.care.flights,
    }),
  };
}

export type WellnessBaseline = {
  status: 'learning' | 'usual' | 'harder' | 'better';
  mean: number | null;
  standardDeviation: number | null;
};

export function wellnessBaseline(
  today: number | null | undefined,
  history: readonly (number | null | undefined)[],
  higherMeans: 'harder' | 'better',
): WellnessBaseline {
  const values = history
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    .slice(0, 14);
  if (typeof today !== 'number' || !Number.isFinite(today) || values.length < 14) {
    return { status: 'learning', mean: null, standardDeviation: null };
  }

  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  const standardDeviation = Math.sqrt(variance);
  let direction: 'higher' | 'lower' | null = null;
  if (today > mean && (standardDeviation === 0 || today >= mean + standardDeviation)) {
    direction = 'higher';
  } else if (today < mean && (standardDeviation === 0 || today <= mean - standardDeviation)) {
    direction = 'lower';
  }

  const status = direction === null
    ? 'usual'
    : direction === 'higher'
      ? higherMeans
      : higherMeans === 'harder' ? 'better' : 'harder';
  return { status, mean, standardDeviation };
}

type WellnessMetric = 'sleep' | 'activity' | 'stress';
type WellnessChip = { metric: WellnessMetric; label: string; value: string; note: string };

function stressValue(stress: string | null): number | null {
  if (stress === 'restored') return -1;
  if (stress === 'normal') return 0;
  if (stress === 'stressful') return 1;
  return null;
}

function stressLabel(stress: string): string {
  if (stress === 'restored') return 'Restored';
  if (stress === 'normal') return 'Steady';
  if (stress === 'stressful') return 'More stress';
  return stress.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase());
}

function baselineNote(metric: WellnessMetric, status: WellnessBaseline['status']): string {
  if (status === 'learning') return 'learning what’s usual';
  if (status === 'usual') return 'nothing special';
  if (status === 'harder') return 'a harder day than usual';
  if (metric === 'sleep') return 'sleeping better than usual';
  if (metric === 'activity') return 'moving better than usual';
  return 'a calmer day than usual';
}

export function wellnessChips(days: readonly WellnessDay[]): {
  day: string;
  chips: WellnessChip[];
} | null {
  const ordered = [...days].sort((a, b) => b.day.localeCompare(a.day));
  const current = ordered[0];
  if (!current) return null;
  const history = ordered.slice(1);
  const chips: WellnessChip[] = [];

  if (current.sleep_score !== null) {
    const baseline = wellnessBaseline(
      current.sleep_score,
      history.map((day) => day.sleep_score),
      'better',
    );
    chips.push({
      metric: 'sleep',
      label: 'Sleep',
      value: String(current.sleep_score),
      note: baselineNote('sleep', baseline.status),
    });
  }
  if (current.activity_score !== null) {
    const baseline = wellnessBaseline(
      current.activity_score,
      history.map((day) => day.activity_score),
      'better',
    );
    chips.push({
      metric: 'activity',
      label: 'Activity',
      value: String(current.activity_score),
      note: baselineNote('activity', baseline.status),
    });
  }
  if (current.stress !== null) {
    const baseline = wellnessBaseline(
      stressValue(current.stress),
      history.map((day) => stressValue(day.stress)),
      'harder',
    );
    chips.push({
      metric: 'stress',
      label: 'Stress',
      value: stressLabel(current.stress),
      note: baselineNote('stress', baseline.status),
    });
  }

  return chips.length > 0 ? { day: current.day, chips } : null;
}

export function FamilyWellness({ name, days }: { name: string; days: readonly WellnessDay[] }) {
  const snapshot = wellnessChips(days);
  if (!snapshot) return null;
  const day = new Date(`${snapshot.day}T12:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
  });

  return (
    <section className="fc-wellness" aria-label={`${name}'s wellness for ${day}`}>
      <p className="fc-wellness-heading">Wellness · {day}</p>
      <ul className="fc-wellness-list">
        {snapshot.chips.map((chip) => (
          <li className="fc-wellness-chip" key={chip.metric}>
            <span>{chip.label}</span>
            <strong>{chip.value}</strong>
            <small>{chip.note}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The people no longer in the household. A guest who may not sign in was never in it: the Desk alone lists them. */
const archivedOf = (people: readonly AdminPerson[] | undefined): AdminPerson[] =>
  (people ?? []).filter((person) => person.disabled_at !== null && person.role !== 'guest');

/**
 * Everybody in the family, each opening their profile; a parent also adds someone here (#200) and brings back
 * whoever was archived (#201; approved mockup design/mockups/family-profiles.html, #196).
 *
 * A field we do not know is an em dash, never a guess.
 */
export function Family({
  me,
  go,
  justArchived,
  onAdded,
}: {
  me: Person;
  go: (path: string) => void;
  /** The name of whoever was archived a moment ago, on their profile: say so. */
  justArchived: string | null;
  /** Somebody was added: open their profile, which says so. */
  onAdded: (slug: string) => void;
}) {
  const [people, setPeople] = useState<FamilyPerson[]>(() => kept(() => api.people()) ?? []);
  const [progress, setProgress] = useState<Progress[]>(() => kept(() => api.progress()) ?? []);
  const [owls, setOwls] = useState<Owl[]>([]);
  /** The balances the viewer may see: a parent every kid's, a kid their own. */
  const [balances, setBalances] = useState<ReadonlyMap<string, number>>(new Map());
  const [mailboxState, setMailboxState] = useState<FamilyMailboxState>(() => {
    const box = kept(() => api.mailbox());
    return box ? { kind: 'ready', mailbox: box } : { kind: 'loading' };
  });

  const parent = me.role === 'admin';
  const [archived, setArchived] = useState<AdminPerson[]>(() => archivedOf(parent ? kept(() => api.adminPeople()) : undefined));
  /** What just happened to somebody, said once above the family. */
  const [done, setDone] = useState<{ key: 'profileArchivedDone' | 'familyBroughtBack'; name: string } | null>(
    justArchived === null ? null : { key: 'profileArchivedDone', name: justArchived },
  );

  /** Who is here, how they are doing and, for a parent, who has left. */
  function readPeople() {
    const refused = (clear: () => void) => (error: unknown) => { if (isRefusal(error)) clear(); };
    api.people().then(setPeople).catch(refused(() => setPeople([])));
    api.progress().then(setProgress).catch(refused(() => setProgress([])));
    readBalances(me).then(setBalances).catch(refused(() => setBalances(new Map())));
    if (parent) api.adminPeople().then((all) => setArchived(archivedOf(all))).catch(refused(() => setArchived([])));
  }

  function broughtBack(person: AdminPerson) {
    setArchived((now) => now.filter((one) => one.id !== person.id));
    setDone({ key: 'familyBroughtBack', name: person.name });
    readPeople();
    // Their row is gone from under the press: the page starts over at its top, where it says who is back.
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    readPeople();
    api.owls().then(({ owls }) => setOwls(owls)).catch(() => {});
    api.mailbox()
      .then((mailbox) => setMailboxState({ kind: 'ready', mailbox }))
      .catch((error: unknown) => setMailboxState((now) => (now.kind === 'ready' && !isRefusal(error) ? now : { kind: 'failed' })));
  }, []);

  const [adding, setAdding] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const tile = useRef<HTMLButtonElement>(null);
  const wasAdding = useRef(false);
  // The form opens at its top; closed again, the page is back at the tile that opened it.
  useEffect(() => {
    if (adding) {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    } else if (wasAdding.current) {
      tile.current?.focus();
    }
    wasAdding.current = adding;
  }, [adding]);

  if (adding) {
    return (
      <main className="touch fc-profile" aria-label={word('familyAdd')}>
        <h1 className="pvisually-hidden" ref={heading} tabIndex={-1}>{word('familyAdd')}</h1>
        <Masthead title={word('familyAdd')} sub={word('familyPageTitle')} />
        <div className="fc-profile-stack">
          <AddPerson onAdded={onAdded} onCancel={() => setAdding(false)} />
        </div>
      </main>
    );
  }

  const byId = new Map(progress.map((p) => [p.id, p]));

  return (
    <div className="touch wide">
      <h1 className="pvisually-hidden" ref={heading} tabIndex={-1}>{word('familyPageTitle')}</h1>
      <Masthead title={word('familyPageTitle')} sub={word('familyPageSubline')} />
      {done ? <p className="pf-notice" role="status"><Icon name="check" /><span>{fillWords(word(done.key), { name: done.name })}</span></p> : null}
      <div className="fcards">
        {people.map((p) => {
          const prog = byId.get(p.id);
          const balance = balances.get(p.id);
          const profilePath = `/family/${encodeURIComponent(p.slug)}`;
          const sendState = familySendState(me.id, p.id, mailboxState);
          const owl = owls.find((candidate) => candidate.user_id === p.id);
          const owlLine = owl?.care ? familyOwlLine({ ...owl, care: owl.care }) : null;
          return (
            <article className="fcard fc-card-hit" key={p.id}>
              <a
                className="fc-card-link"
                href={profilePath}
                aria-label={fillWords(word('familyOpenProfile'), { name: p.name })}
                onClick={(event) => {
                  event.preventDefault();
                  go(profilePath);
                }}
              />
              <div className="fc-avatar"><PersonGlyph glyph={p.glyph} /></div>
              <FamilyCardName name={p.name} />
              <PersonTitle title={p.title} />
              <p className="yr">{familyLine(p, people)}</p>
              <dl>
                <div><dt>{word('profileBirthday')}</dt><dd>{formatBirthday(p.birthday)}</dd></div>
                <div><dt>{word('profileVersesKnown')}</dt><dd>{prog ? prog.mastered : '—'}</dd></div>
                <div><dt>{word('profileDueToday')}</dt><dd>{prog ? prog.due : '—'}</dd></div>
                <div>
                  <dt>{word('profileStudiedToday')}</dt>
                  <dd>{prog ? studiedLine(prog.studied_today) : '—'}</dd>
                </div>
                {balance === undefined ? null : <div><dt>{Word('coin')}</dt><dd><CoinAmount amount={balance} nameless /></dd></div>}
                {owlLine ? (
                  <div className="fc-owl-row">
                    <dt>{owlLine.dt.replace(/(\S)\(/g, '$1 (')}</dt>
                    <dd>{owlLine.dd}</dd>
                  </div>
                ) : null}
              </dl>
              <FamilyWellness name={p.name} days={p.wellness ?? []} />
              {sendState.kind === 'disabled' ? (
                  <button className="fc-send fc-waiting" type="button" disabled>
                    {sendState.label}
                  </button>
              ) : sendState.kind === 'send' ? (
                  <button
                    className="fc-send"
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      go(`/owlery?to=${encodeURIComponent(p.id)}`);
                    }}
                  >
                    {sendState.label}
                  </button>
              ) : null}
            </article>
          );
        })}
        {parent ? (
          <button ref={tile} className="pf-add" type="button" data-add="" onClick={() => { setDone(null); setAdding(true); }}>
            <span className="pf-plus"><Icon name="add" /></span>
            <span className="pf-add-name">{word('familyAdd')}</span>
            <span className="pf-add-sub">{word('familyAddSub')}</span>
          </button>
        ) : null}
      </div>
      <ArchivedSection people={archived} onBroughtBack={broughtBack} />
    </div>
  );
}

export function formatBirthday(b: string | null | undefined): string {
  if (!b) return '—';
  const d = new Date(`${b}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
}
