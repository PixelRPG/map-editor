import Gdk from '@girs/gdk-4.0'
import type Gtk from '@girs/gtk-4.0'
import { describe, expect, it } from '@gjsify/unit'
import { hasTouchscreen, pressedBy } from './touch-seen.ts'

/** A widget on a display whose seat can do `capabilities`; `null` = a display without a seat. */
const on = (capabilities: Gdk.SeatCapabilities | null) =>
  ({
    get_display: () => ({
      get_default_seat: () => (capabilities === null ? null : { get_capabilities: () => capabilities }),
    }),
  }) as unknown as Gtk.Widget

export default async () => {
  await describe('hasTouchscreen', async () => {
    await it('goes by what the seat can do', async () => {
      const { POINTER, KEYBOARD, TOUCH } = Gdk.SeatCapabilities
      expect(hasTouchscreen(on(POINTER | KEYBOARD | TOUCH))).toBe(true)
      expect(hasTouchscreen(on(POINTER | KEYBOARD))).toBe(false)
      expect(hasTouchscreen(on(null))).toBe(false)
    })
  })

  await describe('pressedBy', async () => {
    await it('tells a finger from a mouse, also where a touch comes as a click', async () => {
      const event = (type: Gdk.EventType, source: Gdk.InputSource) =>
        ({ get_event_type: () => type, get_device: () => ({ get_source: () => source }) }) as unknown as Gdk.Event
      const { TOUCH_BEGIN, BUTTON_PRESS, MOTION_NOTIFY } = Gdk.EventType
      const { TOUCHSCREEN, MOUSE, TOUCHPAD } = Gdk.InputSource
      expect(pressedBy(event(TOUCH_BEGIN, TOUCHSCREEN))).toBe(true)
      expect(pressedBy(event(BUTTON_PRESS, TOUCHSCREEN))).toBe(true)
      expect(pressedBy(event(BUTTON_PRESS, MOUSE))).toBe(false)
      expect(pressedBy(event(BUTTON_PRESS, TOUCHPAD))).toBe(false)
      expect(pressedBy(event(MOTION_NOTIFY, MOUSE))).toBe(null)
    })
  })
}
