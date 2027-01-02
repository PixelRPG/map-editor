import type Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import type { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { discardChildren, signalsOf } from '../../utils/discard.ts'
import { scrollRectToStart } from '../../utils/scroll-into-view.ts'
import { TARGET_PX } from './choice-picker-row.ts'
import { type PictureCell, type PictureSetData, spriteIdAtCell } from './picture-picker.model.ts'
import { readSheetAlpha } from './sheet-alpha.ts'
import { type SheetGrid, type SheetSpan, sheetGridOf, spanOfIndex } from './tile-sheet.geometry.ts'
import { TileSheet } from './tile-sheet.ts'

/** A set of pictures to draw; `at` is its place among all there are. */
export interface ShelfSet {
  readonly at: number
  readonly label: string
  readonly loaded: GdkSpriteSetResource
  /** Which of its tiles belong together as one picture. */
  readonly pieces?: readonly SheetSpan[]
}

interface Drawn {
  readonly set: ShelfSet
  readonly sheet: TileSheet
  /** The cells with something in them: the others cannot be taken. */
  readonly cells: ReadonlySet<number>
}

interface ShelfHost {
  /** Somebody took a picture, by a tap or by keys. */
  onTaken(set: ShelfSet, spriteId: number): void
  /** The keys are on a picture now. */
  onCursor(set: ShelfSet, sheet: TileSheet, cell: number): void
}

/** The pictures of one or more sets, each set drawn whole, one below the other. */
export class PictureShelf {
  private readonly _box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 })
  /** Scrolling to the focus would jump to the corner of a sheet: it is one widget. */
  readonly widget = new Gtk.ScrolledWindow({
    child: new Gtk.Viewport({ child: this._box, scrollToFocus: false }),
    vexpand: true,
    cssClasses: ['pictures'],
  })
  private _drawn: readonly Drawn[] = []

  constructor(private readonly _host: ShelfHost) {}

  /** Answers whether there is a picture on any of them. */
  show(sets: readonly ShelfSet[]): boolean {
    discardChildren(this._box)
    this._drawn = sets.flatMap((set) => this._draw(set) ?? [])
    for (const { sheet } of this._drawn) this._box.append(sheet)
    this.widget.get_hadjustment().set_value(0)
    this.widget.get_vadjustment().set_value(0)
    return this._drawn.length > 0
  }

  /**
   * The pictures that the cells `found` of a set are in, each once however many tiles it has: by a tile with the word,
   * for of a house with a door one takes the door, else by the first with something in it.
   */
  picturesIn(at: number, found: ReadonlySet<number>): readonly PictureCell[] {
    const drawn = this._drawn.find(({ set }) => set.at === at)
    if (!drawn) return []
    const { sheet, cells } = drawn
    return sheet.picturesIn(found).flatMap((first) => {
      const tiles = sheet.cellsOfPicture(first).filter((cell) => cells.has(cell))
      const cell = tiles.find((tile) => found.has(tile)) ?? tiles[0]
      return cell === undefined ? [] : [{ at, cell }]
    })
  }

  /** Leave these pictures in colour; `null` for all. */
  setFound(found: readonly PictureCell[] | null): void {
    for (const { set, sheet } of this._drawn) {
      sheet.setFound(found && new Set(found.filter(({ at }) => at === set.at).map(({ cell }) => cell)))
    }
  }

  select(picture: PictureCell): void {
    for (const { set, sheet } of this._drawn) {
      if (set.at === picture.at) sheet.selectTile(picture.cell)
      else sheet.clearSelection()
    }
  }

  /** The keys go to the pictures: to those where `picture` is, else to the first ones. */
  focus(picture?: PictureCell): void {
    this._sheetOf(picture)?.grab_focus()
  }

  /** What is to have the focus when the dialog opens. */
  get first(): Gtk.Widget | null {
    return this._drawn[0]?.sheet ?? null
  }

  /** Scroll to a picture, from its top left on, with some of what is around it. */
  scrollTo(picture: PictureCell): void {
    // Once all is laid out: what was found may have brought the keyboard or another set with it.
    scrollRectToStart(() => this._placeOf(picture), TARGET_PX)
  }

  /** Bring a picture to the middle, in the first frame its sheet has its full size. `null`: there is none to go to. */
  centreWhenSized(pictureInView: () => PictureCell | null): void {
    const [h, v] = [this.widget.get_hadjustment(), this.widget.get_vadjustment()]
    const scrolling = this.widget.add_tick_callback(() => {
      const picture = pictureInView()
      if (!picture) return GLib.SOURCE_REMOVE
      const [width, height] = [this._box.get_width(), this._box.get_height()]
      if (width <= 0 || h.get_upper() < width || v.get_upper() < height) return GLib.SOURCE_CONTINUE
      const place = this._placeOf(picture)
      const [ok, bounds] = place?.widget.compute_bounds(this._box) ?? [false, null]
      if (place && ok && bounds) {
        const { rect } = place
        h.set_value(bounds.get_x() + rect.x + (rect.width - h.get_page_size()) / 2)
        v.set_value(bounds.get_y() + rect.y + (rect.height - v.get_page_size()) / 2)
      }
      return GLib.SOURCE_REMOVE
    })
    // Closed before that frame, it would wait for ever and hold every set of pictures.
    signalsOf(this.widget).onEnd(() => this.widget.remove_tick_callback(scrolling))
  }

  private _sheetOf(picture?: PictureCell): TileSheet | null {
    return (this._drawn.find(({ set }) => set.at === picture?.at) ?? this._drawn[0])?.sheet ?? null
  }

  private _placeOf(picture: PictureCell) {
    const widget = this._drawn.find(({ set }) => set.at === picture.at)?.sheet
    const rect = widget?.grid && widget.rectOfSpan(spanOfIndex(widget.grid, picture.cell))
    return widget && rect ? { widget, rect } : null
  }

  private _draw(set: ShelfSet): Drawn | null {
    const { data, imageTexture } = set.loaded
    const texture = imageTexture?.texture
    const grid = texture ? sheetGridOf(data, texture.get_width(), texture.get_height()) : null
    const cells = texture && grid ? drawnCells(data, texture, grid) : new Set<number>()
    if (!texture || cells.size === 0) return null
    const sheet = new TileSheet({ pickOne: true })
    sheet.setSheet(texture, grid)
    sheet.setPieces(set.pieces ?? [])
    // A thing with a see-through picture is not to be seen in the game.
    sheet.setPickable((cell) => cells.has(cell))
    sheet.update_property([Gtk.AccessibleProperty.LABEL], [set.label])
    const signals = signalsOf(sheet)
    // A function made here holds everything in here, and the sheet with it.
    signals.onEnd(() => sheet.setPickable(null))
    signals.connect(sheet, 'tile-selected', (_s: TileSheet, cell: number) => {
      const spriteId = spriteIdAtCell(data, cell)
      if (spriteId !== null) this._host.onTaken(set, spriteId)
    })
    signals.connect(sheet, 'cursor-moved', (_s: TileSheet, cell: number) => this._host.onCursor(set, sheet, cell))
    return { set, sheet, cells }
  }
}

/** The cells with a picture of the set in them. A sheet that cannot be read counts as full. */
function drawnCells(set: PictureSetData, texture: Gdk.Texture, grid: SheetGrid): ReadonlySet<number> {
  const alpha = readSheetAlpha(texture, grid)
  const cells = set.sprites.map((sprite) => sprite.row * set.columns + sprite.col)
  return new Set(cells.filter((cell) => !alpha?.isBlank(cell)))
}
