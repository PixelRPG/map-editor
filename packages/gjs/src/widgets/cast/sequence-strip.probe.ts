import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { AnimationFrame } from '@pixelrpg/engine'

import { SequenceStrip } from './sequence-strip.ts'

/** GTK-only; the spec loads this lazily. */

/** The picture buttons of the strip in order, without the "+" behind them. */
export function chipsOf(strip: SequenceStrip): Gtk.ToggleButton[] {
  const chips: Gtk.ToggleButton[] = []
  for (let child = strip.get_first_child(); child?.get_next_sibling(); child = child.get_next_sibling()) {
    chips.push(child as Gtk.ToggleButton)
  }
  return chips
}

/** Show lists one after another in one strip and read the last one back. */
export function showLists(lists: AnimationFrame[][], selected: number, playing: number) {
  Adw.init()
  const strip = new SequenceStrip()
  for (const frames of lists) strip.setFrames(frames)
  strip.select(selected)
  strip.setPlaying(playing)
  const chips = chipsOf(strip)
  return {
    widths: chips.map((chip) => chip.get_child()?.get_size_request()[0] ?? 0),
    selected: chips.flatMap((chip, i) => (chip.active ? [i] : [])),
    playing: chips.flatMap((chip, i) => (chip.has_css_class('playing') ? [i] : [])),
  }
}
