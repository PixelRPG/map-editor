import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { discardChildren, discardToggles, signalsOf } from '../../utils/discard.ts'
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

/** The buildings one pulls to any size on the map, as chips, and the colours of the one in the hand. */
export class BuildingStrip {
  readonly chips = new Adw.ToggleGroup({ canShrink: false, halign: Gtk.Align.START })
  /** On show only while a building is in the hand. */
  readonly colours = new Gtk.Box({
    spacing: 6,
    homogeneous: true,
    hexpand: true,
    cssClasses: ['building-colours'],
  })
  private _cards: readonly ReadyMadeCard[] = []
  private _held: HeldBuilding | null = null
  /** Set while the page writes, so that nothing is taken by it. */
  private _echo = false

  constructor(private readonly _page: BuildingStripPage) {
    this.chips.update_property([Gtk.AccessibleProperty.LABEL], [_('Buildings')])
    this.chips.connect('notify::active-name', () => {
      const id = this.chips.get_active_name()
      if (id && !this._echo) this._page.onTake(id)
    })
  }

  get hasCards(): boolean {
    return this._cards.length > 0
  }

  get isHeld(): boolean {
    return this._held !== null
  }

  setCards(cards: readonly ReadyMadeCard[], picturePx: number): void {
    this._cards = cards
    this.draw(picturePx)
  }

  /** Anew, with pictures `picturePx` high. */
  draw(picturePx: number): void {
    this._quietly(() => {
      discardToggles(this.chips)
      for (const { id, name, paintable } of this._cards) {
        const picture = new Gtk.Image({ pixelSize: picturePx })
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
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 3 })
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
