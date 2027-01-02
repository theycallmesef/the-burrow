/**
 * Tasks' inputs take their `maxLength` from the one list and say "n left" as they near it (#294).
 */
import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TaskEditor } from '../client/src/screens/TaskEditor.tsx';
import { ShopView, type ShopActions } from '../client/src/screens/wall-settings/koin/ShopSection.tsx';
import { handCheck } from '../client/src/screens/wall-settings/koin/koin-client.ts';
import { LIMITS } from '../shared/limits.ts';

const NOOP = () => {};
const CORA = { id: 'p-cora', name: 'Cora', glyph: '🐝' };
const saved = (name: string, steps: string[]) => ({ id: 't1', name, picture: 'bed', who: [CORA.id], archived_at: null, parts: 0, rule: { freq: 'daily', interval: 1 }, mode: 'each', steps: steps.map((s, i) => ({ id: `s${i}`, name: s })), habit: false });
const editor = (name: string, steps: string[]) => renderToStaticMarkup(createElement(TaskEditor, { person: CORA, people: [CORA], saved: saved(name, steps) as never, readAloud: false, busy: false, onSave: async () => {}, onBack: NOOP }));
const left = (html: string, field: string) => [...html.matchAll(new RegExp(`data-left="${field}">([^<]*)<`, 'g'))].map((m) => m[1]);

test('the task editor: a name and its steps take their limits, and say "n left" only near them', () => {
  const far = editor('x'.repeat(LIMITS.task - 11), ['s'.repeat(LIMITS.step - 11)]);
  expect([left(far, 'task'), left(far, 'step')]).toEqual([[], []]);
  expect(far).toContain(`maxLength="${LIMITS.task}" name="task"`);
  expect(far).toContain(`maxLength="${LIMITS.step}" name="step"`);
  const near = editor('x'.repeat(LIMITS.task - 4), ['s'.repeat(LIMITS.step - 10), 'Broom']);
  expect([left(near, 'task'), left(near, 'step')]).toEqual([['4 left'], ['10 left']]);
});

test('the shop: a thing\'s name takes its limit and says "n left" near it', () => {
  const actions: ShopActions = { onOpen: NOOP, onDraft: NOOP, onSave: NOOP, onTakeOut: NOOP, onClose: NOOP };
  const view = (name: string) => renderToStaticMarkup(createElement(ShopView, { shop: [], draft: { id: null, name, picture: 'dice', price: '5' }, saving: false, message: '', actions }));
  expect(left(view('x'.repeat(LIMITS.shop_item - 11)), 'shop_item')).toEqual([]);
  expect(left(view('x'.repeat(LIMITS.shop_item - 3)), 'shop_item')).toEqual(['3 left']);
  expect(view('x')).toContain(`maxLength="${LIMITS.shop_item}"`);
});

test('a hand reason: at the limit it can be sent, one more cannot; an emoji counts as one', () => {
  const girl = { id: 'p-cora', name: 'Cora', earns: true, balance: 10 } as Parameters<typeof handCheck>[0];
  expect(handCheck(girl, true, 5, '🪙'.repeat(LIMITS.reason)).ok).toBe(true);
  expect(handCheck(girl, true, 5, '🪙'.repeat(LIMITS.reason + 1))).toEqual({ ok: false, why: `Keep the reason to ${LIMITS.reason} letters.` });
});
