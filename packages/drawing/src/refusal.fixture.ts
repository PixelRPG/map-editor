import { DrawingError } from './drawing.error.ts'

/** What `draw` was refused with, `null` when it was not. Anything but a {@link DrawingError} goes on. */
export function refusalOf(draw: () => unknown): DrawingError | null {
  try {
    draw()
    return null
  } catch (error) {
    if (error instanceof DrawingError) return error
    throw error
  }
}
