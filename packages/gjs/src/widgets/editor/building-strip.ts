import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { discardChildren, discardToggles, signalsOf } from '../../utils/discard.ts'
import { appendCard } from '../../utils/flow-cards.ts'
import type { ReadyMadeCard } from './brush-finder.ts'

/** A part of the building in the hand, and the colours it can have. */
export interface BuildingColourRow {
  readonly id: string
  readonly name: string
  /** The same list each time, or its pictures are made anew. */
  readonly colours: readonly { readonly name: string; readonly paintable: Gdk.Paintable | null }[]
  /** Which of them it has. */
  readonly chosen: number
}

/** The building in the hand, for the page. */
export interface HeldBuilding {
  readonly id: string
  readonly parts: readonly BuildingColourRow[]
}

/** What the strip asks of the page it is on. */
export interface BuildingStripPage {
  onTake(id: string): void
  onColour(part: string, colour: number): void
  /** The body of a chip, as the chips beside it have one. */
  chip(picture: Gtk.Widget, name: string): Gtk.Widget
}

const COLOUR_PX = 20

/** In the list of all of them, where a picture has to tell a castle from a house. */
const CARD_PX = 64
const CARDS_IN_A_ROW = 2

/**
 * The buildings one pulls to any size on the map, as chips, and the colours of the one in the hand.
 * Where there is little room only the last used one is a chip, and {@link more} opens all of them.
 */
export class BuildingStrip {
  /** The chips, and the button for the rest. */
  readonly row = new Gtk.Box({ spacing: 6 })
  readonly chips = new Adw.ToggleGroup({ canShrink: false, halign: Gtk.Align.START })
  /** On show only while a building is in the hand. */
  readonly colours = new Gtk.Box({
    spacing: 6,
    homogeneous: true,
    hexpand: true,
    cssClasses: ['building-colours'],
  })
  private readonly _all = new Gtk.FlowBox({
    selectionMode: Gtk.SelectionMode.NONE,
    homogeneous: true,
    minChildrenPerLine: CARDS_IN_A_ROW,
    maxChildrenPerLine: CARDS_IN_A_ROW,
  })
  private readonly _more = new Gtk.MenuButton({
    label: _('Buildings'),
    valign: Gtk.Align.CENTER,
    popover: new Gtk.Popover({ child: this._all }),
  })
  private _cards: readonly ReadyMadeCard[] = []
  /** The one that was in the hand last. */
  private _last: string | null = null
  private _isSmall = false
  private _picturePx = 0
  private _held: HeldBuilding | null = null
  /** Set while the page writes, so that nothing is taken by it. */
  private _echo = false

  constructor(private readonly _page: BuildingStripPage) {
    this.chips.update_property([Gtk.AccessibleProperty.LABEL], [_('Buildings')])
    this.chips.connect('notify::active-name', () => {
      const id = this.chips.get_active_name()
      if (id && !this._echo) this._page.onTake(id)
    })
    // Made on opening: most of the time nobody looks at them.
    this._more.get_popover()?.connect('show', () => this._fillAll())
    this.row.append(this.chips)
    this.row.append(this._more)
  }

  get hasCards(): boolean {
    return this._cards.length > 0
  }

  get isHeld(): boolean {
    return this._held !== null
  }

  setCards(cards: readonly ReadyMadeCard[]): void {
    this._cards = cards
    this._draw()
  }

  /** Anew, with pictures `picturePx` high, and all of them as chips or the last used one. */
  setRoom(isSmall: boolean, picturePx: number): void {
    this._isSmall = isSmall
    this._picturePx = picturePx
    this._draw()
  }

  /** The cards with a chip of their own. */
  private get _shown(): readonly ReadyMadeCard[] {
    if (!this._isSmall) return this._cards
    return [this._cards.find(({ id }) => id === this._last) ?? this._cards[0]].filter(Boolean)
  }

  private _draw(): void {
    this._more.set_visible(this._isSmall && this._cards.length > 1)
    this._quietly(() => {
      discardToggles(this.chips)
      for (const { id, name, paintable } of this._shown) {
        const picture = new Gtk.Image({ pixelSize: this._picturePx })
        if (paintable) picture.set_from_paintable(paintable)
        this.chips.add(new Adw.Toggle({ name: id, child: this._page.chip(picture, name), tooltip: name }))
      }
    })
    this._ring()
  }

  /** What the hand holds: its chip is the chosen one, and its parts have their colours; `null` for no building. */
  hold(held: HeldBuilding | null): void {
    const before = this._held?.parts ?? []
    const parts = held?.parts ?? []
    this._held = held
    if (held && held.id !== this._last) {
      this._last = held.id
      if (this._isSmall) this._draw()
    }
    this._ring()
    // The colour that was just tapped keeps the keyboard: only the choice moves.
    if (before.length !== parts.length || before.some(({ colours }, i) => colours !== parts[i].colours)) {
      discardChildren(this.colours)
      for (const part of parts) this.colours.append(this._coloursOf(part))
      return
    }
    this._quietly(() => {
      let box = this.colours.get_first_child()
      for (const { chosen } of parts) {
        const group = box?.get_last_child() as Adw.ToggleGroup | undefined
        group?.set_active(chosen)
        box = box?.get_next_sibling() ?? null
      }
    })
  }

  private _ring(): void {
    const id = this._held?.id ?? null
    this._quietly(() => this.chips.set_active_name(id && this.chips.get_toggle_by_name(id) ? id : null))
  }

  private _fillAll(): void {
    discardChildren(this._all)
    for (const card of this._cards) appendCard(this._all, this._cardOf(card))
  }

  private _cardOf({ id, name, paintable }: ReadyMadeCard): Gtk.Widget {
    const picture = new Gtk.Image({ pixelSize: CARD_PX })
    if (paintable) picture.set_from_paintable(paintable)
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 })
    box.append(picture)
    box.append(new Gtk.Label({ label: name, wrap: true, justify: Gtk.Justification.CENTER, maxWidthChars: 12 }))
    const button = new Gtk.Button({ child: box, cssClasses: ['flat'] })
    button.update_property([Gtk.AccessibleProperty.LABEL], [name])
    signalsOf(button).connect(button, 'clicked', () => {
      this._more.popdown()
      this._page.onTake(id)
    })
    return button
  }

  private _coloursOf({ id, name, colours, chosen }: BuildingColourRow): Gtk.Widget {
    const group = new Adw.ToggleGroup({ homogeneous: true })
    group.update_property([Gtk.AccessibleProperty.LABEL], [name])
    for (const { name: colour, paintable } of colours) {
      const picture = new Gtk.Image({ pixelSize: COLOUR_PX })
      if (paintable) picture.set_from_paintable(paintable)
      picture.update_property([Gtk.AccessibleProperty.LABEL], [colour])
      group.add(new Adw.Toggle({ child: picture, tooltip: colour }))
    }
    group.set_active(chosen)
    signalsOf(group).connect(group, 'notify::active', () => {
      if (!this._echo) this._page.onColour(id, group.get_active())
    })
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL })
    box.append(new Gtk.Label({ label: name, xalign: 0, cssClasses: ['caption'] }))
    box.append(group)
    return box
  }

  private _quietly(write: () => void): void {
    this._echo = true
    try {
      write()
    } finally {
      this._echo = false
    }
  }
}
