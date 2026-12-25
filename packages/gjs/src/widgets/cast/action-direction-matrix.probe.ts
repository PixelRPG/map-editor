import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { CharacterAnimation } from '@pixelrpg/engine'

import { ActionDirectionMatrix } from './action-direction-matrix.ts'

/** GTK-only; the spec loads this lazily. */

function buttonsIn(widget: Gtk.Widget): Gtk.Button[] {
  const own = widget instanceof Gtk.Button ? [widget] : []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) own.push(...buttonsIn(child))
  return own
}

/** What the page offers to mirror for `animations`, and what it asks for when each is tapped. */
export function mirrorOffers(animations: CharacterAnimation[]): { labels: string[]; asked: string[] } {
  Adw.init()
  const matrix = new ActionDirectionMatrix()
  matrix.setCharacter({ id: 'bird', name: 'Bird', kind: 'hero', spriteSetId: 'bird', animations })
  const asked: string[] = []
  matrix.connect('mirror-requested', (_m: ActionDirectionMatrix, side: string) => {
    asked.push(side)
  })
  const offered = buttonsIn(matrix).flatMap((button) => {
    const content = button.get_child()
    return button.get_visible() && content instanceof Adw.ButtonContent ? [{ button, label: content.get_label() }] : []
  })
  for (const { button } of offered) button.emit('clicked')
  return { labels: offered.map(({ label }) => label), asked }
}
