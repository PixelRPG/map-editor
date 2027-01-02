import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'

import type { TileCollisionRef } from '@pixelrpg/engine'

import { discard } from '../../utils/discard.ts'
import type { TilesetChipDescriptor } from './brush-page.ts'
import type { SheetZoom } from './sheet-zoom.ts'
import type { SheetStampPick } from './tile-sheet.geometry.ts'
import { TileSheet } from './tile-sheet.ts'

/** What was taken from a sheet that is not the open one. */
export interface PickBeside extends SheetStampPick {
  readonly spriteSetId: string
}

/** What is drawn of a sheet, and what is known of its tiles. */
export type SheetBeside = Pick<
  TilesetChipDescriptor,
  'id' | 'name' | 'sheet' | 'grid' | 'sprites' | 'pictures' | 'collision'
>

interface SheetsBesideHost<Sheet extends SheetBeside> {
  /** Where the open sheet is, and nothing else. */
  readonly box: Gtk.Box
  readonly open: TileSheet
  readonly zoom: SheetZoom
  readonly walls: Gtk.ToggleButton
  /** What a screen reader says for a tile. */
  wordOf(tileset: Sheet, cell: number): string | null
  /** One was drawn: listen to it with `signalsOf`. */
  onDrawn(sheet: TileSheet, spriteSetId: string): void
}

/**
 * The other sheets where one chip or card stands for several. Each is above or below the
 * open one, always in the same order: only the ring goes from one to the other
 * when somebody takes a tile of another sheet.
 */
export class SheetsBeside<Sheet extends SheetBeside = TilesetChipDescriptor> {
  private _sheets: ReadonlyMap<string, TileSheet> = new Map()

  constructor(private readonly _host: SheetsBesideHost<Sheet>) {}

  /** `all` of them, and which of them is open. */
  show(all: readonly Sheet[], openId: string): void {
    const { box, open, zoom } = this._host
    const hadKeys = [...this._sheets.values()].some((sheet) => sheet.is_focus())
    this.clear()
    const openAt = all.findIndex(({ id }) => id === openId)
    const sheets = new Map<string, TileSheet>()
    let before: Gtk.Widget | null = null
    for (const [at, tileset] of all.entries()) {
      if (at === openAt) {
        before = open
        continue
      }
      const sheet = this._drawn(tileset)
      if (!sheet) continue
      box.insert_child_after(sheet, before)
      before = sheet
      sheets.set(tileset.id, sheet)
    }
    this._sheets = sheets
    zoom.beside = [...sheets.values()]
    if (hadKeys) open.grab_focus()
  }

  clear(): void {
    for (const sheet of this._sheets.values()) discard(this._host.box, sheet)
    this._sheets = new Map()
    this._host.zoom.beside = []
  }

  get(spriteSetId: string): TileSheet | null {
    return this._sheets.get(spriteSetId) ?? null
  }

  get all(): ReadonlyMap<string, TileSheet> {
    return this._sheets
  }

  setCollision(spriteSetId: string, collision: ReadonlyMap<number, TileCollisionRef> | null): void {
    this._sheets.get(spriteSetId)?.setCollision(collision)
  }

  private _drawn(tileset: Sheet): TileSheet | null {
    const { id, name, sheet: texture, grid, sprites, pictures, collision } = tileset
    if (!texture || !grid) return null
    const sheet = new TileSheet()
    sheet.update_property([Gtk.AccessibleProperty.LABEL], [name])
    sheet.zoom = this._host.zoom
    sheet.setSheet(texture, grid)
    sheet.setPieces(pictures?.pieces ?? [])
    sheet.setCollision(collision ?? null)
    sheet.setWords((cell) => this._host.wordOf(tileset, cell))
    if (sprites) sheet.setPictures(texture, grid, sprites)
    this._host.walls.bind_property('active', sheet, 'show-walls', GObject.BindingFlags.SYNC_CREATE)
    this._host.onDrawn(sheet, id)
    return sheet
  }
}
