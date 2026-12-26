import type { Engine } from '@pixelrpg/engine'

/** On a device with a touchscreen a run has its buttons from the first frame, until a mouse or a key plays it. */
export function reportTouchscreen(
  engine: Pick<Engine, 'noteTouchscreen'>,
  { maxTouchPoints }: Pick<Navigator, 'maxTouchPoints'>,
): void {
  if (maxTouchPoints > 0) engine.noteTouchscreen()
}
