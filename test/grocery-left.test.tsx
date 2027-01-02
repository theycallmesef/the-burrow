/**
 * The portal's add form says how many characters are left as an item or its note nears its limit (#293).
 */
import { expect, test } from 'bun:test';
import type { GroceryState } from '../client/src/api.ts';
import { GroceryView } from '../client/src/screens/Grocery.tsx';
import { LIMITS } from '../shared/limits.ts';
import { on } from './fixtures/stress-screen.ts';
import { installTinyDom } from './fixtures/tiny-dom.ts';

const STATE: GroceryState = { viewer: { user_id: 'usr_sam' }, items: [], history_names: [] };

test('mounted: the item and note say "n left" near their limits, and nothing further off (#293)', async () => {
  const dom = installTinyDom();
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react');
  const root = createRoot(dom.container as unknown as HTMLElement);
  const field = (name: string) => dom.container.querySelectorAll('input').find((el) => (on(el).name as unknown) === name)!;
  const type = (name: string, value: string) => act(async () => { on(field(name)).onChange!({ currentTarget: { value } }); });
  const left = (name: string): string | null => dom.container.querySelectorAll(`[data-left="${name}"]`)[0]?.textContent ?? null;
  try {
    await act(async () => {
      root.render(<GroceryView state={STATE} pending={null} notice={null} onAddItem={() => undefined} onDoneItem={() => undefined} />);
    });
    expect([left('item'), left('qty_note')]).toEqual([null, null]);
    await type('item', 'x'.repeat(LIMITS.item - 11));
    await type('qty_note', 'n'.repeat(LIMITS.qty_note - 11));
    expect([left('item'), left('qty_note')]).toEqual([null, null]);
    await type('item', 'x'.repeat(LIMITS.item - 4));
    await type('qty_note', 'n'.repeat(LIMITS.qty_note - 10));
    expect([left('item'), left('qty_note')]).toEqual(['4 left', '10 left']);
    // The note stays marked optional beside its hint.
    expect(dom.container.textContent).toContain('optional10 left');
  } finally {
    await act(async () => { root.unmount(); });
    dom.restore();
  }
});
