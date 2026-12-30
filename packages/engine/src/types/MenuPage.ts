import type { SkinIcon } from '../services/skin-sheet.ts'
import type { LocalizedText } from './data/LocalizedText.ts'

/** One picture of a sheet of the project. */
export interface SpriteRef {
  readonly spriteSetId: string
  readonly spriteId: number
}

/** A line under the label of a row. */
export interface MenuDetail {
  readonly icon?: SkinIcon
  readonly text: LocalizedText
}

/** A step out of some, drawn as that many blocks, or a word that stands for a choice. */
export type MenuValue = { readonly level: number; readonly of: number } | { readonly text: LocalizedText }

/** One line a player can pick. What it does follows from the ids of page and row, never from the row itself. */
export interface MenuRow {
  /** Unique on its page. */
  readonly id: string
  readonly label: LocalizedText
  /** A small picture before the label. */
  readonly picture?: SpriteRef
  /** The number of the player it is about: the plate of their ring stands where a picture would. */
  readonly player?: number
  /** `text` is there to be read: no button, and nothing to pick. Absent = a button. */
  readonly kind?: 'text'
  /** Words for a moment only, till an answer comes that may make it a button: the cursor stays on it. */
  readonly isWaiting?: true
  /**
   * What left and right change, shown between two arrows. Such a row is not
   * picked: a press on its left or right half is one to that side.
   */
  readonly value?: MenuValue
  /** What else there is to know about it, a line each. */
  readonly details?: readonly MenuDetail[]
  /**
   * A picture for the camera of a phone, over or beside the words of a `text`
   * row: its rows from the top, `#` for a dark field. An empty detail leaves a
   * line free there. Where it does not fit, `instead` stands in place of the label.
   */
  readonly square?: { readonly fields: readonly string[]; readonly instead: LocalizedText }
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
  /** The player whose page it is, with their number while several play: its plate stands beside the title. */
  readonly of?: { readonly playerId: string; readonly number: number }
  readonly rows: readonly MenuRow[]
  /**
   * The row a cancel picks. Absent, a cancel leads back to the page below,
   * and does nothing on the lowest one.
   */
  readonly cancel?: string
  /**
   * The row that leads on from a page there is only to read: a confirm that
   * picks nothing else and a tap anywhere pick it, once the last row has been
   * on screen. Until then they show the next rows.
   */
  readonly onward?: string
  /** Nobody asked for it, so the player's hands are still in the game: at first it hears nothing at all. */
  readonly comesByItself?: true
  /** Index of the row a confirm picks; the one field that changes while the page is open. */
  cursor: number
}
