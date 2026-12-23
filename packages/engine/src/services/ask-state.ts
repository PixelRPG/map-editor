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
 * A fresh answer state. Confirm and cancel start as "held": the press
 * that revealed the last page must be released before it can pick.
 */
export function newAskData(count: number, cancelIndex: number | null): AskData {
  return { count, highlight: 0, cancelIndex, confirmWasHeld: true, cancelWasHeld: true, menuWas: 0 }
}

/**
 * One tick of input. Up/down move the highlight once per press (wrapping);
 * a confirm press picks it; a cancel press picks the cancel option when
 * there is one. Returns the picked index, or `null`.
 */
export function stepAsk(data: AskData, input: MenuPressInput): number | null {
  const { move, confirm, cancel } = menuPresses(data, input)
  data.highlight = wrapRow(data.highlight, move, data.count)
  if (confirm) return data.highlight
  if (cancel && data.cancelIndex !== null) return data.cancelIndex
  return null
}
