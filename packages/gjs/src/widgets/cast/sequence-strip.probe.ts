import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { AnimationFrame } from '@pixelrpg/engine'

import { SequenceStrip } from './sequence-strip.ts'

/** GTK-only; the spec loads this lazily. */

/** The picture buttons of the strip, in order (the steppers' buttons hold an icon, not a picture). */
function chipsOf(widget: Gtk.Widget): Gtk.Button[] {
  if (widget instanceof Gtk.Button) return widget.get_child() instanceof Gtk.Picture ? [widget] : []
  const chips: Gtk.Button[] = []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) chips.push(...chipsOf(child))
  return chips
}

/** Tap every picture of a strip once and report what that left behind. */
export function tapEveryPicture(frames: AnimationFrame[]): { sprites: number[]; selected: number; marked: number[] } {
  Adw.init()
  const strip = new SequenceStrip()
  strip.open({ id: 'walk-down', frames })
  for (let i = 0; i < frames.length; i++) chipsOf(strip)[i]?.emit('clicked')
  return {
    sprites: strip.frames.map((frame) => frame.spriteId),
    selected: strip.selectedIndex,
    marked: chipsOf(strip).flatMap((chip, i) => (chip.has_css_class('selected') ? [i] : [])),
  }
}
