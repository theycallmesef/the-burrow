// The Remembrall's text limits read from the one list (#297): per field, text at the limit saves and one
// more is refused in the shared words, never cut; an edit checks only the fields it changes; the
// writer's meaning questions keep every row that fits and name the rows left out, with why.
import { afterEach, describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resetAiFetch, setAiFetch, type AiFetch, type Question } from '../server/ai.ts';
import { referenceParts } from '../server/modules/scriptorium/esv.ts';
import { readQuestions } from '../server/modules/scriptorium/study/meaning.ts';
import { buildPile } from '../server/modules/scriptorium/study/pile.ts';
import { getMeaningDraft, getNote, insertMeaningDraft, meaningDrafts, updateNoteFields } from '../server/modules/scriptorium/study/store.ts';
import { LIMITS } from '../shared/limits.ts';
import { ALEX, MAYA, routeHouse } from './fixtures/remembrall-routes.ts';
import { makeDeck, makeVerse } from './fixtures/remembrall-study.ts';

const KEY = process.env.BURROW_ANTHROPIC_KEY;

afterEach(() => {
  resetAiFetch();
  if (KEY === undefined) delete process.env.BURROW_ANTHROPIC_KEY;
  else process.env.BURROW_ANTHROPIC_KEY = KEY;
});

/** The question writer, faked: every call answers with `questions`. */
function fakeWriter(questions: Question[]): void {
  const fetch: AiFetch = async () =>
    Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ questions }) }] });
  process.env.BURROW_ANTHROPIC_KEY = 'fake-key-for-tests';
  setAiFetch(fetch);
}

/** A verse of two words, `length` characters in all (a verse needs two words, and at most 40 notes). */
const twoWords = (length: number) => `${'a'.repeat(Math.floor((length - 1) / 2))} ${'b'.repeat(Math.ceil((length - 1) / 2))}`;

const says = (field: keyof typeof LIMITS) => `${field} must be at most ${LIMITS[field]} characters`;

function house() {
  const h = routeHouse();
  const versesId = makeDeck(h.db, { name: 'Family Verses', kind: 'verses', members: [MAYA, ALEX] });
  const psalm = makeVerse(h.db, { deckId: versesId, reference: 'Psalm 1:1', position: 0, pile: { words: 1, whole: true } });
  return { ...h, versesId, psalm };
}

describe('a deck name is at most 80 characters', () => {
  test('at the limit saves, one more is refused', async () => {
    const h = house();
    const name = `${'d'.repeat(LIMITS.deck_name - 1)}🦊`;
    const made = await h.call(ALEX, 'POST', '/study/decks', { name });
    expect(made.status).toBe(200);
    expect(made.body.name).toBe(name);
    const over = await h.call(ALEX, 'POST', '/study/decks', { name: 'e'.repeat(LIMITS.deck_name + 1) });
    expect([over.status, over.body.message]).toEqual([400, says('deck_name')]);
  });

  test('the old shelf\'s Make it, before the switch: at the limit saves, one more is refused', async () => {
    const h = routeHouse({ switched: false });
    const name = `${'s'.repeat(LIMITS.deck_name - 1)}🦊`;
    const made = await h.call(ALEX, 'POST', '/decks', { name });
    expect(made.status).toBe(200);
    expect(h.db.query('SELECT name FROM decks WHERE id = ?').get(made.body.id)).toEqual({ name });
    const over = await h.call(ALEX, 'POST', '/decks', { name: 't'.repeat(LIMITS.deck_name + 1) });
    expect([over.status, over.body.message]).toEqual([400, says('deck_name')]);
  });
});

describe('a preset name is at most 80 characters, checked only when it changes', () => {
  test('at the limit saves, one more is refused, a longer one from before stays', async () => {
    const h = house();
    makeDeck(h.db, { name: 'Spanish', options: { presetName: 'p'.repeat(LIMITS.preset_name + 5) }, members: [ALEX] });
    const patch = (body: unknown) => h.call(ALEX, 'PATCH', '/study/decks/spanish/options', body);

    // The longer name from before stays while another option changes.
    const other = await patch({ new_per_day: 7 });
    expect(other.status).toBe(200);
    expect(other.body.options.preset_name).toBe('p'.repeat(LIMITS.preset_name + 5));

    const over = await patch({ preset_name: 'q'.repeat(LIMITS.preset_name + 1) });
    expect([over.status, over.body.message]).toEqual([400, says('preset_name')]);
    const at = await patch({ preset_name: 'q'.repeat(LIMITS.preset_name) });
    expect(at.status).toBe(200);
    expect(at.body.options.preset_name).toBe('q'.repeat(LIMITS.preset_name));
  });
});

describe('Add a verse: a reference is at most 120 characters, a verse 20,000', () => {
  test('building the pile', async () => {
    const h = house();
    const build = (reference: string, text: string) => h.call(ALEX, 'POST', '/study/piles/build', { reference, text });
    expect((await build(`John 3:16 ${'r'.repeat(LIMITS.reference - 10)}`, 'For God so loved the world.')).status).toBe(200);
    const longRef = await build(`John 3:16 ${'r'.repeat(LIMITS.reference - 9)}`, 'For God so loved the world.');
    expect([longRef.status, longRef.body.message]).toEqual([400, says('reference')]);
    expect((await build('John 3:16', twoWords(LIMITS.verse))).status).toBe(200);
    const longVerse = await build('John 3:16', twoWords(LIMITS.verse + 1));
    expect([longVerse.status, longVerse.body.message]).toEqual([400, says('verse')]);
  });

  test('saving the verse', async () => {
    fakeWriter([]);
    const h = house();
    const save = (reference: string, text: string) =>
      h.call(ALEX, 'POST', '/study/decks/family-verses/verses', { reference, text, pile: buildPile(reference, text).pile });
    const longRef = await save(`John 3:16 ${'r'.repeat(LIMITS.reference - 9)}`, 'For God so loved the world.');
    expect([longRef.status, longRef.body.message]).toEqual([400, says('reference')]);
    const longVerse = await save('John 3:16', twoWords(LIMITS.verse + 1));
    expect([longVerse.status, longVerse.body.message]).toEqual([400, says('verse')]);
    expect((await save('John 3:16', twoWords(LIMITS.verse))).status).toBe(200);
  });
});

describe('a card field is at most 20,000 characters, checked only when it changes', () => {
  test('add, then edit', async () => {
    const h = house();
    makeDeck(h.db, { name: 'Spanish', members: [ALEX] });
    const add = (front: string, back: string) =>
      h.call(ALEX, 'POST', '/study/decks/spanish/notes', { kind: 'basic', fields: { front, back } });
    const at = await add('f'.repeat(LIMITS.card_field), 'b');
    expect(at.status).toBe(200);
    const over = await add('hola', 'b'.repeat(LIMITS.card_field + 1));
    expect([over.status, over.body.message]).toEqual([400, says('card_field')]);

    // A front longer than the limit from before stays while the back changes; a changed front is held to it.
    const noteId = at.body.id as string;
    const long = 'f'.repeat(LIMITS.card_field + 3);
    updateNoteFields(h.db, noteId, { front: [long], back: ['b'] }, null, new Date().toISOString());
    const edit = (front: string, back: string) => h.call(ALEX, 'PATCH', `/study/notes/${noteId}`, { fields: { front, back } });
    expect((await edit(long, 'the back, changed')).status).toBe(200);
    expect(getNote(h.db, noteId)!.fields).toEqual({ front: [long], back: ['the back, changed'] });
    const changed = await edit(`${long}!`, 'the back, changed');
    expect([changed.status, changed.body.message]).toEqual([400, says('card_field')]);
  });
});

describe('a meaning question is at most 300 characters and its answer 2,000', () => {
  test('a parent edits a draft: at the limit saves, one more is refused, a longer one from before stays', async () => {
    const h = house();
    const longQuestion = 'q'.repeat(LIMITS.question + 4);
    const draft = insertMeaningDraft(h.db, { verseId: h.psalm.verseId, question: longQuestion, answer: 'a', origin: 'burrow:old', at: new Date().toISOString() });
    const edit = (body: unknown) => h.call(ALEX, 'PATCH', `/study/meaning/${draft.id}`, body);

    expect((await edit({ question: longQuestion, answer: 'an answer' })).status).toBe(200);
    expect(getMeaningDraft(h.db, draft.id)).toMatchObject({ question: longQuestion, answer: 'an answer' });

    const overQ = await edit({ question: 'w'.repeat(LIMITS.question + 1) });
    expect([overQ.status, overQ.body.message]).toEqual([400, says('question')]);
    const overA = await edit({ answer: 'a'.repeat(LIMITS.answer + 1) });
    expect([overA.status, overA.body.message]).toEqual([400, says('answer')]);
    expect((await edit({ question: 'w'.repeat(LIMITS.question), answer: 'a'.repeat(LIMITS.answer) })).status).toBe(200);
    expect(getMeaningDraft(h.db, draft.id)).toMatchObject({ question: 'w'.repeat(LIMITS.question), answer: 'a'.repeat(LIMITS.answer) });
  });

  test('the writer\'s questions: one over-long answer is left out and named, the rest are drafted', async () => {
    fakeWriter([
      { prompt: 'Who fills us with joy?', answer: 'God does.' },
      { prompt: 'What makes us abound in hope?', answer: 'a'.repeat(LIMITS.answer + 1) },
      { prompt: 'What does God give us?', answer: 'Hope.' },
      { prompt: 'Whose power is it?', answer: 'The Holy Spirit\'s.' },
    ]);
    const h = house();
    const reference = 'Romans 15:13';
    const text = 'Now the God of hope fill you with all joy and peace in believing.';
    const saved = await h.call(ALEX, 'POST', '/study/decks/family-verses/verses', { reference, text, pile: buildPile(reference, text).pile });
    expect(saved.status).toBe(200);
    expect(saved.body.meaning.status).toBe('ok');
    expect(saved.body.meaning.drafts.map((d: { question: string }) => d.question)).toEqual([
      'Who fills us with joy?',
      'What does God give us?',
      'Whose power is it?',
    ]);
    expect(saved.body.meaning.left_out).toEqual([{ row: 2, field: 'answer', reason: says('answer') }]);
    expect(meaningDrafts(h.db, saved.body.verse.id)).toHaveLength(3);
  });

  test('a question past the limit is named by row and field; a fifth that fits is named too', () => {
    const q = (prompt: string): Question => ({ prompt, answer: 'Yes.' });
    const out = readQuestions([q('One?'), q('x'.repeat(LIMITS.question + 1)), q('Two?'), q('Three?'), q('Four?'), q('Five?')]);
    expect(out.questions.map((k) => k.prompt)).toEqual(['One?', 'Two?', 'Three?', 'Four?']);
    expect(out.leftOut).toEqual([
      { row: 2, field: 'question', reason: says('question') },
      { row: 6, field: null, reason: 'a verse takes at most 4 questions' },
    ]);
    // At the limit fits.
    expect(readQuestions([q('q'.repeat(LIMITS.question)), q('Two?')]).leftOut).toEqual([]);
  });
});

describe('an ESV reference is at most 200 characters', () => {
  test('at the limit is read, one more is refused in the shared words', () => {
    // At the limit, a reference is read (and here found to be no reference), not refused for its length.
    expect(referenceParts('x'.repeat(LIMITS.esv_reference))).toMatchObject({ kind: 'error', code: 'invalid_reference' });
    expect(referenceParts('x'.repeat(LIMITS.esv_reference + 1))).toEqual({ kind: 'error', code: 'reference_too_long', message: says('esv_reference') });
  });
});

describe('no Remembrall input writes its own limit', () => {
  test('every maxLength on its screens reads the shared list', () => {
    const screens = join(import.meta.dir, '..', 'client', 'src', 'screens');
    const files = [
      ...readdirSync(join(screens, 'remembrall')).filter((f) => f.endsWith('.tsx')).map((f) => join(screens, 'remembrall', f)),
      join(screens, 'Illuminator.tsx'),
      join(screens, 'Shelf.tsx'),
    ];
    const literal = files.filter((file) => /maxLength=\{\s*\d/.test(readFileSync(file, 'utf8')));
    expect(literal).toEqual([]);
  });
});
