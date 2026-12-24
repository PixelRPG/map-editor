import type { Engine } from '@pixelrpg/engine'

/** On a device with a touchscreen a run has its buttons from the first frame, not from the first tap. */
export function reportTouchscreen(
  engine: Pick<Engine, 'noteTouch'>,
  { maxTouchPoints }: Pick<Navigator, 'maxTouchPoints'>,
): void {
  if (maxTouchPoints > 0) engine.noteTouch()
}
