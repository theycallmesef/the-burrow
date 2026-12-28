// A portal screen mounted for real over the stress house: it reads and writes through the app itself, as that
// member's browser does. Undo it all with `closeScreens()` after each test.
import type { ReactNode } from 'react';
import type { Person } from '../../client/src/api.ts';
import { identify } from '../../client/src/kept.ts';
import { setSkin } from '../../client/src/skin.ts';
import type { StressMember } from './stress-family.ts';
import type { stressHouse } from './stress-house.ts';
import { installTinyDom, type TinyElement } from './tiny-dom.ts';

type House = Awaited<ReturnType<typeof stressHouse>>;
const cleanups: (() => unknown)[] = [];

export async function closeScreens(): Promise<void> {
  for (const undo of cleanups.splice(0).reverse()) await undo();
  setSkin(null);
  identify(null);
}

/** The React handlers an element was drawn with: the tiny DOM sends no events of its own. */
export const on = (el: TinyElement) => {
  const key = Object.keys(el).find((name) => name.startsWith('__reactProps$'))!;
  return (el as unknown as Record<string, Record<string, (event?: unknown) => unknown>>)[key]!;
};

/** Mounts what `draw` answers as `member` sees it. `answer.next` stands in for the app's answer to the next write. */
export async function openScreen(house: House, member: StressMember, draw: (me: Person) => Promise<ReactNode>) {
  const cookie = (await house.signIn(member)).headers.get('set-cookie')!.split(';')[0]!;
  const me = (await house.get<{ user: Person }>('/api/session', member)).user;
  const writes: { path: string; method: string; body: any }[] = [];
  const answer: { next: (() => Promise<Response>) | null } = { next: null };
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    if (method !== 'GET') {
      writes.push({ path: String(input), method, body: init.body === undefined ? null : JSON.parse(String(init.body)) });
      if (answer.next) { const next = answer.next; answer.next = null; return next(); }
    }
    const headers = new Headers(init.headers);
    for (const [name, value] of Object.entries({ cookie, host: 'burrow.local', origin: 'http://burrow.local' })) headers.set(name, value);
    return house.app.fetch(new Request(`http://burrow.local${input}`, { ...init, headers }));
  }) as typeof fetch;
  cleanups.push(() => { globalThis.fetch = fetchBefore; });

  identify({ person: me.id, viewedAs: null, role: me.role });
  const dom = installTinyDom({ scrollTo() {} });
  cleanups.push(() => dom.restore());
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react');
  const node = await draw(me);
  const root = createRoot(dom.container as unknown as HTMLElement);
  cleanups.push(() => act(async () => { root.unmount(); }));
  await act(async () => { root.render(node); });

  const all = (selector: string) => dom.container.querySelectorAll(selector);
  /** A form's text field, by its name. */
  const field = (name: string) => all('input, textarea').find((el) => (on(el).name as unknown) === name)!;
  const text = () => dom.container.textContent;
  return {
    act, all, field, writes, answer, text,
    settle: async (done: () => boolean) => {
      for (let i = 0; i < 200 && !done(); i += 1) await act(async () => { await Bun.sleep(5); });
      if (!done()) throw new Error(`never settled: ${text()}`);
    },
    type: (name: string, value: string) => act(async () => { on(field(name)).onChange!({ currentTarget: { value } }); }),
    leave: (name: string, valid = true) => act(async () => { on(field(name)).onBlur!({ currentTarget: { validity: { valid } } }); }),
    press: (selector: string) => act(async () => { on(all(selector)[0]!).onClick!({ preventDefault() {}, stopPropagation() {} }); }),
    /** Press Save. `held` is a field the browser itself holds the form back for, `long` one it finds over its `maxLength`. */
    save: (held?: string, long?: string) => act(async () => {
      on(all('form')[0]!).onSubmit!({
        preventDefault() {},
        currentTarget: {
          elements: [
            { validity: { tooLong: false }, checkValidity: () => { if (held) on(field(held)).onInvalid!({}); return !held; } },
            { validity: { tooLong: Boolean(long) }, checkValidity: () => !long },
          ],
          querySelector: () => null,
        },
      });
    }),
    pick: (glyph: string) => act(async () => { on(all('.av-pick input').find((el) => (on(el).value as unknown) === glyph)!).onChange!(); }),
    /** Type in the picker's own field and leave it. */
    typeEmoji: async (value: string) => {
      const any = () => all('.av-any input')[0]!;
      await act(async () => { on(any()).onChange!({ currentTarget: { value } }); });
      await act(async () => { on(any()).onBlur!(); });
    },
    /** What is wrong with a field, as a reader hears it. */
    wrong: (name: string) => {
      const el = field(name);
      if (el.getAttribute('aria-invalid') !== 'true') return null;
      const said = el.getAttribute('aria-describedby')!.split(' ').at(-1)!;
      return all(`[id="${said}"]`)[0]!.textContent;
    },
  };
}
