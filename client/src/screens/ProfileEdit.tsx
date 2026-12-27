/**
 * A person's profile, being edited by a parent (#198; approved mockup design/mockups/family-profiles.html, #196):
 * name, avatar, title, birthday and a few words. It saves through the Keeper's Desk people edit; account fields
 * (password, PIN, role, keeper scopes) stay on the Desk.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { TITLE_MAX, titleProblem } from '../../../shared/glyph.ts';
import { fillWords } from '../../../shared/wall-settings.ts';
import { api, ApiError, type FamilyPerson } from '../api.ts';
import { AvatarPicker } from '../AvatarPicker.tsx';
import { editedField, shownFields, type FieldEdits } from '../draft.ts';
import { word } from '../skin.ts';
import { refitOnWidth } from '../wall/home/fit.ts';

export type ProfileFields = Pick<FamilyPerson, 'name' | 'glyph' | 'title' | 'birthday' | 'blurb'>;
type Form = { name: string; glyph: string; title: string; birthday: string; blurb: string };
const CHECKED = ['name', 'title', 'birthday'] as const;
type Checked = (typeof CHECKED)[number];

const formOf = (person: ProfileFields): Form => ({
  name: person.name,
  glyph: person.glyph,
  title: person.title ?? '',
  birthday: person.birthday ?? '',
  blurb: person.blurb ?? '',
});

/** Only what now differs goes out, so a field somebody else saved meanwhile is not put back. */
function patchOf(form: Form, person: ProfileFields): Partial<ProfileFields> {
  const next: ProfileFields = {
    name: form.name.trim(),
    glyph: form.glyph,
    title: form.title.trim() || null,
    birthday: form.birthday || null,
    blurb: form.blurb.trim() || null,
  };
  return Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== (person[key as keyof ProfileFields] ?? null)));
}

/** A refusal gives the server's reason; anything else can only be tried again. */
function whyNotSaved(problem: unknown): string {
  const refused = problem instanceof ApiError && problem.status >= 400 && problem.status < 500;
  return refused
    ? fillWords(word('profileSaveRefused'), { reason: problem.message.replace(/\.$/, '') })
    : word('profileSaveFailed');
}

/** A name and a title are one line each: a pasted line break becomes a space. */
const oneLine = (text: string) => text.replace(/[\r\n\u2028\u2029]+/g, ' ');

function Field({ id, label, hint, error, children }: {
  id: string;
  label: string;
  hint?: string;
  error?: string | null;
  children: (aria: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode;
}) {
  const described = [hint ? `${id}-hint` : null, error ? `${id}-err` : null].filter(Boolean).join(' ');
  return (
    <div className="pf-field">
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': described || undefined })}
      {hint ? <p className="pf-hint" id={`${id}-hint`}>{hint}</p> : null}
      {error ? <p className="pf-err" id={`${id}-err`}>{error}</p> : null}
    </div>
  );
}

export function ProfileEdit({ person, own, onDone }: {
  person: FamilyPerson;
  own: boolean;
  /** Closed: with the profile as saved, or null when nothing was. */
  onDone: (saved: ProfileFields | null) => void;
}) {
  const id = useId();
  const [edits, setEdits] = useState<FieldEdits<Form>>(null);
  // Fields whose mistake is said: once left or once Save is pressed, not while they are typed in.
  const [said, setSaid] = useState<readonly Checked[]>([]);
  // The browser's own verdict: a half-typed date reads as empty, so only the field knows.
  const [badDate, setBadDate] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  /** The Save button's width while it saves, so a shorter word does not shrink it; null when it is not saving. */
  const [savingWidth, setSavingWidth] = useState<number | null>(null);
  const isSaving = savingWidth !== null;
  // How often Save was held back by a mistake: each time, once it is drawn, the first one takes the focus and is read out.
  const [held, setHeld] = useState(0);
  const formBox = useRef<HTMLFormElement>(null);
  useEffect(() => { if (held) formBox.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [held]);
  const saving = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const form = shownFields(edits, formOf(person));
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
  const wrong: Record<Checked, string | null> = {
    name: form.name.trim() ? null : word('profileNameNeeded'),
    title: titleProblem(form.title) ? fillWords(word('profileTitleLong'), { n: TITLE_MAX }) : null,
    birthday: badDate ? word('profileBirthdayBad') : null,
  };
  const error = (key: Checked) => (said.includes(key) ? wrong[key] : null);
  const say = (key: Checked) => setSaid((now) => (now.includes(key) ? now : [...now, key]));

  function change<K extends keyof Form>(key: K, value: Form[K]) {
    setSaid((now) => now.filter((one) => one !== key));
    setEdits((now) => editedField(now, key, value));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    setFailure(null);
    setSaid(CHECKED);
    // Asks the fields the browser judges (the date, the picker's emoji); each says its own mistake.
    const accepted = event.currentTarget.checkValidity();
    if (!accepted || wrong.name || wrong.title) {
      setHeld((times) => times + 1);
      return;
    }
    const patch = patchOf(form, person);
    if (Object.keys(patch).length === 0) { onDone(null); return; }
    saving.current = true;
    setSavingWidth(button.current?.offsetWidth ?? 0);
    try {
      const { name, glyph, title, birthday, blurb } = await api.adminUpdatePerson(person.id, patch);
      if (live.current) onDone({ name, glyph, title, birthday, blurb });
    } catch (problem) {
      saving.current = false;
      if (!live.current) return;
      setSavingWidth(null);
      // The fields let go of the focus while they were held; the button is where trying again is.
      button.current?.focus();
      setFailure(whyNotSaved(problem));
    }
  }

  function enterSaves(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    // An Enter that only confirms a composed character: Safari says so with key code 229 alone.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.currentTarget.form?.requestSubmit();
  }

  return (
    <form ref={formBox} className="card pf-form" noValidate aria-labelledby={`${id}-heading`} onSubmit={save}>
      <h2 id={`${id}-heading`} className="sentence-heading">{word(own ? 'profileEditOwnHeading' : 'profileEditHeading')}</h2>
      {/* Held still while it saves: what is typed then would be in neither this save nor the next. */}
      <div className="pf-fields" inert={isSaving}>
        <Field id={`${id}-name`} label={word('profileName')} error={error('name')}>
          {(aria) => (
            <textarea
              {...aria}
              ref={nameBox}
              className="pf-one-line"
              name="name"
              rows={1}
              required
              autoComplete="off"
              value={form.name}
              onKeyDown={enterSaves}
              onChange={(event) => change('name', oneLine(event.currentTarget.value))}
              onBlur={() => say('name')}
            />
          )}
        </Field>
        <AvatarPicker value={form.glyph} onChange={(glyph) => change('glyph', glyph)} />
        <div className="pf-pair">
          <Field id={`${id}-title`} label={word('profileTitle')} hint={fillWords(word('profileTitleHint'), { n: TITLE_MAX })} error={error('title')}>
            {(aria) => (
              <input
                {...aria}
                name="title"
                autoComplete="off"
                value={form.title}
                onChange={(event) => change('title', oneLine(event.currentTarget.value))}
                onBlur={() => say('title')}
              />
            )}
          </Field>
          <Field id={`${id}-birthday`} label={word('profileBirthday')} error={error('birthday')}>
            {(aria) => (
              <input
                {...aria}
                name="birthday"
                type="date"
                max="9999-12-31"
                value={form.birthday}
                onChange={(event) => { setBadDate(false); change('birthday', event.currentTarget.value); }}
                onBlur={(event) => { setBadDate(!event.currentTarget.validity.valid); say('birthday'); }}
                onInvalid={() => setBadDate(true)}
              />
            )}
          </Field>
        </div>
        <Field id={`${id}-blurb`} label={word('profileBlurb')}>
          {(aria) => (
            <textarea {...aria} name="blurb" rows={3} value={form.blurb} onChange={(event) => change('blurb', event.currentTarget.value)} />
          )}
        </Field>
      </div>
      {failure ? <p className="pf-err" role="alert">{failure}</p> : null}
      {/* A press here leaves the focus where it is: a field left with a mistake would say so and move the button away. */}
      <div className="pf-save" onMouseDown={(event) => event.preventDefault()}>
        <button ref={button} className="btn" type="submit" aria-disabled={isSaving || undefined} style={savingWidth ? { minWidth: savingWidth } : undefined}>
          {word(isSaving ? 'profileSaving' : 'profileSave')}
        </button>
        <button
          className="btn btn-quiet"
          type="button"
          data-cancel=""
          aria-disabled={isSaving || undefined}
          onClick={() => { if (!saving.current) onDone(null); }}
        >
          {word('profileCancel')}
        </button>
      </div>
    </form>
  );
}
