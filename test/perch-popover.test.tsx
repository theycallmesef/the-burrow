/**
 * The perch behaves like a popover (#253): mounted, opened and closed. The browser's part (Esc, the click outside, the
 * toggle event) is a stand-in, test/fixtures/tiny-popover.ts; the browser check does the ways of closing it in a real Chrome.
 */
import { describe, expect, test } from 'bun:test';
import { PerchBell } from '../client/src/App.tsx';
import { installTinyDom } from './fixtures/tiny-dom.ts';
import { installTinyPopovers } from './fixtures/tiny-popover.ts';

async function mount(letters: number) {
  const dom = installTinyDom();
  const browser = installTinyPopovers(dom);
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react');
  const root = createRoot(dom.container as unknown as HTMLElement);
  const went: string[] = [];
  // The second wait is for a toggle event that an effect of the first act set off.
  const settle = () => new Promise((done) => setTimeout(done, 5));
  const doing = async (what: () => void) => {
    await act(async () => { what(); await settle(); });
    await act(async () => { await settle(); });
  };
  const draw = (path: string, waiting = letters) => doing(() => root.render(
    <>
      <PerchBell data={{ letters: waiting } as never} path={path} go={(href) => went.push(href)} className="perch-touch" />
      <p className="page">A page</p>
      <button className="elsewhere" type="button">Elsewhere</button>
    </>,
  ));
  await draw('/');
  const find = (selector: string) => dom.container.querySelector(selector)!;
  return {
    went, draw, find,
    click: (selector: string) => doing(() => browser.click(find(selector))),
    escape: () => doing(() => browser.escape()),
    /** Open or not, as the browser has it and as the trigger says it. */
    open: () => [browser.isOpen(find('.perch-popover')), find('.perch-trigger').getAttribute('aria-expanded')],
    focused: () => dom.document.activeElement?.className ?? '',
    done: async () => { await act(async () => { root.unmount(); }); browser.restore(); dom.restore(); },
  };
}
type Perch = Awaited<ReturnType<typeof mount>>;
const OPEN = [true, 'true'], CLOSED = [false, 'false'];

/** A perch with `letters` waiting, for one test. */
async function withPerch(letters: number, body: (perch: Perch) => Promise<void>) {
  const perch = await mount(letters);
  try { await body(perch); } finally { await perch.done(); }
}

describe('the perch behaves like a popover (#253)', () => {
  test('the trigger names what it controls, opens it and closes it, and says which', () => withPerch(3, async (perch) => {
    expect(perch.find('.perch-trigger').getAttribute('aria-controls')).toBe(perch.find('.perch-popover').getAttribute('id'));
    expect(perch.open()).toEqual(CLOSED);
    await perch.click('.perch-trigger');
    expect(perch.open()).toEqual(OPEN);
    await perch.click('.perch-trigger');
    expect(perch.open()).toEqual(CLOSED);
    expect(perch.focused()).toBe('perch-trigger');
  }));

  test('opening moves focus in: to the letters line, or to the popover itself when nothing waits', async () => {
    await withPerch(3, async (perch) => {
      await perch.click('.perch-trigger');
      expect(perch.focused()).toBe('perch-line');
    });
    await withPerch(0, async (perch) => {
      await perch.click('.perch-trigger');
      expect(perch.focused()).toBe('perch-popover');
    });
  });

  for (const letters of [3, 0]) {
    test(`Esc closes it and focus returns to the trigger, with ${letters} letters`, () => withPerch(letters, async (perch) => {
      await perch.click('.perch-trigger');
      await perch.escape();
      expect(perch.open()).toEqual(CLOSED);
      expect(perch.focused()).toBe('perch-trigger');
    }));

    test(`a click on the page outside closes it and focus returns to the trigger, with ${letters} letters`, () => withPerch(letters, async (perch) => {
      await perch.click('.perch-trigger');
      await perch.click('.page');
      expect(perch.open()).toEqual(CLOSED);
      expect(perch.focused()).toBe('perch-trigger');
    }));
  }

  test('a click on another control closes it, and that control keeps the focus it was given', () => withPerch(3, async (perch) => {
    await perch.click('.perch-trigger');
    await perch.click('.elsewhere');
    expect(perch.open()).toEqual(CLOSED);
    expect(perch.focused()).toBe('elsewhere');
  }));

  test('the last letter read while it is open: focus is not lost when it closes', () => withPerch(1, async (perch) => {
    await perch.click('.perch-trigger');
    await perch.draw('/', 0);
    expect(perch.open()).toEqual(OPEN);
    await perch.escape();
    expect(perch.focused()).toBe('perch-trigger');
  }));

  test('another page closes it, and focus returns to the trigger', () => withPerch(3, async (perch) => {
    await perch.click('.perch-trigger');
    await perch.draw('/calendar');
    expect(perch.open()).toEqual(CLOSED);
    expect(perch.focused()).toBe('perch-trigger');
  }));

  test('the letters line goes to the Owlery and closes it, even from the Owlery itself', () => withPerch(3, async (perch) => {
    await perch.draw('/owlery');
    await perch.click('.perch-trigger');
    await perch.click('.perch-line');
    expect(perch.went).toEqual(['/owlery']);
    expect(perch.open()).toEqual(CLOSED);
    expect(perch.focused()).toBe('perch-trigger');
  }));
});
