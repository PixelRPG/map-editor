import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import type { BrushStops, SheetPiece } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { discard, discardChildren } from '../../utils/discard.ts'
import { usesFinger } from '../../utils/input-kind.ts'
import { SheetThumbnail } from '../tiles/sheet-thumbnail.ts'
import type { TilesetChipDescriptor } from './brush-page.ts'
import { FoundSteps } from './found-steps.ts'
import { nothingFound, searchField, TARGET_PX } from './searchable-choices.ts'

/** A tile that a word finds. */
export interface FoundTile {
  readonly spriteSetId: string
  readonly cell: number
}

/** What the finder asks of the page it searches. */
export interface FinderPage {
  /** The words changed, or the finder opened or closed. */
  onChanged(): void
  /** Enter: take what was found, one after the other. */
  onEnter(): void
  /** Go to another tileset of the map, where the word is found. */
  onGoTo(spriteSetId: string): void
  onReadyMade(id: string): void
}

/** A word that finds something on this map, and the first tile it finds. */
export interface ExampleWord {
  readonly word: string
  readonly paintable: Gdk.Paintable | null
}

/** Something whole that one lays with one tap, found by its name before the tiles it is made of. */
export interface ReadyMadeCard {
  readonly id: string
  readonly name: string
  /** What it is found by; the first one is an example word. */
  readonly words: string
  readonly paintable: Gdk.Paintable | null
  /** One pulls it to any size, and it is among the chips too. */
  readonly isBuilding?: boolean
  /** Where its smallest size is a picture on a sheet, too: both are one thing. */
  readonly onSheet?: { readonly spriteSetId: string; readonly block: SheetPiece }
}

const REACH: Readonly<Record<BrushStops, () => string>> = {
  stops: () => _('Your hero cannot get through this.'),
  some: () => _('Your hero cannot get through a part of this.'),
  floor: () => _('Your hero walks over this.'),
  above: () => _('Your hero walks below this.'),
}

const EXAMPLE_PX = 32
/** Big enough to tell one house from the other. */
const READY_MADE_PX = 64

const THUMB = { width: 84, height: 60 } as const

/**
 * The search of the Brush page. Its field takes the place of the plane chips,
 * above what scrolls: it costs no row of tiles there, and stays on show
 * beside whatever was found.
 */
export class BrushFinder {
  /** What the page hosts there, plane chips and magnifier, or the field; the found ground brushes below it. */
  readonly head = new Gtk.Box({
    orientation: Gtk.Orientation.VERTICAL,
    spacing: 12,
    marginTop: 12,
    marginStart: 12,
    marginEnd: 12,
  })
  /** In the place of the sheet while nothing on it is called like that. */
  readonly answer = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, visible: false })
  readonly field = searchField(() => this.close())
  readonly steps = new FoundSteps<FoundTile>((a, b) => a.spriteSetId === b.spriteSetId && a.cell === b.cell)

  readonly openButton = new Gtk.Button({
    iconName: 'system-search-symbolic',
    tooltipText: _('Find tiles'),
    widthRequest: TARGET_PX,
    heightRequest: TARGET_PX,
    valign: Gtk.Align.CENTER,
    cssClasses: ['flat'],
  })
  private readonly _planesRow = new Gtk.Box({ spacing: 6 })
  private readonly _fieldRow = new Gtk.Box({ spacing: 6, visible: false })
  private readonly _examplesRow = new Gtk.Box({ visible: false })
  private readonly _readyRow = new Gtk.Box({ visible: false, homogeneous: true })
  private readonly _tip = new Gtk.Label({ wrap: true, xalign: 0, visible: false, cssClasses: ['caption'] })
  private readonly _reach = new Gtk.Box({ spacing: 6, visible: false })
  private readonly _reachIcon = new Gtk.Image({ iconName: 'collision-wall-symbolic' })
  private readonly _reachWords = new Gtk.Label({ wrap: true, xalign: 0, hexpand: true, cssClasses: ['caption'] })
  private _focusBefore: Gtk.Widget | null = null

  constructor(
    private readonly _planes: Gtk.Widget,
    private readonly _page: FinderPage,
  ) {
    this.openButton.update_property([Gtk.AccessibleProperty.LABEL], [_('Find tiles')])
    _planes.set_hexpand(true)
    this._planesRow.append(_planes)
    this._planesRow.append(this.openButton)
    // An arrow and no ×: the one that closes the window is right above it.
    const leave = new Gtk.Button({
      iconName: 'go-previous-symbolic',
      tooltipText: _('Back'),
      widthRequest: TARGET_PX,
      cssClasses: ['flat'],
    })
    leave.update_property([Gtk.AccessibleProperty.LABEL], [_('Back')])
    this._fieldRow.append(leave)
    this._fieldRow.append(this.field)
    this._fieldRow.append(this.steps.label)
    this.head.append(this._planesRow)
    this.head.append(this._fieldRow)
    this.head.append(this._examplesRow)
    this.head.append(this._readyRow)
    this.head.append(this._tip)
    this._reach.append(this._reachIcon)
    this._reach.append(this._reachWords)
    this.head.append(this._reach)

    leave.connect('clicked', () => this.close())
    this.field.connect('search-changed', () => this._page.onChanged())
    this.field.connect('activate', () => this._page.onEnter())
  }

  get isOpen(): boolean {
    return this._fieldRow.get_visible()
  }

  /** What is searched for; empty while the finder is closed. */
  get word(): string {
    return this.isOpen ? this.field.get_text().trim() : ''
  }

  open(): void {
    if (!this.isOpen) {
      const focus = this.head.get_root()?.get_focus() ?? null
      this._focusBefore = focus === this.openButton ? null : focus
      this._show(true)
    }
    this.field.grab_focus()
    this.field.select_region(0, -1)
  }

  close(): void {
    if (!this.isOpen) return
    this.releaseKeys()
    this._show(false)
    // Hidden by now: an emptied field on show takes the keyboard.
    this.field.set_text('')
  }

  /** The keys go back to where they were: letters are tools again, and a phone's keyboard goes away. */
  releaseKeys(): void {
    const root = this.head.get_root()
    if (root?.get_focus()?.is_ancestor(this.field)) {
      root.set_focus(this._focusBefore?.get_mapped() ? this._focusBefore : null)
    }
  }

  /**
   * Say that the open tileset has nothing called so: which other `tilesets` of the
   * map have it, or what `examples` one can look for. `null` where it was found.
   */
  say(missing: { tilesets: readonly TilesetChipDescriptor[]; examples: readonly string[] } | null): void {
    discardChildren(this.answer)
    this.answer.set_visible(missing !== null)
    if (!missing) return
    if (missing.tilesets.length === 0) {
      const page = nothingFound(missing.examples)
      page.add_css_class('compact')
      this.answer.append(page)
      return
    }
    this.answer.append(
      new Gtk.Label({ label: _('This is in another tileset of the map:'), wrap: true, xalign: 0, marginTop: 6 }),
    )
    for (const tileset of missing.tilesets) this.answer.append(this._wayTo(tileset))
  }

  /**
   * Say whether the hero gets past what is in the hand; `null` for nothing. A wall has the picture of "Walls".
   * With `keepsPlace` the line leaves its room, so that the rows below do not jump under the pointer.
   */
  setReach(stops: BrushStops | null, keepsPlace: boolean): void {
    this._reach.set_visible(stops !== null || keepsPlace)
    this._reach.set_opacity(stops === null ? 0 : 1)
    if (!stops) {
      this._reachWords.set_label(' ')
      return
    }
    this._reachIcon.set_visible(stops === 'stops' || stops === 'some')
    this._reachWords.set_label(REACH[stops]())
  }

  /** A zone is on no plane. */
  showPlanes(isWanted: boolean): void {
    this._planesRow.set_visible(isWanted && !this.isOpen)
  }

  /** Show `other` where the planes are, or them again with `null`: what is in the hand has its own heights. */
  setInsteadOfPlanes(other: Gtk.Widget | null): void {
    const now = this._planesRow.get_first_child()
    const next = other ?? this._planes
    if (now === next) return
    if (now) this._planesRow.remove(now)
    this._planesRow.prepend(next)
  }

  /** What helps with what was found, below the field; `null` for nothing. */
  setTip(tip: string | null): void {
    this._tip.set_visible(tip !== null)
    this._tip.set_label(tip ?? '')
  }

  /**
   * Show words to tap while the field is empty, for somebody who cannot spell
   * them yet; none hides the row. A word without the room to be read is left out.
   */
  setExamples(examples: readonly ExampleWord[]): void {
    discardChildren(this._examplesRow)
    let room = this.head.get_width() || Number.POSITIVE_INFINITY
    for (const example of examples) {
      const button = this._exampleButton(example)
      this._examplesRow.append(button)
      const [, wide] = button.measure(Gtk.Orientation.HORIZONTAL, -1)
      if (wide <= room) room -= wide
      else discard(this._examplesRow, button)
    }
    this._examplesRow.set_visible(this._examplesRow.get_first_child() !== null)
  }

  /** The whole things the word finds, each as a picture to tap; none hides the row. */
  setReadyMade(cards: readonly ReadyMadeCard[]): void {
    discardChildren(this._readyRow)
    for (const { id, name, paintable } of cards) {
      const button = pictureButton(name, paintable, READY_MADE_PX)
      button.connect('clicked', () => this._page.onReadyMade(id))
      this._readyRow.append(button)
    }
    this._readyRow.set_visible(cards.length > 0)
  }

  private _exampleButton({ word, paintable }: ExampleWord): Gtk.Widget {
    const button = pictureButton(word, paintable, EXAMPLE_PX)
    button.connect('clicked', () => this._takeExample(word))
    return button
  }

  private _takeExample(word: string): void {
    const byFinger = usesFinger(this.head)
    // Whoever uses the keyboard goes on in the field; a finger needs the room the keys take.
    if (byFinger) this.releaseKeys()
    else this.field.grab_focus()
    this.field.set_text(word)
    this.field.set_position(-1)
  }

  private _wayTo(tileset: TilesetChipDescriptor): Gtk.Widget {
    const row = new Adw.ActionRow({ title: tileset.name, useMarkup: false, activatable: true })
    if (tileset.sheet) {
      const thumb = new SheetThumbnail(THUMB)
      thumb.setSheet(tileset.sheet, tileset.cover)
      thumb.set_margin_top(6)
      thumb.set_margin_bottom(6)
      row.add_prefix(thumb)
    }
    row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic' }))
    const list = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, cssClasses: ['boxed-list'] })
    list.append(row)
    list.connect('row-activated', () => this._page.onGoTo(tileset.id))
    return list
  }

  private _show(open: boolean): void {
    this._planesRow.set_visible(!open)
    this._fieldRow.set_visible(open)
    this._page.onChanged()
  }
}

/** A picture with its word below, to tap. */
function pictureButton(word: string, paintable: Gdk.Paintable | null, pixelSize: number): Gtk.Button {
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2 })
  // An image and no picture: that one grows with the word below it.
  const picture = new Gtk.Image({ pixelSize })
  if (paintable) picture.set_from_paintable(paintable)
  box.append(picture)
  box.append(new Gtk.Label({ label: word, ellipsize: Pango.EllipsizeMode.END, cssClasses: ['caption'] }))
  // The field keeps the keys: the word appears where somebody would type it.
  const button = new Gtk.Button({
    child: box,
    hexpand: true,
    focusOnClick: false,
    cssClasses: ['flat', 'example-word'],
  })
  button.update_property([Gtk.AccessibleProperty.LABEL], [word])
  return button
}
