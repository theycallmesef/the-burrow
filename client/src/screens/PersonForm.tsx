/**
 * What the forms about a person share (approved mockup design/mockups/family-profiles.html, #196): the profile fields,
 * when a mistake is said, and the Save button. Used by ProfileEdit.tsx (#198) and AddPerson.tsx (#200);
 * the Keeper's Desk (Admin.tsx) takes its "n left" hint and the warning for a value over its limit.
 */
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { titleProblem } from '../../../shared/glyph.ts';
import { charsLeft, LIMITS, tooLong, type LimitedField, type OverLimitField } from '../../../shared/limits.ts';
import { fillWords } from '../../../shared/wall-settings.ts';
import { ApiError, type ProfileFields } from '../api.ts';
import { AvatarPicker } from '../AvatarPicker.tsx';
import { word, type SkinKey } from '../skin.ts';
import { refitOnWidth } from '../wall/home/fit.ts';

export type { ProfileFields };
/** The profile fields as typed: an empty one is an empty text. */
export type ProfileForm = { name: string; glyph: string; title: string; birthday: string; blurb: string };
/** The profile fields that can hold a mistake of their own; the avatar picker says its own. */
export type CheckedField = 'name' | 'title' | 'birthday' | 'blurb';

/** The profile fields as they are kept: trimmed, and nothing for an empty one. */
export const fieldsOf = (form: ProfileForm): ProfileFields => ({
  name: form.name.trim(),
  glyph: form.glyph,
  title: form.title.trim() || null,
  birthday: form.birthday || null,
  blurb: form.blurb.trim() || null,
});

/** "3 left", once an input is close to its limit. */
export function leftHint(field: LimitedField, value: string): string | undefined {
  const left = charsLeft(field, value);
  return left === null ? undefined : fillWords(word('profileCharsLeft'), { n: left });
}

/** "Name is longer than 40: shorten it", for a value kept from before the limits. */
export const overWarning = (field: OverLimitField) =>
  fillWords(word(field === 'name' ? 'deskNameOver' : 'deskBlurbOver'), { n: LIMITS[field] });

const tooLongMessage = (field: LimitedField) => fillWords(word('profileTitleLong'), { n: LIMITS[field] });

/**
 * What is wrong with the profile fields. `badDate` is the browser's own verdict: a half-typed date reads as empty.
 * `stored` is what an edit began from: what is there from before the limits may stay as it is.
 */
export function profileMistakes(form: ProfileForm, badDate: boolean, stored?: ProfileForm): Record<CheckedField, string | null> {
  const changed = (field: 'name' | 'title' | 'blurb') => form[field].trim() !== stored?.[field].trim();
  const lengthMistake = (field: OverLimitField) => (changed(field) && tooLong(field, form[field]) ? tooLongMessage(field) : null);
  return {
    name: form.name.trim() ? lengthMistake('name') : word('profileNameNeeded'),
    title: changed('title') && titleProblem(form.title) ? tooLongMessage('title') : null,
    birthday: badDate ? word('profileBirthdayBad') : null,
    blurb: lengthMistake('blurb'),
  };
}

/** A refusal gives the server's reason, in `refused`'s words; anything else can only be tried again. */
export function whyFailed(problem: unknown, refused: SkinKey, failed: SkinKey): string {
  return problem instanceof ApiError && problem.status >= 400 && problem.status < 500
    ? fillWords(word(refused), { reason: problem.message.replace(/\.$/, '') })
    : word(failed);
}

/**
 * Asks every field the browser judges (the date, the picker's emoji); each says its own mistake. The browser's verdict on
 * `maxLength` does not count: it takes an emoji for two or more characters and never lets an old long name stay.
 */
function browserAccepts(form: HTMLFormElement): boolean {
  const refused = ([...form.elements] as HTMLInputElement[]).filter((field) => !field.validity?.tooLong && !field.checkValidity());
  return refused.length === 0;
}

/** Holding a form back while it has mistakes, and still while it saves. `K` names the fields that can be wrong. */
export function usePersonForm<K extends string>(wrong: Readonly<Record<K, string | null>>) {
  // Fields whose mistake is said: once left or once Save is pressed, not while they are typed in.
  const [said, setSaid] = useState<readonly K[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  /** The Save button's width while it saves, so a shorter word does not shrink it; null when it is not saving. */
  const [savingWidth, setSavingWidth] = useState<number | null>(null);
  // How often Save was held back by a mistake: each time, once it is drawn, the first one takes the focus and is read out.
  const [held, setHeld] = useState(0);
  const formBox = useRef<HTMLFormElement>(null);
  useEffect(() => { if (held) formBox.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [held]);
  const saving = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  return {
    formBox, button, failure, savingWidth,
    isSaving: savingWidth !== null,
    error: (key: K) => (said.includes(key) ? wrong[key] : null),
    say: (key: K) => setSaid((now) => (now.includes(key) ? now : [...now, key])),
    unsay: (key: string) => setSaid((now) => now.filter((one) => one !== key)),

    /** Save was pressed: whether the form may go out. Every mistake is said, and the first takes the focus. */
    accepts(event: FormEvent<HTMLFormElement>): boolean {
      event.preventDefault();
      if (saving.current) return false;
      setFailure(null);
      setSaid(Object.keys(wrong) as K[]);
      // The date's last verdict may be old by now, so only this one counts.
      const accepted = browserAccepts(event.currentTarget);
      const mistakes = (Object.keys(wrong) as K[]).some((key) => key !== 'birthday' && wrong[key]);
      if (accepted && !mistakes) return true;
      setHeld((times) => times + 1);
      return false;
    },

    /** Send the save. `refused` answers what to say under the form, or null when it has put it on a field. */
    async send<T>(work: () => Promise<T>, landed: (answer: T) => void, refused: (problem: unknown) => string | null): Promise<void> {
      saving.current = true;
      setSavingWidth(button.current?.offsetWidth ?? 0);
      let answer: T;
      try {
        answer = await work();
      } catch (problem) {
        saving.current = false;
        if (!live.current) return;
        setSavingWidth(null);
        const why = refused(problem);
        setFailure(why);
        // The fields let go of the focus while they were held: it goes to the mistake, or to where trying again is.
        if (why === null) setHeld((times) => times + 1); else button.current?.focus();
        return;
      }
      if (live.current) landed(answer);
    },

    /** Leave the form, unless it is saving. */
    leave(close: () => void) { if (!saving.current) close(); },
  };
}

/** A name and a title are one line each: a pasted line break becomes a space. */
export const oneLine = (text: string) => text.replace(/[\r\n\u2028\u2029]+/g, ' ');

export type FieldAria = { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string };

export function Field({ id, label, hint, error, children }: {
  id: string;
  label: string;
  hint?: string;
  error?: string | null;
  children: (aria: FieldAria) => ReactNode;
}) {
  const described = [hint ? `${id}-hint` : null, error ? `${id}-err` : null].filter(Boolean).join(' ');
  return (
    <div className="pf-field">
      <label id={`${id}-label`} htmlFor={id}>{label}</label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': described || undefined })}
      {hint ? <p className="pf-hint" id={`${id}-hint`}>{hint}</p> : null}
      {error ? <p className="pf-err" id={`${id}-err`}>{error}</p> : null}
    </div>
  );
}

function enterSaves(event: KeyboardEvent<HTMLTextAreaElement>) {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  // An Enter that only confirms a composed character: Safari says so with key code 229 alone.
  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
  event.currentTarget.form?.requestSubmit();
}

/**
 * Name, avatar, title, birthday and a few words. `afterName` sits between the name and the avatar. `childOnly` leaves a
 * child's own two, the avatar choices already showing, and says who changes the rest.
 */
export function ProfileFieldset({ id, form, error, afterName, childOnly = false, onChange, onLeave, onBadDate }: {
  id: string;
  form: ProfileForm;
  error: (key: CheckedField) => string | null;
  afterName?: ReactNode;
  childOnly?: boolean;
  onChange: <K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) => void;
  onLeave: (key: CheckedField) => void;
  onBadDate: (bad: boolean) => void;
}) {
  // A long name is whole on a phone: the box grows with it, by hand where the browser cannot (profile.css `field-sizing`).
  const nameBox = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const box = nameBox.current;
    if (!box || typeof CSS === 'undefined' || CSS.supports('field-sizing', 'content')) return;
    return refitOnWidth(box, () => {
      box.style.height = 'auto';
      // The text's height, and the borders `scrollHeight` leaves out.
      box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
    });
  }, [form.name]);
  const titleField = (
    <Field id={`${id}-title`} label={word('profileTitle')} hint={fillWords(word('profileTitleHint'), { n: LIMITS.title })} error={error('title')}>
      {(aria) => (
        <input
          {...aria}
          name="title"
          autoComplete="off"
          value={form.title}
          onChange={(event) => onChange('title', oneLine(event.currentTarget.value))}
          onBlur={() => onLeave('title')}
        />
      )}
    </Field>
  );
  if (childOnly) {
    return (
      <>
        <AvatarPicker value={form.glyph} onChange={(glyph) => onChange('glyph', glyph)} startOpen />
        {titleField}
        <p className="pf-hint pf-child-note">{word('profileChildNote')}</p>
      </>
    );
  }
  return (
    <>
      <Field id={`${id}-name`} label={word('profileName')} hint={leftHint('name', form.name)} error={error('name')}>
        {(aria) => (
          <textarea
            {...aria}
            ref={nameBox}
            className="pf-one-line"
            name="name"
            rows={1}
            required
            maxLength={LIMITS.name}
            autoComplete="off"
            value={form.name}
            onKeyDown={enterSaves}
            onChange={(event) => onChange('name', oneLine(event.currentTarget.value))}
            onBlur={() => onLeave('name')}
          />
        )}
      </Field>
      {afterName}
      <AvatarPicker value={form.glyph} onChange={(glyph) => onChange('glyph', glyph)} />
      <div className="pf-pair">
        {titleField}
        <Field id={`${id}-birthday`} label={word('profileBirthday')} error={error('birthday')}>
          {(aria) => (
            <input
              {...aria}
              name="birthday"
              type="date"
              max="9999-12-31"
              value={form.birthday}
              onChange={(event) => { onBadDate(false); onChange('birthday', event.currentTarget.value); }}
              onBlur={(event) => { onBadDate(!event.currentTarget.validity.valid); onLeave('birthday'); }}
              onInvalid={() => onBadDate(true)}
            />
          )}
        </Field>
      </div>
      <Field id={`${id}-blurb`} label={word('profileBlurb')} hint={leftHint('blurb', form.blurb)} error={error('blurb')}>
        {(aria) => (
          <textarea {...aria} name="blurb" rows={3} maxLength={LIMITS.blurb} value={form.blurb} onChange={(event) => onChange('blurb', event.currentTarget.value)} onBlur={() => onLeave('blurb')} />
        )}
      </Field>
    </>
  );
}

/** What went wrong, then Save and Cancel. */
export function SaveBar({ button, failure, savingWidth, save, saving, onCancel }: {
  button: RefObject<HTMLButtonElement | null>;
  failure: string | null;
  savingWidth: number | null;
  save: SkinKey;
  saving: SkinKey;
  onCancel: () => void;
}) {
  const isSaving = savingWidth !== null;
  return (
    <>
      {failure ? <p className="pf-err" role="alert">{failure}</p> : null}
      {/* A press here leaves the focus where it is: a field left with a mistake would say so and move the button away. */}
      <div className="pf-save" onMouseDown={(event) => event.preventDefault()}>
        <button ref={button} className="btn" type="submit" aria-disabled={isSaving || undefined} style={savingWidth ? { minWidth: savingWidth } : undefined}>
          {word(isSaving ? saving : save)}
        </button>
        <button className="btn btn-quiet" type="button" data-cancel="" aria-disabled={isSaving || undefined} onClick={onCancel}>
          {word('profileCancel')}
        </button>
      </div>
    </>
  );
}
