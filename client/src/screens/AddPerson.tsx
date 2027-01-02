/**
 * A parent adds someone to the family (#200; approved mockup design/mockups/family-profiles.html, #196): their profile,
 * parent or child, and the username and first password they sign in with. It saves through the Keeper's Desk people
 * create. A PIN and keeper scopes are set later, on the Desk.
 */
import { useId, useRef, useState, type FormEvent } from 'react';
import { canMakeAddress, cleanUsername, isUsername, NAME_TAKEN, PASSWORD_MIN, USERNAME_TAKEN } from '../../../shared/account.ts';
import { LIMITS, tooLong } from '../../../shared/limits.ts';
import { fillWords } from '../../../shared/wall-settings.ts';
import { api, ApiError, sortAfter, type AdminPerson } from '../api.ts';
import { Icon } from '../icons.tsx';
import { leftHint } from '../limits.ts';
import { word } from '../skin.ts';
import { Field, fieldsOf, ProfileFieldset, profileMistakes, SaveBar, usePersonForm, whyFailed, type CheckedField, type ProfileForm } from './PersonForm.tsx';

type AddForm = ProfileForm & { role: 'admin' | 'member'; username: string; password: string };
type AddField = CheckedField | 'username' | 'password';

const BLANK: AddForm = { name: '', role: 'member', glyph: '⭐', title: '', birthday: '', blurb: '', username: '', password: '' };

/** Creates them after everybody else in the family's order, as the Desk does: the server's own default is first. */
async function create(form: AddForm): Promise<AdminPerson> {
  const everybody = await api.adminPeople();
  return api.adminCreatePerson({
    ...fieldsOf(form),
    role: form.role,
    username: cleanUsername(form.username),
    sort: sortAfter(everybody),
    auth_kind: 'password',
    secret: form.password,
  });
}

export function AddPerson({ onAdded, onCancel }: { onAdded: (slug: string) => void; onCancel: () => void }) {
  const id = useId();
  const [form, setForm] = useState<AddForm>(BLANK);
  const [badDate, setBadDate] = useState(false);
  const [showsPassword, setShowsPassword] = useState(false);
  // What the server found somebody else has: said on the field until it is changed.
  const [taken, setTaken] = useState<{ name?: true; username?: true }>({});
  // A field nobody has typed in yet is empty, not wrong, until Save is pressed.
  const typed = useRef(new Set<string>());

  const mistakes = profileMistakes(form, badDate);
  const wrong: Record<AddField, string | null> = {
    ...mistakes,
    name: mistakes.name
      ?? (!canMakeAddress(form.name) ? word('familyNameUnusable') : taken.name ? word('familyNameTaken') : null),
    username: !isUsername(cleanUsername(form.username)) || tooLong('username', form.username) ? word('familyUsernameBad') : taken.username ? word('familyUsernameTaken') : null,
    password: form.password.length < PASSWORD_MIN ? fillWords(word('familyPasswordShort'), { n: PASSWORD_MIN }) : null,
  };
  const { formBox, button, failure, savingWidth, isSaving, error, say, unsay, accepts, send, leave } = usePersonForm(wrong);

  function change<K extends keyof AddForm>(key: K, value: AddForm[K]) {
    typed.current.add(key);
    unsay(key);
    if (key === 'name' || key === 'username') setTaken((now) => ({ ...now, [key]: undefined }));
    setForm((now) => ({ ...now, [key]: value }));
  }
  // The date's own verdict stands with nothing typed: a half-filled date never reaches `change`.
  const left = (key: AddField) => { if (key === 'birthday' || typed.current.has(key)) say(key); };

  function refused(problem: unknown): string | null {
    const field = !(problem instanceof ApiError) ? null
      : problem.code === NAME_TAKEN ? 'name'
        : problem.code === USERNAME_TAKEN ? 'username' : null;
    if (!field) return whyFailed(problem, 'familyAddRefused', 'familyAddFailed');
    setTaken({ [field]: true });
    return null;
  }

  function save(event: FormEvent<HTMLFormElement>) {
    if (accepts(event)) void send(() => create(form), (person) => onAdded(person.slug), refused);
  }

  const role = (value: AddForm['role'], label: string) => (
    <label>
      <input className="pvisually-hidden" type="radio" name={`${id}-role`} value={value} checked={form.role === value} onChange={() => change('role', value)} />
      <Icon name="check" />{label}
    </label>
  );

  return (
    <form ref={formBox} className="card pf-form" noValidate aria-labelledby={`${id}-heading`} onSubmit={save}>
      <h2 id={`${id}-heading`} className="sentence-heading">{word('familyAddHeading')}</h2>
      {/* Held still while it saves: what is typed then would not be in it. */}
      <div className="pf-fields" inert={isSaving}>
        <ProfileFieldset
          id={id}
          form={form}
          error={error}
          onChange={change}
          onLeave={left}
          onBadDate={setBadDate}
          afterName={
            <fieldset className="pf-role" aria-describedby={`${id}-role-hint`}>
              <legend>{word('familyRole')}</legend>
              <div className="pf-choice">
                {role('admin', word('familyRoleParent'))}
                {role('member', word('familyRoleChild'))}
              </div>
              <p className="pf-hint" id={`${id}-role-hint`}>{word('familyRoleHint')}</p>
            </fieldset>
          }
        />
        <div className="pf-sign">
          <h2>{word('familySignIn')}</h2>
          <p className="pf-hint">{word('familySignInLead')}</p>
        </div>
        <Field id={`${id}-username`} label={word('familyUsername')} hint={[fillWords(word('familyUsernameHint'), { n: LIMITS.username }), leftHint('username', form.username)].filter(Boolean).join(' ')} error={error('username')}>
          {(aria) => (
            <input
              {...aria}
              name="username"
              required
              maxLength={LIMITS.username}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={form.username}
              onChange={(event) => change('username', event.currentTarget.value)}
              onBlur={() => left('username')}
            />
          )}
        </Field>
        <Field id={`${id}-password`} label={word('familyPassword')} hint={fillWords(word('familyPasswordHint'), { n: PASSWORD_MIN })} error={error('password')}>
          {(aria) => (
            <div className="pf-password">
              <input
                {...aria}
                name="password"
                type={showsPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={form.password}
                onChange={(event) => change('password', event.currentTarget.value)}
                onBlur={() => left('password')}
              />
              <button
                className="btn btn-quiet"
                type="button"
                id={`${id}-show`}
                data-show=""
                aria-labelledby={`${id}-show ${id}-password-label`}
                onClick={() => setShowsPassword(!showsPassword)}
              >
                {word(showsPassword ? 'familyPasswordHide' : 'familyPasswordShow')}
              </button>
            </div>
          )}
        </Field>
      </div>
      <SaveBar button={button} failure={failure} savingWidth={savingWidth} save="familyAddSave" saving="familyAdding" onCancel={() => leave(onCancel)} />
    </form>
  );
}
