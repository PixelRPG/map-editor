/** The widget half of `new-figure-dialog.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { appendCard } from '@pixelrpg/gjs'

import { figureKinds } from '../../services/new-figure.ts'
import { cardGrid, choiceCard } from '../objects/choice-card.ts'
import type { FigureCard } from '../objects/figure-choice.ts'
import { type NewFigureAnswers, presentNewFigureDialog } from './new-figure-dialog.ts'

export { hasDisplay } from '../display.probe.ts'

function all<T extends Gtk.Widget>(root: Gtk.Widget, is: (widget: Gtk.Widget) => widget is T): T[] {
  const found = is(root) ? [root] : []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) found.push(...all(child, is))
  return found
}

const isLabel = (widget: Gtk.Widget): widget is Gtk.Label => widget instanceof Gtk.Label
const isButton = (widget: Gtk.Widget): widget is Gtk.Button => widget instanceof Gtk.Button

/** Take the card `card`, then press Create at once: what is made. */
export function madeAtOnce(card: string, looks: readonly string[]) {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.present()
  const picture = Gdk.Paintable.new_empty(16, 16)
  const cards: FigureCard[] = looks.map((id) => ({ id, label: id, picture }))
  let made: NewFigureAnswers | null = null
  const options = {
    kinds: figureKinds(true),
    existingNames: [],
    looksOf: () => cards,
    askOwnPicture: () => {},
    drawOwnLook: () => {},
  }
  presentNewFigureDialog(window, options, (answers) => {
    made = answers
  })
  const says = (words: string) => (button: Gtk.Button) => all(button, isLabel).some(({ label }) => label === words)
  all(window, isButton).find(says(card))?.emit('clicked')
  all(window, isButton).find(says('Create'))?.emit('clicked')
  window.destroy()
  return made as NewFigureAnswers | null
}

/** How wide a grid of cards with these `names` is at least. */
export function gridNeeds(names: readonly string[]): number {
  const grid = cardGrid()
  for (const label of names)
    appendCard(
      grid,
      choiceCard({ label, description: 'Comes along.', image: new Gtk.Image() }, () => {}),
    )
  return grid.measure(Gtk.Orientation.HORIZONTAL, -1)[0]
}
