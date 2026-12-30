/** The variable of the environment that lets other programs drive this app: `PIXELRPG_CONTROL=1`. */
export const CONTROL_VARIABLE = 'PIXELRPG_CONTROL'

/**
 * Whether `org.pixelrpg.maker.Control` may be on the session bus. It opens any
 * file and runs any action for whoever calls, so an app that somebody just
 * starts has no such door; only developers and the checks ask for it.
 */
export function isControlAskedFor(value: string | null): boolean {
  return value === '1'
}
