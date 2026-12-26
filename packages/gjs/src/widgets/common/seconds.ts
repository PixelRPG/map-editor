import { gettext as _ } from 'gettext'

/** A time is stored in milliseconds, and read and typed in seconds. */

export const secondsOf = (ms: number): number => ms / 1000

export const millisecondsOf = (seconds: number): number => Math.round(seconds * 1000)

/** Places behind the point: two, or three for a time that would else change by being looked at. */
export const secondsDigits = (ms: number): number => (ms % 10 === 0 ? 2 : 3)

/** The bare number, as the language writes it. */
export const secondsNumber = (ms: number): string =>
  secondsOf(ms).toLocaleString(undefined, { maximumFractionDigits: 3 })

export const secondsText = (ms: number): string =>
  // Translators: %s is a number like 0.4.
  ms === 1000 ? _('1 second') : _('%s seconds').replace('%s', secondsNumber(ms))
