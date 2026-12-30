/**
 * What one "back" undoes.
 *
 * Back is five gestures onto one decision (REDESIGN.md § 3.4): the
 * header's back button, `Esc`, `Alt+←`, the mouse back button and the
 * shell's back gesture. They must all undo the *same* thing, so the
 * choice lives here as a pure function over the shell's state instead of
 * once per gesture — a handler that decided for itself is how `Esc` and
 * the back button drift apart. The one difference between them is said in
 * {@link resolveBackStep}.
 */

/** The steps a back can take, in the precedence § 3.4 fixes. */
export const BACK_STEPS = [
  'leave-guest',
  'leave-menu',
  'skip-scene',
  'leave-question',
  'stop-run',
  'close-sidebar',
  'put-thing-back',
  'end-pick',
  'collapse-sheet',
  'clear-selection',
  'put-tool-away',
  'leave-found',
  'pop-page',
  'leave-map',
  'none',
] as const

/** One thing a back undoes; `'none'` means there is nothing left to undo. */
export type BackStep = (typeof BACK_STEPS)[number]

/** The shell state a back decision reads. */
export interface BackState {
  /** Somebody plays along in the run of another device, or is on the way in: the page for it fills the window. */
  guest: boolean
  /**
   * A Live Run is playing. Not gated on the visible destination: the run
   * owns the whole window while it lasts, so back stops it from anywhere.
   */
  running: boolean
  /** The run is paused. Back leaves one page of its menu, and the first one lets the run go on. */
  paused: boolean
  /**
   * The run shows its Skip control. Back presses that first: it is the
   * nearest thing to leave, and the next back stops the run as ever.
   */
  skipOffered: boolean
  /** The run asks a question the player may back out of. */
  questionLeavable: boolean
  /**
   * World's map sidebar is open as an overlay (phone). It covers the
   * canvas, so back dismisses it before anything underneath.
   */
  sidebarOpen: boolean
  /** The map editor is the visible destination. */
  inMap: boolean
  /**
   * The map waits for a tap that answers a question: the stops of a round,
   * or where a door leads. Back presses the button of the bar that says so,
   * because on a phone that bar is all there is to leave. Read only while `inMap`.
   */
  picking: boolean
  /**
   * The map editor's bottom sheet is expanded. Read only while `inMap`:
   * the `Adw.ViewStack` keeps the editor page alive across switches, so
   * an open sheet on a hidden editor must not swallow World's back.
   */
  sheetOpen: boolean
  /** The mouse is moving a thing and has not let go of it. Read only while `inMap`. */
  movingThing: boolean
  /** Something is selected in the map editor. Read only while `inMap`. */
  hasSelection: boolean
  /** A tool that changes the map is taken, not "Select". Read only while `inMap`. */
  toolTaken: boolean
  /** "Find" led here, and nobody went anywhere else since: back leads to where they searched. */
  foundHere: boolean
  /** What is selected is still what "Find" led to. Read only with {@link foundHere}. */
  foundSelected: boolean
  /** The visible destination has a pushed detail page to pop. */
  pushedPage: boolean
}

/**
 * The one step this back takes. Callers perform it and report whether
 * they handled the gesture — `'none'` is the only answer that lets the
 * event travel on (to the shell's own back, or to nothing at all).
 *
 * `byEsc`: it was the Esc key. That one puts things away and never leaves
 * the map, because leaving ends its undo history: whoever presses it to get
 * rid of a tool would lose the way back.
 */
export function resolveBackStep(state: BackState, byEsc = false): BackStep {
  if (state.guest) return 'leave-guest'
  if (state.running) {
    if (state.paused) return 'leave-menu'
    if (state.skipOffered) return 'skip-scene'
    return state.questionLeavable ? 'leave-question' : 'stop-run'
  }
  if (state.sidebarOpen) return 'close-sidebar'
  if (state.inMap) {
    if (state.movingThing) return 'put-thing-back'
    if (state.picking) return 'end-pick'
    if (state.sheetOpen) return 'collapse-sheet'
    if (state.hasSelection && !(state.foundHere && state.foundSelected && !byEsc)) return 'clear-selection'
  }
  if (state.inMap && byEsc) return state.toolTaken ? 'put-tool-away' : 'none'
  if (state.foundHere) return 'leave-found'
  if (state.pushedPage) return 'pop-page'
  if (state.inMap) return 'leave-map'
  return 'none'
}

/**
 * Which destinations have a drilled-in detail page covering their list
 * (collapsed split views only), for {@link pushedPageFor}.
 */
export interface PushedPages {
  library: boolean
  game: boolean
}

/**
 * Whether the visible destination has a page to pop. Only the visible
 * one counts: `Adw.ViewStack` keeps every destination alive, so a Game
 * section left open must not swallow the Library's back.
 */
export function pushedPageFor(view: string, pages: PushedPages): boolean {
  if (view === 'library') return pages.library
  if (view === 'game') return pages.game
  return false
}
