import Gdk from '@girs/gdk-4.0'
import type Gtk from '@girs/gtk-4.0'
import { describe, expect, it } from '@gjsify/unit'
import { hasTouchscreen } from './touch-seen.ts'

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
}
