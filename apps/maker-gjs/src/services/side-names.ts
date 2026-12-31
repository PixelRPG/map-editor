import { pgettext } from 'gettext'

import { FigureSide } from './figure-ways.ts'

/** What a picture of a figure shows, on a small button. */
export function nameOfSide(side: FigureSide): string {
  switch (side) {
    case FigureSide.Front:
      // Translators: what a picture shows, on a small button: somebody seen from the front.
      return pgettext('side of a figure', 'Front')
    case FigureSide.Side:
      // Translators: what a picture shows, on a small button: somebody seen from the side.
      return pgettext('side of a figure', 'Side')
    case FigureSide.Left:
      // Translators: what a picture shows, on a small button: somebody who looks to the left.
      return pgettext('side of a figure', 'Left')
    case FigureSide.Right:
      // Translators: what a picture shows, on a small button: somebody who looks to the right.
      return pgettext('side of a figure', 'Right')
    case FigureSide.Back:
      // Translators: what a picture shows, on a small button: somebody seen from behind.
      return pgettext('side of a figure', 'Back')
  }
}

/** One of the pictures of a side: standing first, then the steps. */
export function nameOfStep(at: number): string {
  // Translators: a picture of somebody who stands still, on a small button beside "Step 1" and "Step 2".
  if (at === 0) return pgettext('picture of a figure', 'Stand')
  // Translators: a picture of somebody who walks, on a small button. %d is 1 for one foot, 2 for the other.
  return pgettext('picture of a figure', 'Step %d').replace('%d', String(at))
}
