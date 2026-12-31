import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { gettext as _ } from 'gettext'

import { discardChildren, signalsOf } from '../../utils/discard.ts'
import { appendCard } from '../../utils/flow-cards.ts'
import { SheetThumbnail, type SheetPart } from '../tiles/sheet-thumbnail.ts'

/** What one pack card shows. The host decides the state; the shelf only draws it. */
export interface StarterPackCard {
  id: string
  name: string
  /** One small line below the name; none when empty. */
  license: string
  /** `new`: a tap adds it · `attach`: a tap puts it on this map · `added`: already on this map. */
  state: 'new' | 'attach' | 'added'
  /** The pack's whole sheet. */
  preview: Gdk.Texture | null
  /** The part of the sheet the card shows; all of it without one. */
  cover?: SheetPart
  /** Somebody to meet. They wait behind a button, or they would bury the sheets one paints with. */
  figure?: boolean
}

export interface StarterPackShelfSignals extends Gtk.Box.SignalSignatures {
  'pack-selected': (packId: string) => void
}

const THUMB_WIDTH = 120
const THUMB_HEIGHT = 72

interface CardWidgets {
  button: Gtk.Button
  spinner: Adw.Spinner
  check: Gtk.Image
}

/**
 * The "Starter packs" shelf (REDESIGN § 6.5): a card per ready-made
 * tileset, two to a row on a phone. A tap emits `pack-selected` and the
 * host adds the pack; while it copies, {@link setBusy} swaps the card's
 * tick for a spinner and holds the other cards still.
 *
 * Hidden whole while it has no cards — an empty shelf is dead furniture.
 */
export class StarterPackShelf extends Gtk.Box {
  private _flow: Gtk.FlowBox
  private _figures: Gtk.FlowBox
  private _more: Gtk.Button
  private _heading: Gtk.Label
  private _cards = new Map<string, CardWidgets>()
  /** A pack already in the project is shown but cannot be tapped (the "Add graphics" choice). */
  lockAdded = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgStarterPackShelf',
        Properties: {
          heading: GObject.ParamSpec.string(
            'heading',
            'Heading',
            'What the shelf is called; "Starter packs" when nothing else is said',
            GObject.ParamFlags.READWRITE,
            '',
          ),
        },
        Signals: { 'pack-selected': { param_types: [GObject.TYPE_STRING] } },
      },
      StarterPackShelf,
    )
  }

  declare connect: GObject.SignalMethods<this, StarterPackShelfSignals>['connect']
  declare emit: GObject.SignalMethods<this, StarterPackShelfSignals>['emit']

  constructor() {
    super({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, visible: false })
    this._heading = new Gtk.Label({ label: _('Starter packs'), halign: Gtk.Align.START })
    this._heading.add_css_class('heading')
    this.append(this._heading)
    this._flow = cardFlow()
    this.append(this._flow)
    this._more = new Gtk.Button({ label: _('Show the figures'), margin_top: 6, visible: false })
    signalsOf(this._more).connect(this._more, 'clicked', () => this._showFigures())
    this.append(this._more)
    this._figures = cardFlow()
    this._figures.set_visible(false)
    this.append(this._figures)
  }

  get heading(): string {
    return this._heading?.get_label() ?? ''
  }

  set heading(value: string) {
    if (value) this._heading?.set_label(value)
  }

  /** Replace the cards. An empty list hides the shelf. */
  setCards(cards: readonly StarterPackCard[]): void {
    discardChildren(this._flow)
    discardChildren(this._figures)
    this._cards.clear()
    for (const card of cards) {
      const widgets = this._buildCard(card)
      this._cards.set(card.id, widgets)
      appendCard(card.figure ? this._figures : this._flow, widgets.button)
    }
    // Somebody who asked for them keeps them while the cards change below their finger.
    this._more.set_visible(cards.some(({ figure }) => figure) && !this._figures.get_visible())
    this._figures.set_visible(this._figures.get_visible() && this._figures.get_first_child() !== null)
    this.set_visible(cards.length > 0)
  }

  /** Show the spinner on one card and ignore taps until `null`. */
  setBusy(packId: string | null): void {
    for (const flow of [this._flow, this._figures]) flow.set_sensitive(packId === null)
    for (const [id, widgets] of this._cards) widgets.spinner.set_visible(id === packId)
    if (packId !== null) {
      const widgets = this._cards.get(packId)
      if (widgets) widgets.check.set_visible(false)
    }
  }

  /** The button goes, so the keys go on with the first of them. */
  private _showFigures(): void {
    this._figures.set_visible(true)
    this._figures.child_focus(Gtk.DirectionType.TAB_FORWARD)
    this._more.set_visible(false)
  }

  private _buildCard(card: StarterPackCard): CardWidgets {
    const thumb = new SheetThumbnail({ width: THUMB_WIDTH, height: THUMB_HEIGHT })
    thumb.setSheet(card.preview, card.cover)
    thumb.set_halign(Gtk.Align.CENTER)

    const name = new Gtk.Label({ label: card.name, ellipsize: Pango.EllipsizeMode.END, xalign: 0, hexpand: true })
    name.add_css_class('heading')
    const license = new Gtk.Label({
      label: card.license,
      visible: card.license !== '',
      xalign: 0,
      ellipsize: Pango.EllipsizeMode.END,
    })
    license.add_css_class('dim-label')
    license.add_css_class('caption')
    const text = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, hexpand: true })
    text.append(name)
    text.append(license)

    const check = new Gtk.Image({ icon_name: 'object-select-symbolic', visible: card.state === 'added' })
    const spinner = new Adw.Spinner({ visible: false })
    const foot = new Gtk.Box({ orientation: Gtk.Orientation.HORIZONTAL, spacing: 6, valign: Gtk.Align.CENTER })
    foot.append(text)
    foot.append(check)
    foot.append(spinner)

    const content = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 })
    content.set_margin_top(6)
    content.set_margin_bottom(6)
    content.set_margin_start(6)
    content.set_margin_end(6)
    content.append(thumb)
    content.append(foot)

    const button = new Gtk.Button({ child: content })
    button.add_css_class('card')
    button.set_tooltip_text(
      card.state === 'added'
        ? _('Paint with “%s”').replace('%s', () => card.name)
        : _('Add “%s” to this map').replace('%s', () => card.name),
    )
    if (this.lockAdded && card.state === 'added') {
      button.set_sensitive(false)
      button.set_tooltip_text(_('“%s” is already in this project').replace('%s', () => card.name))
    }
    signalsOf(button).connect(button, 'clicked', () => this.emit('pack-selected', card.id))
    return { button, spinner, check }
  }
}

function cardFlow(): Gtk.FlowBox {
  return new Gtk.FlowBox({
    selection_mode: Gtk.SelectionMode.NONE,
    homogeneous: true,
    min_children_per_line: 2,
    max_children_per_line: 4,
    column_spacing: 12,
    row_spacing: 12,
    valign: Gtk.Align.START,
  })
}
