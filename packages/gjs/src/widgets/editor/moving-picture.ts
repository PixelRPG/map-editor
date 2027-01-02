import type Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import type { AnimationFrame } from '@pixelrpg/engine'

import { inTurn } from '../../sprite/moving/in-turn.ts'
import { whileSeen } from '../../sprite/moving/while-seen.ts'
import type { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { signalsOf } from '../../utils/discard.ts'
import { framePaintable } from '../cast/frame-paintable.ts'

/** An animation as a small picture that moves while somebody can see it; still for whoever wants less motion. */
export function movingPicture(
  sheet: GdkSpriteSetResource | null,
  frames: readonly AnimationFrame[],
  size: number,
): Gtk.Image {
  const image = new Gtk.Image({ pixelSize: size, valign: Gtk.Align.CENTER })
  const shown = frames.flatMap((frame) => {
    const paintable = framePaintable(sheet, frame)
    return paintable ? [{ paintable, ms: frame.duration ?? 0 }] : []
  })
  if (shown.length === 0) image.set_from_icon_name('image-x-generic-symbolic')
  else image.set_from_paintable(shown[0].paintable)
  if (shown.length < 2) return image

  const show = (paintable: Gdk.Paintable) => {
    if (image.get_paintable() !== paintable) image.set_from_paintable(paintable)
  }
  const moving = whileSeen(image, {
    show(ms) {
      const turn = inTurn(shown, ms)
      if (!turn) return Number.POSITIVE_INFINITY
      show(turn.now.paintable)
      return turn.untilNext
    },
    rest: () => show(shown[0].paintable),
  })
  const signals = signalsOf(image)
  signals.connect(image, 'map', () => moving.begin())
  signals.connect(image, 'unmap', () => moving.end())
  signals.onEnd(() => moving.end())
  return image
}
