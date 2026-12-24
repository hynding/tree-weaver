/**
 * Modal focus handling: while a dialog is open, Tab and Shift+Tab cycle through its controls and
 * never reach the editor behind it, and Escape closes it wherever focus is. When it closes, focus
 * goes back to the control that opened it.
 */

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[tabindex]',
  '[contenteditable="true"]',
].join(',');

/** The controls in `root` that Tab can reach, in document order. */
export function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.tabIndex >= 0 && !el.hasAttribute('data-focus-guard') && el.getClientRects().length > 0 && !el.closest('[inert]'),
  );
}

interface Trap {
  dialog: HTMLElement;
  onEscape?: () => void;
}

/** Open traps, newest last: only the newest one acts, so a dialog opened over another wins. */
const traps: Trap[] = [];

const top = (): Trap | undefined => traps[traps.length - 1];

function onKeyDown(ev: KeyboardEvent): void {
  const trap = top();
  if (!trap || ev.defaultPrevented) return;
  if (ev.key === 'Escape') {
    if (!trap.onEscape) return;
    ev.preventDefault();
    trap.onEscape();
    return;
  }
  if (ev.key !== 'Tab') return;
  const items = focusables(trap.dialog);
  if (!items.length) {
    ev.preventDefault();
    trap.dialog.focus();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement as HTMLElement | null;
  const inside = !!active && trap.dialog.contains(active);
  if (ev.shiftKey && (!inside || active === first)) {
    ev.preventDefault();
    last.focus();
  } else if (!ev.shiftKey && (!inside || active === last)) {
    ev.preventDefault();
    first.focus();
  }
}

/**
 * Focus that lands outside the dialog anyway (a click on the page behind, a script) is pulled back in.
 * Tab out of a frame never reaches our keydown, so a dialog that ends with a frame puts an empty
 * `data-focus-guard` element after it: focus that reaches the guard wraps to the first control.
 */
function onFocusIn(ev: FocusEvent): void {
  const trap = top();
  if (!trap) return;
  const target = ev.target as HTMLElement;
  if (trap.dialog.contains(target) && !target.hasAttribute?.('data-focus-guard')) return;
  (focusables(trap.dialog)[0] ?? trap.dialog).focus();
}

/**
 * Keep keyboard focus inside `dialog` until the returned function is called. Pass `onEscape` to
 * close the dialog on Escape from anywhere inside it. The returned function also puts focus back
 * on whatever had it before.
 */
export function trapFocus(dialog: HTMLElement, onEscape?: () => void): () => void {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (!dialog.hasAttribute('tabindex')) dialog.tabIndex = -1;
  const trap: Trap = { dialog, onEscape };
  if (!traps.length) {
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
  }
  traps.push(trap);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const i = traps.indexOf(trap);
    if (i >= 0) traps.splice(i, 1);
    if (!traps.length) {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
    }
    const next = top();
    if (next) (focusables(next.dialog)[0] ?? next.dialog).focus();
    else if (opener?.isConnected && !opener.closest('[aria-modal="true"]')) opener.focus();
  };
}
