import type { Engine } from '@pixelrpg/engine'

/** On a device with a touchscreen a run has its buttons from the first frame, until a mouse or a key plays it. */
export function reportTouchscreen(
  engine: Pick<Engine, 'noteTouchscreen'>,
  { maxTouchPoints }: Pick<Navigator, 'maxTouchPoints'>,
): void {
  if (maxTouchPoints > 0) engine.noteTouchscreen()
}

/** In CSS pixels: from here on Android speaks of a tablet. */
const TABLET_FROM = 600

/** Whether this is a small screen for fingers, held either way. The words of a game are tiny there. */
export function isPhone(
  { innerWidth, innerHeight }: Pick<Window, 'innerWidth' | 'innerHeight'>,
  { maxTouchPoints }: Pick<Navigator, 'maxTouchPoints'>,
): boolean {
  return maxTouchPoints > 0 && Math.min(innerWidth, innerHeight) < TABLET_FROM
}
