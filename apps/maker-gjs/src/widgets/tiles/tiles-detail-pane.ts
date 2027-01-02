import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'
import {
  type CharacterDefinition,
  N_,
  type SheetPiece,
  type SpriteDataSet,
  type TileCollisionRef,
} from '@pixelrpg/engine'
import {
  CharacterPreview,
  type GdkSprite,
  type GdkSpriteSetResource,
  PieceEditor,
  reparentWidget,
  type SheetBeside,
  type SheetGrid,
  type SheetRect,
  type SheetSpan,
  type SheetStampPick,
  type ShownPiece,
  scrollRectIntoView,
  SheetsBeside,
  SheetZoom,
  SignalScope,
  signalsOf,
  spanOfIndex,
  StarterPackShelf,
  type StarterPackCard,
  TileInspector,
  TileSheet,
  type TileSize,
  wordOfTile,
} from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import { EmptyPage } from '../empty-page.ts'
import Template from './tiles-detail-pane.blp'
import { wireTileEditing } from './tiles-view.wiring.ts'

// Force registration so the blueprint `$PixelRpg…` refs resolve at parse time.
GObject.type_ensure(EmptyPage.$gtype)
GObject.type_ensure(StarterPackShelf.$gtype)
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

/** The picture of a tileset, and what is known of its tiles. */
export interface ShownTiles {
  readonly texture: Gdk.Texture
  readonly grid: SheetGrid
  /** One for each tile, in their order. */
  readonly sprites: readonly GdkSprite[]
  /** Comes with the picture, so that the walls are never those of the sheet before. */
  readonly collision: TileCollisionMap | null
  /** What a tile is called, for a screen reader. */
  readonly describe: (tileId: number) => string | null
}

/** The pictures of the shown sheet, and the one that is marked. */
export interface PiecesView {
  readonly pieces: readonly SheetPiece[]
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
  /** Open another one of the sheets that are shown together. */
  openBeside(spriteSetId: string): Promise<void>
  /** `isAlone`: just that tile, also where it is a part of a larger picture. */
  selectTile(tileId: number, isAlone: boolean): void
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
  /** Open the drawing page on the picture of the selected tile. */
  drawOn(): void
  /** Delete the picture the selected tile is, or is a part of. */
  deletePicture(): void
  /** Open the terrain-brush dialog on the shown set (TERRAIN.md § 5). */
  editTerrains(): void
}

/** The brushes that say what a tile blocks, named after the collision presets they write. */
const BRUSH_PRESETS: Record<string, string> = { wall: 'wall', free: 'free' }

/** What to do with a brush in hand. The other modes say it on the page of the tile. */
const BRUSH_HINTS: Readonly<Record<string, string>> = {
  wall: N_('Tap the tiles the hero cannot walk through.'),
  free: N_('Tap the tiles the hero can walk on.'),
  bridge: N_('Tap the tiles that are a bridge.'),
}

/**
 * The Graphics detail pane — the content half of the Library's
 * gallery → detail pattern (REDESIGN.md § 4.4). Three pages, because the
 * Graphics gallery holds two KINDS of sprite sheet: a tileset renders its
 * sheet plus the tile inspector, an appearance gets a read-only glance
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
  declare _sheet: TileSheet
  declare _sheets_box: Gtk.Box
  declare _sheet_scroller: Gtk.ScrolledWindow
  declare _walls_toggle: Gtk.ToggleButton
  declare _brush_group: Adw.ToggleGroup
  declare _brush_hint: Gtk.Label
  declare _terrains_box: Gtk.Box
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
  private _isNarrow = false
  private _tiles: ShownTiles | null = null
  /** The tile whose properties are shown. */
  private _chosen: number | null = null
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
          'sheet',
          'sheets_box',
          'sheet_scroller',
          'walls_toggle',
          'brush_group',
          'brush_hint',
          'terrains_box',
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
          'is-narrow': GObject.ParamSpec.boolean(
            'is-narrow',
            'Is narrow',
            'Whether this page itself has no room for the inspector beside the sheet',
            GObject.ParamFlags.READWRITE,
            false,
          ),
        },
      },
      TilesDetailPane,
    )
  }

  private _sheetZoom: SheetZoom
  private _beside: SheetsBeside<SheetBeside>

  constructor() {
    super()
    this._sheetZoom = new SheetZoom(this._sheet, this._sheet_scroller)
    this._beside = new SheetsBeside({
      box: this._sheets_box,
      open: this._sheet,
      zoom: this._sheetZoom,
      walls: this._walls_toggle,
      wordOf: wordOnSheet,
      onDrawn: (sheet, spriteSetId) => {
        sheet.takes = this._sheet.takes
        // What was done on it is done there as soon as that is the open one.
        this._listenTo(sheet, signalsOf(sheet), (deed) => void this._actions?.openBeside(spriteSetId).then(deed))
      },
    })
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
    this._sheetZoom.connect(this.signals)
    wireTileEditing(
      this.signals,
      { inspector: this._inspector, sheetClose: this._sheet_close },
      {
        clearTileSelection: () => this._actions?.clearTileSelection(),
        setCollision: (preset) => this._actions?.setCollision(preset),
        setBridge: (on) => this._actions?.setBridges(null, on),
        setSurface: (surface) => this._actions?.setSurface(surface),
        setWords: (text, shown) => this._actions?.setWords(text, shown),
        nextCollection: () => this._actions?.nextCollection(),
        stopCollecting: () => this.stopCollecting(),
        editShape: () => this._actions?.editShape(),
        drawOn: () => this._actions?.drawOn(),
        deletePicture: () => this._actions?.deletePicture(),
      },
    )
    this.signals.connect(this._inspector, 'notify::title', () => this._showSheetTitle())
    this.signals.connect(this._edit_button, 'clicked', () => {
      this._actions?.editAppearance()
    })
    this.signals.connect(this._brush_group, 'notify::active-name', () => this._applyBrushMode())
    this.signals.connect(this._terrains_row, 'activated', () => this._actions?.editTerrains())
    this._listenTo(this._sheet, this.signals, (deed) => deed())
    // It took the lower half of the page: the tile may be under the edge now.
    this.signals.connect(this._tile_sheet, 'notify::child-revealed', () => {
      if (this._tile_sheet.get_child_revealed()) scrollRectIntoView(() => this._chosenPlace())
    })
    this.signals.connect(this._piece_editor, 'piece-made', (_e: PieceEditor, above: number) =>
      this._actions?.makePiece(above),
    )
    this.signals.connect(this._piece_editor, 'piece-moved', (_e: PieceEditor, above: number) =>
      this._actions?.movePiece(above),
    )
    this.signals.connect(this._piece_editor, 'piece-apart', () => this._actions?.takePieceApart())
    // The group's state survives an unmap; re-apply it so the sheet
    // agrees with the visibly active toggle.
    this._applyBrushMode()
  }

  /** What somebody does on a sheet; `run` does it. */
  private _listenTo(sheet: TileSheet, signals: SignalScope, run: (deed: () => void) => void): void {
    signals.connect(sheet, 'tiles-painted', (_s: TileSheet, tileIds: number[]) => run(() => this._paint(tileIds)))
    signals.connect(sheet, 'tile-selected', (_s: TileSheet, tileId: number) => {
      const isAlone = sheet.isTileAlone
      run(() => {
        if (this._isMarking) this._actions?.markPiece(null)
        else this._actions?.selectTile(tileId, isAlone)
      })
    })
    // Only while pictures are marked: else the sheet takes one tile at a time.
    signals.connect(sheet, 'stamp-selected', (_s: TileSheet, { span }: SheetStampPick) =>
      run(() => this._actions?.markPiece(span)),
    )
  }

  private _paint(tileIds: number[]): void {
    const preset = this._brushPreset()
    if (this._isCollecting) this._actions?.collectTiles(tileIds)
    // Like the collecting: a stroke that starts on a bridge takes away.
    else if (this._isBridging) this._actions?.setBridges(tileIds, !this._bridges.has(tileIds[0]))
    else if (preset) this._actions?.setCollisions(tileIds, preset)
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
    // In pixels as on the World page: a drawer keeps its width free also while it is shut.
    this._tile_split.set_sidebar_width_unit(value ? Adw.LengthUnit.PX : Adw.LengthUnit.SP)
    // Re-home the tile inspector: right sidebar (desktop) ↔ bottom sheet
    // (phone).
    this._placeInspector()
  }

  get isNarrow(): boolean {
    return this._isNarrow ?? false
  }

  set isNarrow(value: boolean) {
    if (this._isNarrow === value) return
    this._isNarrow = value
    this.notify('is-narrow')
    this._placeInspector()
  }

  /** The inspector slides up below the sheet. */
  private get _isBelow(): boolean {
    return this.inspectorCollapsed || this.isNarrow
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
   * Show the tileset page. The sheet is filled separately by
   * {@link showTiles} — it can finish loading long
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

  /** Show a sheet in one, as it was drawn. The same one again keeps its place and what is chosen on it. */
  showTiles(tiles: ShownTiles): void {
    if (!isSameSheet(this._tiles, tiles)) {
      this._sheet.setSheet(tiles.texture, tiles.grid)
      this._sheet.setPictures(tiles.texture, tiles.grid, tiles.sprites)
    }
    this._tiles = tiles
    this._sheet.setWords(tiles.describe)
    this._sheet.setCollision(tiles.collision)
  }

  /** Show `all` the sheets one card stands for below each other. One alone is the open one. */
  showBeside(all: readonly SheetBeside[], openId: string): void {
    this._beside.show(all, openId)
  }

  /** What the tiles on screen block now. */
  setCollision(collision: TileCollisionMap | null): void {
    this._sheet.setCollision(collision)
  }

  /** The same for a sheet that is not the open one. */
  setCollisionBeside(spriteSetId: string, collision: TileCollisionMap | null): void {
    this._beside.setCollision(spriteSetId, collision)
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

  /** No sheet is open, or it did not load. */
  clearTiles(): void {
    this._tiles = null
    this._sheet.setSheet(null, null)
    this._beside.clear()
  }

  /**
   * Show one tile's properties, or nothing when no tile is picked. The
   * sheet's tile size decides which collision pictogram matches the
   * stored shape, so it travels with the sprite.
   */
  setSprite(def: SpriteDataSet | null, paintable: Gdk.Paintable | null, tileSize?: TileSize): void {
    this._chosen = def?.id ?? null
    this._ringChosen()
    this._inspector.setSprite(def, paintable, tileSize)
  }

  /** What the button to draw on the selected picture says, `null` where one cannot. */
  setDrawing(words: string | null): void {
    this._inspector.setDrawing(words)
  }

  /** Whether the selected picture can be deleted by itself. */
  setDeletable(canDelete: boolean): void {
    this._inspector.setDeletable(canDelete)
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
    this._tile_sheet.set_reveal_child(reveal && this._isBelow)
  }

  /** Show the tiles collected for a word, on the grid and in the inspector. */
  setCollected(sprites: readonly SpriteDataSet[]): void {
    this._sheet.markTiles(sprites.map(({ id }) => id))
    this._inspector.setCollected(sprites)
    this.revealTileSheet(true)
  }

  /** Show the pictures of the sheet and ask about the marked one; `null` without a sheet to mark on. */
  showPieces(view: PiecesView | null): void {
    this._framePieces(view?.pieces ?? [])
    this._piece_editor.showPiece(view?.shown ?? null, view?.isPiece ?? false)
    this.revealTileSheet(this._isMarking)
  }

  private _showSheetTitle(): void {
    this._sheet_title.set_label(this._isMarking ? _('Picture') : this._inspector.title)
  }

  private _framePieces(pieces: readonly SheetPiece[]): void {
    this._sheet.setPieces(pieces)
    this._sheet.setFrames(pieces.map((span) => ({ span, tone: 'idle' })))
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

  /** Near and far on the sheet; `null` while none is on screen. */
  get sheetZoom(): SheetZoom | null {
    return this._sheet.get_mapped() ? this._sheetZoom : null
  }

  /** Which tiles of the shown sheet one walks over. They are marked while that brush is in hand. */
  setBridges(tileIds: readonly number[]): void {
    this._bridges = new Set(tileIds)
    if (this._isBridging) this._sheet.markTiles(tileIds)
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
    const takes = this._isMarking ? 'block' : painting || this._isCollecting ? 'paint' : 'one'
    for (const sheet of [this._sheet, ...this._beside.all.values()]) sheet.takes = takes
    this._ringChosen()
    // The collected ones stay marked when the page comes back on screen.
    if (!this._isCollecting) this._sheet.markTiles(this._isBridging ? this._bridges : [])
    this._actions?.setCollecting(this._isCollecting)
    this._showBrushHint()
    this._showMarking()
    if (painting && !this._walls_toggle.get_active()) this._walls_toggle.activate()
  }

  /** A finger sees no tooltip, and does not find by itself that it has to hold first. */
  private _showBrushHint(): void {
    const hint = BRUSH_HINTS[this._brush_group.get_active_name() ?? '']
    this._brush_hint.set_visible(hint !== undefined)
    this._terrains_box.set_visible(hint === undefined)
    if (hint) this._brush_hint.set_label(`${_(hint)} ${_('Drag for many. With a finger, hold first and then drag.')}`)
  }

  private _showMarking(): void {
    const marking = this._isMarking
    const isOver = !marking && this._piece_editor.get_visible()
    this._inspector.set_visible(!marking)
    this._piece_editor.set_visible(marking)
    this._showSheetTitle()
    if (isOver) {
      this._framePieces([])
      this.revealTileSheet(false)
    }
    this._actions?.setMarking(marking)
  }

  /** Only where a tap chooses: while tiles are painted or marked the ring would name another one. */
  private _ringChosen(): void {
    if (this._brush_group.get_active_name() === 'select') this._sheet.selectTile(this._chosen ?? -1)
  }

  private _chosenPlace(): { widget: Gtk.Widget; rect: SheetRect } | null {
    const [grid, chosen] = [this._sheet.grid, this._chosen]
    const rect = grid && chosen !== null ? this._sheet.rectOfSpan(spanOfIndex(grid, chosen)) : null
    return rect && { widget: this._sheet, rect }
  }

  /**
   * Move the single tile inspector into the slot that matches the
   * current responsive layout: the pinned right sidebar, or the
   * bottom-sheet revealer where there is no room beside the sheet.
   * Toggles the sidebar's visibility to match.
   */
  private _placeInspector(): void {
    const isBelow = this._isBelow
    reparentWidget(this._inspector_box, isBelow ? this._sheet_slot : this._side_slot)
    this._piece_editor.setPhone(isBelow)
    this._inspector.setPhone(isBelow)
    // A finger pans. It would hit the bar where it wants the lowest row, and be a page further.
    for (const bar of [this._sheet_scroller.get_hscrollbar(), this._sheet_scroller.get_vscrollbar()]) {
      bar.set_can_target(!this.inspectorCollapsed)
    }
    this._tile_split.set_collapsed(isBelow)
    this._tile_split.set_show_sidebar(!isBelow)
    // The bottom sheet only reveals on tile-select; the sidebar is
    // always shown, so keep the sheet closed beside it.
    if (!isBelow) this._tile_sheet.set_reveal_child(false)
  }
}

function wordOnSheet({ pictures }: SheetBeside, cell: number): string | null {
  const sprite = pictures?.sprites.find(({ row, col }) => row * pictures.columns + col === cell)
  return sprite ? wordOfTile(sprite) : null
}

function isSameSheet(a: ShownTiles | null, b: ShownTiles): boolean {
  if (a?.texture !== b.texture) return false
  return (Object.keys(b.grid) as (keyof SheetGrid)[]).every((key) => a.grid[key] === b.grid[key])
}

GObject.type_ensure(TilesDetailPane.$gtype)
