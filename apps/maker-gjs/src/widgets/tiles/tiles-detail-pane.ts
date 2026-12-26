import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'
import type { CharacterDefinition, SheetPiece, SpriteDataSet, TileCollisionRef } from '@pixelrpg/engine'
import {
  CharacterPreview,
  type GdkSpriteSetResource,
  type GdkSpriteSheet,
  PieceEditor,
  reparentWidget,
  type SheetGrid,
  type SheetSpan,
  type SheetStampPick,
  type ShownPiece,
  SignalScope,
  StarterPackShelf,
  type StarterPackCard,
  TileInspector,
  TilePalette,
  TileSheet,
  type TileSize,
} from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import { EmptyPage } from '../empty-page.ts'
import Template from './tiles-detail-pane.blp'
import { wireTileEditing } from './tiles-view.wiring.ts'

// Force registration so the blueprint `$PixelRpg…` refs resolve at parse time.
GObject.type_ensure(EmptyPage.$gtype)
GObject.type_ensure(StarterPackShelf.$gtype)
GObject.type_ensure(TilePalette.$gtype)
GObject.type_ensure(TileInspector.$gtype)
GObject.type_ensure(CharacterPreview.$gtype)
GObject.type_ensure(PieceEditor.$gtype)
GObject.type_ensure(TileSheet.$gtype)

/** What each tile of the shown sheet blocks, keyed by sprite id. */
export type TileCollisionMap = ReadonlyMap<number, TileCollisionRef>

/** An appearance glance: the sheet animated through a synthetic character. */
export interface AppearanceGlance {
  character: CharacterDefinition
  spriteSet: GdkSpriteSetResource | null
  subtitle: string
}

/** A sheet with its pictures, and the one that is marked. */
export interface PiecesView {
  readonly sheet: {
    readonly id: string
    readonly texture: Gdk.Texture
    readonly grid: SheetGrid
    readonly pieces: readonly SheetPiece[]
  }
  readonly shown: ShownPiece | null
  /** Whether what is marked is one picture already. */
  readonly isPiece: boolean
}

/**
 * Everything the detail can ask for on behalf of the sheet it shows.
 * The pane never knows WHICH sheet that is — it renders what it was
 * handed and reports the gesture; the gallery half owns the sprite sets,
 * the active selection and the persistence callbacks.
 */
export interface TilesDetailActions {
  selectTile(tileId: number): void
  clearTileSelection(): void
  setCollision(preset: string): void
  /** One Wall-brush stroke: the same preset on every tile it crossed. */
  setCollisions(tileIds: number[], preset: string): void
  /** One walks over these tiles, or no longer; `null` is the selected one. */
  setBridges(tileIds: number[] | null, on: boolean): void
  setSurface(surface: string | null): void
  /** Take the tiles of one stroke into the collection that gets a word, or out of it. */
  collectTiles(tileIds: number[]): void
  /** What is written for the selected tile, or for the collected ones, where `shown` stood before. */
  setWords(text: string, shown: string): void
  /** The collected tiles have their words: collect the next ones. */
  nextCollection(): void
  /** Collecting began or ended. */
  setCollecting(collecting: boolean): void
  /** Saying what is one picture began or ended. */
  setMarking(marking: boolean): void
  /** These tiles may be one picture. */
  markPiece(span: SheetSpan | null): void
  makePiece(above: number): void
  movePiece(above: number): void
  takePieceApart(): void
  editAppearance(): void
  /** Open the Full-view shape editor on the selected tile. */
  editShape(): void
  /** Open the terrain-brush dialog on the shown set (TERRAIN.md § 5). */
  editTerrains(): void
}

/**
 * What the grid does with a drag. `select` is the picker the inspector
 * reads; the other two paint their preset onto every tile the stroke
 * crosses, and are named after the collision presets they write.
 */
const BRUSH_PRESETS: Record<string, string> = { wall: 'wall', free: 'free' }

/**
 * The Graphics detail pane — the content half of the Library's
 * gallery → detail pattern (REDESIGN.md § 4.4). Three pages, because the
 * Graphics gallery holds two KINDS of sprite sheet: a tileset renders its
 * palette plus the tile inspector, an appearance gets a read-only glance
 * that hands over to the animation matrix under Characters.
 *
 * Split out of {@link TilesView} for the same reason as the Characters
 * and Things panes: the Library's single `Adw.NavigationSplitView`
 * unmaps the sidebar while a collapsed split shows the content, so one
 * `SignalScope` covering both halves would tear down the detail's
 * handlers exactly when the phone drilled into it. Each half connects in
 * its own `vfunc_map`.
 *
 * The two are joined once, at construction time, by
 * `TilesView.attachDetail()`; from then on the gallery pushes content in
 * and the pane reports gestures back out through
 * {@link TilesDetailActions}.
 */
export class TilesDetailPane extends Adw.Bin {
  declare _detail_stack: Gtk.Stack
  declare _empty_shelf: StarterPackShelf
  declare _none_slot: Gtk.Box
  declare _none_page: EmptyPage
  declare _tile_split: Adw.OverlaySplitView
  declare _side_slot: Gtk.Box
  declare _inspector_box: Gtk.Box
  declare _inspector: TileInspector
  declare _piece_editor: PieceEditor
  declare _palette: TilePalette
  declare _palette_scroller: Gtk.ScrolledWindow
  declare _piece_scroller: Gtk.ScrolledWindow
  declare _piece_sheet: TileSheet
  declare _walls_toggle: Gtk.ToggleButton
  declare _brush_group: Adw.ToggleGroup
  declare _terrains_row: Adw.ActionRow
  declare _tile_sheet: Gtk.Revealer
  declare _sheet_title: Gtk.Label
  declare _sheet_close: Gtk.Button
  declare _sheet_slot: Gtk.Box
  declare _preview: CharacterPreview
  declare _name_label: Gtk.Label
  declare _subtitle_label: Gtk.Label
  declare _edit_button: Gtk.Button

  private _actions: TilesDetailActions | null = null
  private _bridges: ReadonlySet<number> = new Set()
  private _inspectorCollapsed = false
  /** The sheet the pieces are marked on, so that an edit of it leaves the mark where it is. */
  private _pieceSheetId: string | null = null
  private signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgTilesDetailPane',
        Template,
        InternalChildren: [
          'detail_stack',
          'empty_shelf',
          'none_slot',
          'none_page',
          'tile_split',
          'side_slot',
          'inspector_box',
          'inspector',
          'piece_editor',
          'palette',
          'palette_scroller',
          'piece_scroller',
          'piece_sheet',
          'walls_toggle',
          'brush_group',
          'terrains_row',
          'tile_sheet',
          'sheet_title',
          'sheet_close',
          'sheet_slot',
          'preview',
          'name_label',
          'subtitle_label',
          'edit_button',
        ],
        Properties: {
          'inspector-collapsed': GObject.ParamSpec.boolean(
            'inspector-collapsed',
            'Inspector collapsed',
            'Whether the tile inspector is a bottom sheet (narrow) instead of a pinned sidebar (wide)',
            GObject.ParamFlags.READWRITE,
            false,
          ),
        },
      },
      TilesDetailPane,
    )
  }

  constructor() {
    super()
    // Place the inspector in the slot matching the initial (desktop)
    // layout. Later breakpoint changes re-place it via the setter.
    this._placeInspector()
    // For good: on a phone the shelf stands in the list, while this pane is not on screen.
    this._empty_shelf.connect('pack-selected', (_s: StarterPackShelf, packId: string) => {
      this._none_page.addPack(packId)
    })
  }

  /**
   * Signals wire in `vfunc_map` (not the constructor) so they re-connect
   * on every (re)map — `vfunc_unmap` does `SignalScope.disconnectAll`.
   * Without this, navigating away from Graphics and back left the
   * `tile-selected` connection disconnected, so clicking a tile no
   * longer refreshed the inspector preview.
   */
  vfunc_map(): void {
    super.vfunc_map()
    wireTileEditing(
      this.signals,
      { palette: this._palette, inspector: this._inspector, sheetClose: this._sheet_close },
      {
        selectTile: (tileId) => this._actions?.selectTile(tileId),
        clearTileSelection: () => this._actions?.clearTileSelection(),
        setCollision: (preset) => this._actions?.setCollision(preset),
        setBridge: (on) => this._actions?.setBridges(null, on),
        setSurface: (surface) => this._actions?.setSurface(surface),
        setWords: (text, shown) => this._actions?.setWords(text, shown),
        nextCollection: () => this._actions?.nextCollection(),
        stopCollecting: () => this.stopCollecting(),
        editShape: () => this._actions?.editShape(),
      },
    )
    this.signals.connect(this._edit_button, 'clicked', () => {
      this._actions?.editAppearance()
    })
    this.signals.connect(this._brush_group, 'notify::active-name', () => this._applyBrushMode())
    this.signals.connect(this._terrains_row, 'activated', () => this._actions?.editTerrains())
    this.signals.connect(this._palette, 'tiles-painted', (_p: TilePalette, tileIds: number[]) => {
      const preset = this._brushPreset()
      if (this._isCollecting) this._actions?.collectTiles(tileIds)
      // Like the collecting: a stroke that starts on a bridge takes away.
      else if (this._isBridging) this._actions?.setBridges(tileIds, !this._bridges.has(tileIds[0]))
      else if (preset) this._actions?.setCollisions(tileIds, preset)
    })
    this.signals.connect(this._piece_sheet, 'tile-selected', () => this._actions?.markPiece(null))
    this.signals.connect(this._piece_sheet, 'stamp-selected', (_s: TileSheet, { span }: SheetStampPick) =>
      this._actions?.markPiece(span),
    )
    this.signals.connect(this._piece_editor, 'piece-made', (_e: PieceEditor, above: number) =>
      this._actions?.makePiece(above),
    )
    this.signals.connect(this._piece_editor, 'piece-moved', (_e: PieceEditor, above: number) =>
      this._actions?.movePiece(above),
    )
    this.signals.connect(this._piece_editor, 'piece-apart', () => this._actions?.takePieceApart())
    // The group's state survives an unmap; re-apply it so the palette
    // agrees with the visibly active toggle.
    this._applyBrushMode()
  }

  vfunc_unmap(): void {
    // While somebody still listens.
    this.finishWords()
    this.signals.disconnectAll()
    super.vfunc_unmap()
  }

  /** Join the pane to its gallery half. Called once, before any content. */
  bindActions(actions: TilesDetailActions): void {
    this._actions = actions
  }

  get inspectorCollapsed(): boolean {
    return this._inspectorCollapsed ?? false
  }

  set inspectorCollapsed(value: boolean) {
    if (this._inspectorCollapsed === value) return
    this._inspectorCollapsed = value
    this.notify('inspector-collapsed')
    // Re-home the tile inspector: right sidebar (desktop) ↔ bottom sheet
    // (phone).
    this._placeInspector()
  }

  /** Cards for the empty state's starter-pack shelf; an empty list hides it. */
  setStarterPacks(cards: readonly StarterPackCard[]): void {
    this._empty_shelf.setCards(cards)
  }

  /** Spinner on one card while the window copies the pack; `null` clears it. */
  setStarterPackBusy(packId: string | null): void {
    this._empty_shelf.setBusy(packId)
  }

  /** The project has no graphics at all: the ready-made packs. */
  showNoGraphics(): void {
    this._detail_stack.set_visible_child_name('none')
    this.revealTileSheet(false)
  }

  /** Where the page of an empty list stands. */
  placeEmptyPage(list: Gtk.Box, isInList: boolean): void {
    this._none_page.moveTo({ list, detail: this._none_slot, isInList })
  }

  /** Nothing is open: the one that was is deleted. */
  showEmpty(): void {
    this._detail_stack.set_visible_child_name('empty')
    this.revealTileSheet(false)
  }

  /**
   * Show the tileset page. The palette is filled separately by
   * {@link setPaletteFromSpriteSheet} — a sheet can finish loading long
   * after the card was picked.
   */
  showTileset(): void {
    this._detail_stack.set_visible_child_name('tileset')
  }

  /** Show the read-only appearance glance. */
  showAppearance(glance: AppearanceGlance): void {
    this._detail_stack.set_visible_child_name('appearance')
    this.revealTileSheet(false)
    this._preview.setCharacter(glance.character, glance.spriteSet)
    this._name_label.set_label(glance.character.name)
    this._subtitle_label.set_label(glance.subtitle)
  }

  /**
   * Fill the palette from a loaded sheet. The sprite-sheet aware loader
   * auto-adopts the sheet's native column count, so a set renders in its
   * canonical grid instead of an arbitrary wrap.
   *
   * `collision` travels WITH the sheet so the "Show walls" hatch can
   * never describe the previously shown tileset.
   */
  setPaletteFromSpriteSheet(sheet: GdkSpriteSheet, collision: TileCollisionMap | null = null): void {
    this._palette.setFromSpriteSheet(sheet, undefined, collision)
    this._piece_sheet.setCollision(collision)
  }

  /**
   * Re-describe what the tiles already on screen block — the path a
   * collision edit takes while this palette is the visible one.
   */
  setPaletteCollision(collision: TileCollisionMap | null): void {
    this._palette.setCollision(collision)
    this._piece_sheet.setCollision(collision)
  }

  /**
   * Say how many terrain brushes the shown set has, in the Ground
   * brushes row's subtitle.
   *
   * A count rather than the names: the row opens a list that shows the
   * names anyway, and "None yet" is the one state worth reading from
   * across the pane — it is the invitation to make the first brush.
   */
  setTerrainCount(count: number): void {
    this._terrains_row.set_subtitle(
      count > 0 ? ngettext('%d brush', '%d brushes', count).replace('%d', String(count)) : _('None yet'),
    )
  }

  /** Empty the palette — no selection, or a sheet that failed to load. */
  clearPalette(): void {
    this._palette.setTiles([])
  }

  /**
   * Show one tile's properties, or nothing when no tile is picked. The
   * sheet's tile size decides which collision pictogram matches the
   * stored shape, so it travels with the sprite.
   */
  setSprite(def: SpriteDataSet | null, paintable: Gdk.Paintable | null, tileSize?: TileSize): void {
    this._inspector.setSprite(def, paintable, tileSize)
  }

  /**
   * Whether the Library is in Full view. Only there does the inspector
   * offer the shape editor — see {@link TileInspector.fullView}.
   */
  get fullView(): boolean {
    return this._inspector.fullView
  }

  set fullView(value: boolean) {
    this._inspector.fullView = value
  }

  /**
   * Slide the phone tile sheet up or down. No-op on desktop, where the
   * inspector lives in the always-visible pinned sidebar.
   */
  revealTileSheet(reveal: boolean): void {
    this._tile_sheet.set_reveal_child(reveal && this.inspectorCollapsed)
  }

  /** Show the tiles collected for a word, on the grid and in the inspector. */
  setCollected(sprites: readonly SpriteDataSet[]): void {
    this._palette.markTiles(sprites.map(({ id }) => id))
    this._inspector.setCollected(sprites)
    this.revealTileSheet(true)
  }

  /** Show the pictures of a sheet and ask about the marked one; `null` without a sheet to mark on. */
  showPieces(view: PiecesView | null): void {
    const id = view?.sheet.id ?? null
    if (id !== this._pieceSheetId) this._piece_sheet.setSheet(view?.sheet.texture ?? null, view?.sheet.grid ?? null)
    this._pieceSheetId = id
    const pieces = view?.sheet.pieces ?? []
    this._piece_sheet.setPieces(pieces)
    this._piece_sheet.setFrames(pieces.map((span) => ({ span, tone: 'idle' })))
    this._piece_editor.showPiece(view?.shown ?? null, view?.isPiece ?? false)
    this.revealTileSheet(this._isMarking)
  }

  /** Store what was typed for the tiles in the inspector, see {@link TileInspector.finishWords}. */
  finishWords(): void {
    this._inspector.finishWords()
  }

  stopCollecting(): void {
    if (this._isCollecting || this._isMarking) this._brush_group.set_active_name('select')
  }

  private get _isCollecting(): boolean {
    return this._brush_group.get_active_name() === 'words'
  }

  private get _isMarking(): boolean {
    return this._brush_group.get_active_name() === 'piece'
  }

  private get _isBridging(): boolean {
    return this._brush_group.get_active_name() === 'bridge'
  }

  /** Which tiles of the shown sheet one walks over. They are marked while that brush is in hand. */
  setBridges(tileIds: readonly number[]): void {
    this._bridges = new Set(tileIds)
    if (this._isBridging) this._palette.markTiles(tileIds)
  }

  /** The preset the Wall brush writes, or `null` while it is a picker. */
  private _brushPreset(): string | null {
    const name = this._brush_group.get_active_name()
    return name ? (BRUSH_PRESETS[name] ?? null) : null
  }

  /**
   * Join the brush toggle to the grid. Arming a brush also turns on
   * "Show walls": a stroke whose result is invisible is a stroke the
   * user cannot check, and the hint it answers ("No walls anywhere") is
   * about seeing them.
   */
  private _applyBrushMode(): void {
    const painting = this._brushPreset() !== null || this._isBridging
    if (!this._isCollecting && this._palette.paintMode) this._palette.markTiles([])
    this._palette.paintMode = painting || this._isCollecting
    if (this._isBridging) this._palette.markTiles([...this._bridges])
    this._actions?.setCollecting(this._isCollecting)
    this._showMarking()
    if (painting && !this._walls_toggle.get_active()) this._walls_toggle.activate()
  }

  private _showMarking(): void {
    const marking = this._isMarking
    this._palette_scroller.set_visible(!marking)
    this._piece_scroller.set_visible(marking)
    this._inspector.set_visible(!marking)
    this._piece_editor.set_visible(marking)
    this._sheet_title.set_label(marking ? _('Picture') : _('Tile'))
    if (!marking && this._pieceSheetId !== null) {
      this._pieceSheetId = null
      this._piece_sheet.setSheet(null, null)
      this.revealTileSheet(false)
    }
    this._actions?.setMarking(marking)
  }

  /**
   * Move the single tile inspector into the slot that matches the
   * current responsive layout: the pinned right sidebar on desktop, or
   * the bottom-sheet revealer on phone. Toggles the sidebar's visibility
   * to match.
   */
  private _placeInspector(): void {
    const collapsed = this.inspectorCollapsed
    reparentWidget(this._inspector_box, collapsed ? this._sheet_slot : this._side_slot)
    this._piece_editor.setPhone(collapsed)
    // Desktop: show the split's pinned sidebar. Phone: hide it (the
    // inspector lives in the bottom sheet instead).
    this._tile_split.set_show_sidebar(!collapsed)
    // The phone bottom sheet only reveals on tile-select; on desktop the
    // sidebar is always shown, so keep the sheet closed.
    if (!collapsed) this._tile_sheet.set_reveal_child(false)
  }
}

GObject.type_ensure(TilesDetailPane.$gtype)
