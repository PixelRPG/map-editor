import { gettext as _ } from 'gettext'

import { secondsNumber } from './seconds.ts'

/** A time as one reads it: "0.4 seconds". */
export const secondsText = (ms: number): string =>
  // Translators: %s is a number like 0.4.
  ms === 1000 ? _('1 second') : _('%s seconds').replace('%s', () => secondsNumber(ms))
