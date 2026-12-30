/**
 * The browser's own part of a popover, for the tiny DOM (tiny-dom.ts), which models none of it: the `popover`
 * property, showPopover and hidePopover, the `toggle` event a moment later, a `popovertarget` button's click, Esc and
 * the click outside that close an `auto` popover, and where focus stands. It ends where the HTML standard does, by
 * simpler steps (a browser moves focus on the press and closes on the release; here a click closes, then moves focus):
 * - Opening moves no focus: no element here asks for it with `autofocus`.
 * - Esc and hidePopover() give focus back to where it was at the opening, if it stands inside the popover.
 * - A click outside closes the popover without giving focus back, and lands on what it hit, or on nothing (the body).
 * - An element hidden or taken off the page keeps no focus.
 * The browser check (tools/verify-wall-browser.ts --stress) does Esc, the click outside and the button in a real Chrome.
 */
import { patchElements, type TinyDom, TinyElement, TinyNode } from './tiny-dom.ts';

type Open = { popover: TinyElement; before: TinyElement | null };

const attribute = (el: TinyElement, name: string) => [...el.attributes].find(([key]) => key.toLowerCase() === name)?.[1] ?? null;

/** Every listener for `type` from `target` up, in one plain pass: no capture phase, and nothing stops it. React answers clicks at its root. */
function dispatch(target: TinyElement, type: string, more: Record<string, unknown> = {}, bubbles = true): void {
  const event = { type, target, bubbles, cancelable: true, defaultPrevented: false, timeStamp: Date.now(), preventDefault() {}, stopPropagation() {}, ...more };
  for (let node: TinyNode | null = target; node; node = bubbles ? node.parentNode : null) {
    for (const { type: heard, fn } of [...node.listeners]) if (heard === type) (fn as (event: unknown) => void).call(node, event);
  }
}

/** Install after installTinyDom and before the first render; `restore` before the DOM's own. */
export function installTinyPopovers(dom: TinyDom) {
  const { document } = dom;
  const shown: Open[] = [];
  const entry = (el: TinyElement) => shown.find((one) => one.popover === el);
  const focusable = (el: TinyElement) => el.localName === 'button' || attribute(el, 'tabindex') !== null;
  const hiddenIn = (el: TinyElement) => {
    for (let node: TinyElement | null = el; node; node = node.parentElement) if (attribute(node, 'popover') !== null && !entry(node)) return true;
    return false;
  };
  const tell = (el: TinyElement, oldState: string, newState: string) => { setTimeout(() => dispatch(el, 'toggle', { oldState, newState }, false), 0); };

  function show(el: TinyElement) {
    if (entry(el)) return;
    shown.push({ popover: el, before: document.activeElement });
    tell(el, 'closed', 'open');
  }
  function hide(el: TinyElement, giveBack: boolean) {
    const one = entry(el);
    if (!one) return;
    shown.splice(shown.indexOf(one), 1);
    if (el.contains(document.activeElement)) document.activeElement = giveBack && one.before ? one.before : document.body;
    tell(el, 'open', 'closed');
  }

  const restore = patchElements({
    popover: { configurable: true, get(this: TinyElement) { return attribute(this, 'popover'); } },
    showPopover: { configurable: true, value(this: TinyElement) { show(this); } },
    hidePopover: { configurable: true, value(this: TinyElement) { hide(this, true); } },
    focus: { configurable: true, value(this: TinyElement) { if (focusable(this) && !hiddenIn(this)) document.activeElement = this; } },
    removeChild: {
      configurable: true,
      value(this: TinyElement, child: TinyNode) {
        if (child.contains(document.activeElement)) document.activeElement = document.body;
        return TinyNode.prototype.removeChild.call(this, child);
      },
    },
  });

  const autos = () => shown.map((one) => one.popover).filter((el) => attribute(el, 'popover') === 'auto');
  const inOrOnButtonOf = (el: TinyElement, popover: TinyElement) => {
    if (popover.contains(el)) return true;
    for (let node: TinyElement | null = el; node; node = node.parentElement) if (attribute(node, 'popovertarget') === attribute(popover, 'id')) return true;
    return false;
  };
  const closeOutside = (el: TinyElement) => { for (const popover of autos()) if (!inOrOnButtonOf(el, popover)) hide(popover, false); };
  const focusFrom = (el: TinyElement) => {
    let hit: TinyElement | null = el;
    while (hit && !focusable(hit)) hit = hit.parentElement;
    if (hit) hit.focus();
    else document.activeElement = document.body;
  };
  const toggleTarget = (el: TinyElement) => {
    const id = attribute(el, 'popovertarget');
    const target = id === null ? undefined : document.body.findAll('id', id)[0];
    if (!target) return;
    if (entry(target)) hide(target, true);
    else show(target);
  };

  return {
    isOpen: (el: TinyElement) => entry(el) !== undefined,
    /** A mouse on `el`: an open `auto` popover it is not in, nor the button of, closes first. */
    click(el: TinyElement) {
      closeOutside(el);
      focusFrom(el);
      dispatch(el, 'click', { button: 0 });
      toggleTarget(el);
    },
    /** Esc closes the newest open `auto` popover. */
    escape() {
      const top = autos().at(-1);
      if (top) hide(top, true);
    },
    restore,
  };
}
