import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

import { hasTouchscreen } from '../widgets/engine/touch-seen.ts'

/** Whether the last press was a finger; `null` before the first one. */
let lastWasFinger: boolean | null = null
const listeners = new Set<() => void>()

/** Take note of what a press was made with; `null`: as before the first one. */
export function noteInput(finger: boolean | null): void {
  if (finger === lastWasFinger) return
  lastWasFinger = finger
  for (const listener of [...listeners]) listener()
}

/** Call `listener` whenever the person changes between mouse and finger. Returns what ends it. */
export function onInputChanged(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/**
 * Follow the presses in `window`. A laptop with a touchscreen has both, so what
 * is plugged in says little: the last press counts. Only presses, because a
 * handler for every move of the mouse costs more than a hint is worth.
 */
export function watchInput(window: Gtk.Widget): void {
  const press = new Gtk.GestureClick({ button: 0, propagationPhase: Gtk.PropagationPhase.CAPTURE })
  press.connect('pressed', () => {
    noteInput(press.get_current_event_device()?.get_source() === Gdk.InputSource.TOUCHSCREEN)
  })
  window.add_controller(press)
}

/** Whether the last press in the window was a finger, `null` before the first one. */
export function lastPressWasFinger(): boolean | null {
  return lastWasFinger
}

/** Whether the person works with a finger: the last press says so, before the first one the device. */
export function usesFinger(widget: Gtk.Widget): boolean {
  return lastWasFinger ?? hasTouchscreen(widget)
}

/** The hint for what the person uses: a mouse clicks and drags, a finger taps and holds. */
export function forInput(widget: Gtk.Widget, words: { mouse: string; finger: string }): string {
  return usesFinger(widget) ? words.finger : words.mouse
}
