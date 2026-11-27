/**
 * Keyboard map, as a pure function from a key press to a command.
 * The components decide what a command does; this file decides which key means what.
 *
 * Browse view:
 *   Up / Down, k / j     move the selection        PageUp / PageDown  move by 10
 *   Home / End           first / last item         0-9                select by number
 *   Enter, Right         open the selected item    Backspace, Left, u go back
 *   /                    focus the menu's search   g                  type a selector
 *   m                    main (root) menu          w                  show the wire text
 *   ?                    show the keys             Esc                close a prompt or panel
 *
 * Replay view:
 *   Space                play / pause              Left / Right       step back / forward
 *   Home / End           first / last step         Backspace          go back
 */

export type Command =
  | { readonly type: 'move'; readonly delta: number }
  | { readonly type: 'first' }
  | { readonly type: 'last' }
  | { readonly type: 'digit'; readonly digit: string }
  | { readonly type: 'open' }
  | { readonly type: 'back' }
  | { readonly type: 'root' }
  | { readonly type: 'search' }
  | { readonly type: 'goto' }
  | { readonly type: 'wire' }
  | { readonly type: 'keys' }
  | { readonly type: 'escape' }
  | { readonly type: 'play' }
  | { readonly type: 'step'; readonly delta: number }
  | { readonly type: 'start' }
  | { readonly type: 'end' };

export interface KeyInput {
  readonly key: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
}

/**
 * What had focus when the key was pressed:
 * - `field`: a text input, textarea, select or editable element. Only Esc is ours.
 * - `item`: a menu item. Enter and Space stay native (the link or button activates).
 * - `control`: any other button or link. Enter, Space and arrows stay native.
 * - `other`: the page itself or a non-interactive element.
 */
export type KeyTarget = 'field' | 'item' | 'control' | 'other';

export type View = 'browse' | 'replay';

export function commandForKey(input: KeyInput, view: View, target: KeyTarget): Command | null {
  // Leave browser and OS shortcuts (Alt+Left, Ctrl+F, Cmd+R ...) alone.
  if (input.ctrlKey === true || input.metaKey === true || input.altKey === true) return null;
  const { key } = input;
  if (target === 'field') return key === 'Escape' ? { type: 'escape' } : null;
  if (key === 'Escape') return { type: 'escape' };
  if (key === 'Backspace') return { type: 'back' };
  return view === 'browse' ? browseKey(key, target) : replayKey(key, target);
}

function browseKey(key: string, target: KeyTarget): Command | null {
  const onMenu = target === 'item' || target === 'other';
  if (/^[0-9]$/.test(key)) return { type: 'digit', digit: key };
  switch (key) {
    case 'ArrowDown':
    case 'j':
      return { type: 'move', delta: 1 };
    case 'ArrowUp':
    case 'k':
      return { type: 'move', delta: -1 };
    case 'PageDown':
      return { type: 'move', delta: 10 };
    case 'PageUp':
      return { type: 'move', delta: -10 };
    case 'Home':
      return { type: 'first' };
    case 'End':
      return { type: 'last' };
    case 'Enter':
      return target === 'other' ? { type: 'open' } : null;
    case 'ArrowRight':
      return onMenu ? { type: 'open' } : null;
    case 'ArrowLeft':
      return onMenu ? { type: 'back' } : null;
    case 'u':
      return { type: 'back' };
    case '/':
      return { type: 'search' };
    case 'g':
      return { type: 'goto' };
    case 'm':
      return { type: 'root' };
    case 'w':
      return { type: 'wire' };
    case '?':
      return { type: 'keys' };
    default:
      return null;
  }
}

function replayKey(key: string, target: KeyTarget): Command | null {
  switch (key) {
    case ' ':
      // On a button, Space presses that button.
      return target === 'other' ? { type: 'play' } : null;
    case 'ArrowRight':
      return { type: 'step', delta: 1 };
    case 'ArrowLeft':
      return { type: 'step', delta: -1 };
    case 'Home':
      return { type: 'start' };
    case 'End':
      return { type: 'end' };
    default:
      return null;
  }
}

/** Classifies an event target for `commandForKey`. */
export function keyTarget(target: EventTarget | null): KeyTarget {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return 'other';
  if (target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) {
    return 'field';
  }
  if (target.closest('[data-menu-item]')) return 'item';
  if (target.closest('a[href], button, summary, [role="button"], [role="tab"], [role="link"]')) {
    return 'control';
  }
  return 'other';
}
