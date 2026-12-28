/**
 * A person's profile, being edited by a parent (#198; approved mockup design/mockups/family-profiles.html, #196):
 * name, avatar, title, birthday and a few words. It saves through the Keeper's Desk people edit; account fields
 * (password, PIN, role, keeper scopes) stay on the Desk. At its foot a parent archives them (#201, Archive.tsx).
 */
import { useId, useRef, useState, type FormEvent } from 'react';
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

/** Only what now differs goes out, so a field somebody else saved meanwhile is not put back. */
function patchOf(form: ProfileForm, person: ProfileFields): Partial<ProfileFields> {
  return Object.fromEntries(Object.entries(fieldsOf(form)).filter(([key, value]) => value !== (person[key as keyof ProfileFields] ?? null)));
}

export function ProfileEdit({ person, own, onDone, onArchived }: {
  person: FamilyPerson;
  own: boolean;
  /** Closed: with the profile as saved, or null when nothing was. */
  onDone: (saved: ProfileFields | null) => void;
  /** They were archived, and have no profile to go back to. */
  onArchived: () => void;
}) {
  const id = useId();
  const asking = useRef<HTMLDialogElement>(null);
  const [edits, setEdits] = useState<FieldEdits<ProfileForm>>(null);
  const [badDate, setBadDate] = useState(false);
  const form = shownFields(edits, formOf(person));
  const { formBox, button, failure, savingWidth, isSaving, error, say, unsay, accepts, send, leave } = usePersonForm(profileMistakes(form, badDate));

  function change<K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) {
    unsay(key);
    setEdits((now) => editedField(now, key, value));
  }

  function save(event: FormEvent<HTMLFormElement>) {
    if (!accepts(event)) return;
    const patch = patchOf(form, person);
    if (Object.keys(patch).length === 0) { onDone(null); return; }
    void send(
      () => api.adminUpdatePerson(person.id, patch),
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
          <ProfileFieldset id={id} form={form} error={error} onChange={change} onLeave={say} onBadDate={setBadDate} />
        </div>
        <SaveBar button={button} failure={failure} savingWidth={savingWidth} save="profileSave" saving="profileSaving" onCancel={() => leave(() => onDone(null))} />
        <ArchiveFoot own={own} onAsk={() => leave(() => asking.current?.showModal())} />
      </form>
      {own ? null : <ArchiveDialog person={person} dialog={asking} onArchived={onArchived} />}
    </>
  );
}
