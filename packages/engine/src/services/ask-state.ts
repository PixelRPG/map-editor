import { type DialogueData, isPageRevealed } from './dialogue-state.ts'
import { type MenuPressInput, type MenuPressMemory, menuPresses, wrapRow } from './menu-press.ts'

/**
 * The `ask` answers as a state machine: highlight, move, pick, cancel.
 * Pure functions over {@link AskData}, so the whole flow is specified
 * without a scene, a canvas or a clock. No timer: a question waits for
 * as long as the player takes.
 */

/** The fields of `AskStateComponent` the machine reads and writes. */
export interface AskData extends MenuPressMemory {
  readonly count: number
  /** Index of the option a confirm would pick. */
  highlight: number
  /**
   * How many letters of the highlighted row are read, once the player has chosen
   * a row: a long one is open then, over the question if it must. `null` from
   * the start, or the question would be gone before it is read.
   */
  read: number | null
  /** The option a cancel picks, or `null` when the player cannot back out. */
  readonly cancelIndex: number | null
}

/** The text box that carries the prompt, as far as the rows need to know. */
export type AskBoxData = DialogueData & { readonly hold: boolean }

/**
 * Are the rows visible and live? Only once the prompt's last page is fully
 * revealed: before that the box is an ordinary text box, and a confirm
 * finishes the reveal instead of picking.
 */
export function optionsOpen(box: AskBoxData): boolean {
  return box.hold && box.page + 1 >= box.pages.length && isPageRevealed(box)
}

/**
 * A fresh answer state. Confirm and cancel start as "held", and so
 * does a direction: the press that revealed the last page, or that chose the
 * answer this question stands in, must be released before it can do more.
 */
export function newAskData(count: number, cancelIndex: number | null): AskData {
  return { count, highlight: 0, read: null, cancelIndex, confirmWasHeld: true, cancelWasHeld: true, menuWas: null }
}

/** Which rows are shown shortened, as the layout on the screen has them. */
export interface AskRowsShown {
  /** `AskLayout.next`: where the highlighted row goes on, `null` = its end is on the screen. */
  readonly next: number | null
  /** Not every answer of this question can be whole at the same time. */
  readonly isLong: boolean
}

const ALL_WHOLE: AskRowsShown = { next: null, isLong: false }

/**
 * One tick of input. Up/down move the highlight once per press (wrapping);
 * a confirm press picks it; a cancel press picks the cancel option when
 * there is one. Returns the picked index, or `null`. A shortened row is
 * read on by each confirm, and picked once its end is on the screen.
 */
export function stepAsk(data: AskData, input: MenuPressInput, shown = ALL_WHOLE): number | null {
  const { move, confirm, cancel } = menuPresses(data, input)
  if (move !== 0) {
    data.highlight = wrapRow(data.highlight, move, data.count)
    data.read = 0
  } else if (confirm) return take(data, shown)
  if (cancel && data.cancelIndex !== null) return data.cancelIndex
  return null
}

/**
 * A tap on `row`. It picks that row; where answers are too long to be all
 * whole, the first tap only chooses. The rows get other heights then, and a
 * finger that taps twice must not take what it has not read.
 */
export function tapAsk(data: AskData, row: number, shown: AskRowsShown): number | null {
  if (row === data.highlight || !shown.isLong) {
    data.highlight = row
    return take(data, shown)
  }
  data.highlight = row
  data.read = 0
  return null
}

/** The highlighted row, or `null` where more of it is to be read first. */
function take(data: AskData, { next }: AskRowsShown): number | null {
  if (next === null) return data.highlight
  data.read = data.read === null ? 0 : next
  return null
}
