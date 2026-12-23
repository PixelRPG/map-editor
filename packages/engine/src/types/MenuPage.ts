import type { LocalizedText } from './data/LocalizedText.ts'

/** One line a player can pick. What it does follows from the ids of page and row, never from the row itself. */
export interface MenuRow {
  /** Unique on its page. */
  readonly id: string
  readonly label: LocalizedText
  /** Why it cannot be picked now, shown under the label. Absent = it can. */
  readonly disabled?: LocalizedText
}

/**
 * One screen of a menu, as plain data: no callback, nothing measured and
 * nothing in one language only, so it can be compared and written down.
 */
export interface MenuPage {
  readonly id: string
  readonly title?: LocalizedText
  readonly rows: readonly MenuRow[]
  /**
   * The row a cancel picks. Absent, a cancel leads back to the page below,
   * and does nothing on the lowest one.
   */
  readonly cancel?: string
  /** Index of the row a confirm picks; the one field that changes while the page is open. */
  cursor: number
}
