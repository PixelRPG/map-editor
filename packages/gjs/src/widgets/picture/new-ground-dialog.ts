import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { GroundEdge, type Picture } from '@pixelrpg/drawing'
import { gettext as _, pgettext } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { usesFinger } from '../../utils/input-kind.ts'
import { enterPressesBlue } from '../common/enter-presses.ts'
import { EdgeView } from './edge-view.ts'
import type { PicturePart } from './picture-part.ts'

/** No wider than a phone: the height is taken at this width, and a name on two lines there would be cut off. */
const DIALOG_WIDTH = 360

/** Every look an edge can have, the one most want first: it is chosen already. */
const EDGES: readonly { readonly edge: GroundEdge; name(): string }[] = [
  // Translators: the edge of a kind of ground, as of grass or sand: a little ragged.
  { edge: GroundEdge.Soft, name: () => _('Soft') },
  // Translators: the edge of a kind of ground is a row of little stones.
  { edge: GroundEdge.Stones, name: () => _('Stones') },
  // Translators: the edge of a kind of ground is one dark line.
  { edge: GroundEdge.Line, name: () => _('Dark line') },
]

export interface NewGroundQuestion {
  /** What it is called where nobody says anything else. */
  readonly name: string
  /** What the game has below it. */
  readonly ground: PicturePart | null
  /** Two by two tiles of it with that edge. */
  pictureOf(edge: GroundEdge): Picture
}

export interface NewGroundAnswer {
  readonly name: string
  readonly edge: GroundEdge
}

/** Ask what a ground is called that somebody drew, and what its edge looks like. `null`: back to the drawing. */
export function presentNewGround(
  parent: Gtk.Widget,
  { name, ground, pictureOf }: NewGroundQuestion,
): Promise<NewGroundAnswer | null> {
  return new Promise((resolve) => {
    const row = new Adw.EntryRow({ title: _('Name'), text: name })
    const names = new Adw.PreferencesGroup()
    names.add(row)
    const edges = new Gtk.Box({ spacing: 6, homogeneous: true })
    const cards = EDGES.map(({ edge, name: words }) => ({
      edge,
      card: edgeCard(new EdgeView(pictureOf(edge), ground), words()),
    }))
    for (const { card } of cards) {
      if (card !== cards[0].card) card.set_group(cards[0].card)
      edges.append(card)
    }
    cards[0].card.set_active(true)
    const heading = new Gtk.Label({ label: _('Edge'), xalign: 0, cssClasses: ['heading'] })
    edges.update_property([Gtk.AccessibleProperty.LABEL], [heading.label])
    const content = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 })
    content.set_margin_top(6)
    for (const side of ['marginBottom', 'marginStart', 'marginEnd'] as const) content[side] = 12
    for (const part of [names, heading, edges]) content.append(part)

    const done = new Gtk.Button({
      label: pgettext('drawing', 'Done'),
      halign: Gtk.Align.CENTER,
      cssClasses: ['suggested-action', 'pill'],
    })
    done.set_margin_top(6)
    done.set_margin_bottom(12)
    const view = new Adw.ToolbarView({
      content: new Gtk.ScrolledWindow({
        child: content,
        hscrollbarPolicy: Gtk.PolicyType.NEVER,
        propagateNaturalHeight: true,
      }),
    })
    view.add_top_bar(new Adw.HeaderBar())
    // Always in sight, however low the window is.
    view.add_bottom_bar(done)
    const dialog = enterPressesBlue(
      new Adw.Dialog({ title: _('Your new ground'), contentWidth: DIALOG_WIDTH, child: view }),
    )
    let answer: NewGroundAnswer | null = null
    signalsOf(done).connect(done, 'clicked', () => {
      const edge = cards.find(({ card }) => card.get_active())?.edge ?? GroundEdge.Soft
      answer = { name: row.get_text().trim() || name, edge }
      dialog.close()
    })
    signalsOf(dialog).connect(dialog, 'closed', () => resolve(answer))
    // The keyboard of a phone would cover the edges.
    dialog.set_focus(usesFinger(parent) ? cards[0].card : row)
    dialog.present(parent)
  })
}

function edgeCard(view: EdgeView, name: string): Gtk.ToggleButton {
  const tick = new Gtk.Image({
    iconName: 'object-select-symbolic',
    halign: Gtk.Align.END,
    valign: Gtk.Align.END,
    cssClasses: ['look-tick'],
  })
  const picture = new Gtk.Overlay({ child: view })
  picture.add_overlay(tick)
  const child = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 })
  child.append(picture)
  child.append(new Gtk.Label({ label: name, wrap: true, justify: Gtk.Justification.CENTER }))
  const card = new Gtk.ToggleButton({ child, cssClasses: ['look-card'] })
  const show = () => tick.set_visible(card.get_active())
  signalsOf(card).connect(card, 'notify::active', show)
  show()
  return card
}
