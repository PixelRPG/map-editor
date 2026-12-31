import type Gtk from '@girs/gtk-4.0'
import {
  FIRST_LINE_NAME,
  GONE_PICTURE_NAME,
  openNamed,
  PRESENCE_ROW_NAME,
  revealNamed,
  revealWords,
  START_BUTTON_NAME,
  stateRowName,
} from '@pixelrpg/gjs'

import { type LinkRow, listedRowName } from '../services/link-row.ts'

/** The name of the widget a link means; `null` for a text, a row that opens, and a step, which is there already. */
function nameOf(row: LinkRow): string | null {
  switch (row.kind) {
    case 'picture':
      return GONE_PICTURE_NAME
    case 'state':
      return stateRowName(row.state)
    case 'presence':
      return PRESENCE_ROW_NAME
    case 'start':
      return START_BUTTON_NAME
    case 'words':
      return FIRST_LINE_NAME
    default:
      return null
  }
}

/**
 * Lead somebody to the row a link means, on the page or in the step it has just
 * opened (`root`, asked again until the row is there), unless they went on meanwhile.
 */
export function revealRow(row: LinkRow, root: () => Gtk.Widget | null, isStillHere: () => boolean): void {
  if (row.kind === 'text') revealWords(root, row.words, isStillHere)
  else if (row.kind === 'listed') openNamed(root, listedRowName(row.id), isStillHere)
  else {
    const name = nameOf(row)
    if (name) revealNamed(root, name, isStillHere)
  }
}
