/**
 * A person's profile, being edited (approved mockup design/mockups/family-profiles.html, #196). A parent edits name,
 * avatar, title, birthday and a few words, through the Keeper's Desk people edit (#198); a child edits their own avatar
 * and title, through their own route (#199). Account fields (password, PIN, role, keeper scopes) stay on the Desk.
 * At its foot a parent archives them (#201, Archive.tsx).
 */
import { useId, useRef, useState, type FormEvent } from 'react';
import { PROFILE_FIELDS_BY_ROLE } from '../../../shared/profile.ts';
import { api, type FamilyPerson } from '../api.ts';
import { editedField, shownFields, type FieldEdits } from '../draft.ts';
import { word } from '../skin.ts';
import { ArchiveDialog, ArchiveFoot } from './Archive.tsx';
import { fieldsOf, ProfileFieldset, profileMistakes, SaveBar, usePersonForm, whyFailed, type ProfileFields, type ProfileForm } from './PersonForm.tsx';

const formOf = (person: ProfileFields): ProfileForm => ({
  name: person.name,
  glyph: person.glyph,
  title: person.title ?? '',
  birthday: person.birthday ?? '',
  blurb: person.blurb ?? '',
});

/** Of the fields the editor may change, only what now differs goes out: a field somebody else saved meanwhile is not put back. */
function patchOf(form: ProfileForm, person: ProfileFields, fields: readonly (keyof ProfileFields)[]): Partial<ProfileFields> {
  const next = fieldsOf(form);
  return Object.fromEntries(fields.filter((key) => next[key] !== (person[key] ?? null)).map((key) => [key, next[key]]));
}

export function ProfileEdit({ person, own, byParent, onDone, onArchived }: {
  person: FamilyPerson;
  own: boolean;
  /** A parent is editing: every field. Otherwise a child is, on their own profile. */
  byParent: boolean;
  /** Closed: with the profile as saved, or null when nothing was. */
  onDone: (saved: ProfileFields | null) => void;
  /** They were archived, and have no profile to go back to. */
  onArchived: () => void;
}) {
  const id = useId();
  const asking = useRef<HTMLDialogElement>(null);
  const [edits, setEdits] = useState<FieldEdits<ProfileForm>>(null);
  const [badDate, setBadDate] = useState(false);
  const stored = formOf(person);
  const form = shownFields(edits, stored);
  const { formBox, button, failure, savingWidth, isSaving, error, say, unsay, accepts, send, leave } = usePersonForm(profileMistakes(form, badDate, stored));

  function change<K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) {
    unsay(key);
    setEdits((now) => editedField(now, key, value));
  }

  function save(event: FormEvent<HTMLFormElement>) {
    if (!accepts(event)) return;
    const patch = patchOf(form, person, PROFILE_FIELDS_BY_ROLE[byParent ? 'admin' : 'member']);
    if (Object.keys(patch).length === 0) { onDone(null); return; }
    void send(
      () => (byParent ? api.adminUpdatePerson(person.id, patch) : api.updateMyProfile(patch)),
      ({ name, glyph, title, birthday, blurb }) => onDone({ name, glyph, title, birthday, blurb }),
      (problem) => whyFailed(problem, 'profileSaveRefused', 'profileSaveFailed'),
    );
  }

  return (
    <>
      <form ref={formBox} className="card pf-form" noValidate aria-labelledby={`${id}-heading`} onSubmit={save}>
        <h2 id={`${id}-heading`} className="sentence-heading">{word(own ? 'profileEditOwnHeading' : 'profileEditHeading')}</h2>
        {/* Held still while it saves: what is typed then would be in neither this save nor the next. */}
        <div className="pf-fields" inert={isSaving}>
          <ProfileFieldset id={id} form={form} error={error} childOnly={!byParent} onChange={change} onLeave={say} onBadDate={setBadDate} />
        </div>
        <SaveBar button={button} failure={failure} savingWidth={savingWidth} save="profileSave" saving="profileSaving" onCancel={() => leave(() => onDone(null))} />
        {byParent ? <ArchiveFoot own={own} onAsk={() => leave(() => asking.current?.showModal())} /> : null}
      </form>
      {byParent && !own ? <ArchiveDialog person={person} dialog={asking} onArchived={onArchived} /> : null}
    </>
  );
}
