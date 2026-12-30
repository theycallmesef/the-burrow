/**
 * The browser's own part of a popover, for the tiny DOM (tiny-dom.ts), which models none of it: the `popover`
 * property, showPopover and hidePopover, the `toggle` event a moment later, a `popovertarget` button's click, Esc and
 * the click outside that close an `auto` popover, and where focus stands. It follows the HTML standard:
 * - Opening moves no focus: no element here asks for it with `autofocus`.
 * - Esc and hidePopover() give focus back to where it was at the opening, if it stands inside the popover.
 * - A click outside closes the popover without giving focus back, and lands on what it hit, or on nothing (the body).
 * - An element hidden or taken off the page keeps no focus.
 * The browser check (tools/verify-wall-browser.ts --stress) holds the same acts to a real Chrome.
 */
import type { TinyDom } from './tiny-dom.ts';
import { TinyElement, TinyNode } from './tiny-dom.ts';

type Focus = { focus: () => void };
type Open = { popover: TinyElement; before: TinyElement | null };

const attribute = (el: TinyElement, name: string) => [...el.attributes].find(([key]) => key.toLowerCase() === name)?.[1] ?? null;

/** Every listener for `type` from `target` up, as the browser would call them (React answers clicks at its root). */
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

  const proto = TinyElement.prototype as unknown as Record<string, unknown>;
  const mine: PropertyDescriptorMap = {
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
  };
  const before = Object.keys(mine).map((key) => [key, Object.getOwnPropertyDescriptor(proto, key)] as const);
  Object.defineProperties(proto, mine);

  const autos = () => shown.map((one) => one.popover).filter((el) => attribute(el, 'popover') === 'auto');
  return {
    isOpen: (el: TinyElement) => entry(el) !== undefined,
    /** A finger or a mouse on `el`: an open `auto` popover it is not in, nor the button of, closes first. */
    click(el: TinyElement) {
      for (const popover of autos()) {
        let inside = popover.contains(el);
        for (let node: TinyElement | null = el; node; node = node.parentElement) inside ||= attribute(node, 'popovertarget') === attribute(popover, 'id');
        if (!inside) hide(popover, false);
      }
      let hit: TinyElement | null = el;
      while (hit && !focusable(hit)) hit = hit.parentElement;
      if (hit) (hit as Focus).focus();
      else document.activeElement = document.body;
      dispatch(el, 'click', { button: 0 });
      const id = attribute(el, 'popovertarget');
      const target = id === null ? undefined : document.body.findAll('id', id)[0];
      if (target) entry(target) ? hide(target, true) : show(target);
    },
    /** Esc closes the newest open `auto` popover. */
    escape() {
      const top = autos().at(-1);
      if (top) hide(top, true);
    },
    restore() {
      for (const [key, was] of before) {
        if (was) Object.defineProperty(proto, key, was);
        else delete proto[key];
      }
    },
  };
}
