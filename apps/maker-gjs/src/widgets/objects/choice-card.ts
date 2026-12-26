import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { signalsOf } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

/** What a card says, `label` and `description` as msgids. */
export interface ChoiceCard {
  readonly label: string
  readonly description: string
  readonly image: Gtk.Widget
  /** Something else that comes with the choice, translated already. */
  readonly note?: string
}

/** The grid of a chooser's first page; the cards go in through `appendCard`. */
export function cardGrid(): Gtk.FlowBox {
  return new Gtk.FlowBox({
    selectionMode: Gtk.SelectionMode.NONE,
    minChildrenPerLine: 2,
    maxChildrenPerLine: 2,
    columnSpacing: 12,
    rowSpacing: 12,
    homogeneous: true,
    marginTop: 12,
    marginBottom: 12,
    marginStart: 12,
    marginEnd: 12,
  })
}

/**
 * One choice as a card with a picture, a name and a sentence: the welcome
 * view's pattern (a `card` button holding a vertical box), so all places that
 * offer "start from this" look like one idea.
 */
export function choiceCard({ label, description, image, note }: ChoiceCard, onClick: () => void): Gtk.Button {
  const button = new Gtk.Button({ cssClasses: ['card'] })
  const box = new Gtk.Box({
    orientation: Gtk.Orientation.VERTICAL,
    spacing: 6,
    marginTop: 12,
    marginBottom: 12,
    marginStart: 12,
    marginEnd: 12,
  })
  box.append(image)
  box.append(line(_(label), ['heading']))
  box.append(line(_(description), ['caption', 'dim-label']))
  if (note) box.append(line(note, ['caption', 'accent']))
  button.set_child(box)
  signalsOf(button).connect(button, 'clicked', onClick)
  return button
}

function line(label: string, cssClasses: string[]): Gtk.Label {
  // One long word breaks where the letters are very large, or the card is wider than a phone.
  const wrapMode = Pango.WrapMode.WORD_CHAR
  return new Gtk.Label({ label, halign: Gtk.Align.START, xalign: 0, wrap: true, wrapMode, cssClasses })
}
