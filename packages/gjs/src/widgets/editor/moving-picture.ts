import type Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { AnimationFrame } from '@pixelrpg/engine'

import type { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { signalsOf } from '../../utils/discard.ts'
import { framePaintable } from '../cast/frame-paintable.ts'

/** No picture goes by faster than an eye can follow. */
const MIN_FRAME_MS = 40

/** An animation as a small picture that moves while it is on screen; still for whoever wants less motion. */
export function movingPicture(
  sheet: GdkSpriteSetResource | null,
  frames: readonly AnimationFrame[],
  size: number,
): Gtk.Image {
  const image = new Gtk.Image({ pixelSize: size, valign: Gtk.Align.CENTER })
  const shown = frames.flatMap((frame) => {
    const paintable = framePaintable(sheet, frame)
    return paintable ? [{ paintable, duration: Math.max(MIN_FRAME_MS, frame.duration ?? 0) }] : []
  })
  const show = (paintable: Gdk.Paintable) => image.set_from_paintable(paintable)
  if (shown.length === 0) image.set_from_icon_name('image-x-generic-symbolic')
  else show(shown[0].paintable)
  if (shown.length < 2) return image

  let timer = 0
  let at = 0
  const stop = () => {
    if (timer !== 0) GLib.source_remove(timer)
    timer = 0
  }
  const next = () => {
    timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, shown[at].duration, () => {
      at = (at + 1) % shown.length
      show(shown[at].paintable)
      next()
      return GLib.SOURCE_REMOVE
    })
  }
  const signals = signalsOf(image)
  signals.connect(image, 'map', () => {
    stop()
    if (image.get_settings().gtk_enable_animations) next()
  })
  signals.connect(image, 'unmap', stop)
  signals.onEnd(stop)
  return image
}
