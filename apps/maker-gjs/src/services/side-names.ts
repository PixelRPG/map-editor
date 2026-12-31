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
