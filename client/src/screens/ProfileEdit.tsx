/**
 * A person's profile, being edited by a parent (#198; approved mockup design/mockups/family-profiles.html, #196):
 * name, avatar, title, birthday and a few words. It saves through the Keeper's Desk people edit; account fields
 * (password, PIN, role, keeper scopes) stay on the Desk.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { TITLE_MAX, titleProblem } from '../../../shared/glyph.ts';
import { fillWords } from '../../../shared/wall-settings.ts';
import { api, ApiError, type FamilyPerson } from '../api.ts';
import { AvatarPicker } from '../AvatarPicker.tsx';
import { editedField, shownFields, type FieldEdits } from '../draft.ts';
import { word } from '../skin.ts';

export type ProfileFields = Pick<FamilyPerson, 'name' | 'glyph' | 'title' | 'birthday' | 'blurb'>;
type Form = { name: string; glyph: string; title: string; birthday: string; blurb: string };
type Checked = 'name' | 'title' | 'birthday';

const formOf = (person: ProfileFields): Form => ({
  name: person.name,
  glyph: person.glyph,
  title: person.title ?? '',
  birthday: person.birthday ?? '',
  blurb: person.blurb ?? '',
});

/** Only what was changed goes out, so a field somebody else saved meanwhile is not put back. */
function patchOf(changes: Partial<Form>): Partial<ProfileFields> {
  const { name, glyph, title, birthday, blurb } = changes;
  return {
    ...(name === undefined ? {} : { name: name.trim() }),
    ...(glyph === undefined ? {} : { glyph }),
    ...(title === undefined ? {} : { title: title.trim() || null }),
    ...(birthday === undefined ? {} : { birthday: birthday || null }),
    ...(blurb === undefined ? {} : { blurb: blurb.trim() || null }),
  };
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
  const [busy, setBusy] = useState<number | null>(null);
  // How often Save was held back by a mistake: each time, once it is drawn, the first one takes the focus and is read out.
  const [held, setHeld] = useState(0);
  const formBox = useRef<HTMLFormElement>(null);
  useEffect(() => { if (held) formBox.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [held]);
  const saving = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const form = shownFields(edits, formOf(person));
  const wrong: Record<Checked, string | null> = {
    name: form.name.trim() ? null : word('profileNameNeeded'),
    title: titleProblem(form.title) ? fillWords(word('profileTitleLong'), { n: TITLE_MAX }) : null,
    birthday: badDate ? word('profileBirthdayBad') : null,
  };
  const error = (key: Checked) => (said.includes(key) ? wrong[key] : null);
  const say = (key: Checked) => setSaid((now) => (now.includes(key) ? now : [...now, key]));

  function change<K extends keyof Form>(key: K, value: Form[K]) {
    if (saving.current) return;
    setSaid((now) => now.filter((one) => one !== key));
    setEdits((now) => editedField(now, key, value));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    setFailure(null);
    setSaid(['name', 'title', 'birthday']);
    // Asks the fields the browser judges (the date, the picker's emoji); each says its own mistake.
    const accepted = event.currentTarget.checkValidity();
    if (!accepted || wrong.name || wrong.title) {
      setHeld((times) => times + 1);
      return;
    }
    if (!edits) { onDone(null); return; }
    saving.current = true;
    setBusy(button.current?.offsetWidth ?? 0);
    try {
      const { name, glyph, title, birthday, blurb } = await api.adminUpdatePerson(person.id, patchOf(edits.value));
      if (live.current) onDone({ name, glyph, title, birthday, blurb });
    } catch (problem) {
      saving.current = false;
      if (!live.current) return;
      setBusy(null);
      setFailure(problem instanceof ApiError && problem.status >= 400 && problem.status < 500
        ? fillWords(word('profileSaveRefused'), { reason: problem.message.replace(/\.$/, '') })
        : word('profileSaveFailed'));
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
      <div className="pf-fields">
        <Field id={`${id}-name`} label={word('profileName')} error={error('name')}>
          {(aria) => (
            <textarea
              {...aria}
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
      <div className="pf-save">
        <button ref={button} className="btn" type="submit" aria-disabled={busy !== null || undefined} style={busy ? { minWidth: busy } : undefined}>
          {word(busy === null ? 'profileSave' : 'profileSaving')}
        </button>
        <button
          className="btn btn-quiet"
          type="button"
          data-cancel=""
          aria-disabled={busy !== null || undefined}
          onClick={() => { if (!saving.current) onDone(null); }}
        >
          {word('profileCancel')}
        </button>
      </div>
    </form>
  );
}
