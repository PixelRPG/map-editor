import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Engine as ExcaliburEngine } from '@pixelrpg/engine'
import { FrameRest } from './frame-rest.ts'
import { StillPicture } from './still-picture.ts'

/** The two calls of a browser window Excalibur draws by. */
interface Screen {
  requestAnimationFrame(frame: (time: number) => void): number
  cancelAnimationFrame(id: number): void
}

/**
 * Let `engine` rest while a map stands still in the editor, see {@link FrameRest}.
 * Install it over the calls of the canvas and before the clock starts.
 * `makeCurrent` makes the graphics context of that canvas the current one.
 * An event of the engine wakes it, and whoever has {@link watchInput} call `wake`.
 */
export function restWhenStill(
  engine: ExcaliburEngine,
  gl: WebGL2RenderingContext,
  screen: Screen,
  makeCurrent: () => unknown,
): { wake(): void; close(): void } {
  const picture = new StillPicture(gl)
  const { requestAnimationFrame, cancelAnimationFrame } = screen
  const mayRest = () => !engine.isRuntimeMode()
  const rest = new FrameRest({
    request: (frame) => requestAnimationFrame(frame),
    cancel: (id) => cancelAnimationFrame(id),
    later: (ms, callback) => {
      const timer = setTimeout(callback, ms)
      return () => clearTimeout(timer)
    },
    now: () => GLib.get_monotonic_time() / 1000,
    isStill: () => {
      const isStill = picture.endFrame()
      picture.isWatching = mayRest()
      return isStill
    },
    mayRest,
    untilNextPicture: () => engine.untilNextPicture(),
  })
  const own: Screen = {
    requestAnimationFrame: (frame) => {
      // Excalibur asks first and draws then, and its very first frame does not come from the canvas:
      // it was drawn into the graphics context of GTK itself.
      makeCurrent()
      return rest.request(frame)
    },
    cancelAnimationFrame: (id) => rest.cancel(id),
  }
  Object.assign(screen, own)
  const wake = () => rest.wake()
  const listening = { emit: wake } as unknown as Parameters<typeof engine.events.pipe>[0]
  engine.events.pipe(listening)
  return {
    wake,
    close: () => {
      engine.events.unpipe(listening)
      rest.drop()
      picture.close()
      // The next editor may have put its own there by now.
      if (screen.requestAnimationFrame === own.requestAnimationFrame)
        Object.assign(screen, { requestAnimationFrame, cancelAnimationFrame })
    },
  }
}

/** Report whatever comes in through `root`, before anybody in it hears of it. */
export function watchInput(root: Gtk.Widget, onInput: () => void): Gtk.EventControllerLegacy {
  const controller = new Gtk.EventControllerLegacy()
  controller.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
  controller.connect('event', () => {
    onInput()
    return false
  })
  root.add_controller(controller)
  return controller
}
