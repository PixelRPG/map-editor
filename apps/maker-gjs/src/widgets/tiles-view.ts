import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'
import {
  type CharacterDefinition,
  type ColliderShape,
  floorSpriteIdOf,
  type GameProjectResource,
  type SpriteDataSet,
  spriteSetCollisionRefs,
  isSpriteRefSolid,
} from '@pixelrpg/engine'
import {
  CardGallery,
  type GdkSpriteSetResource,
  type PeerMarker,
  type SheetBeside,
  sheetGridOf,
  sayGone,
  type SheetZoom,
  SignalScope,
  type SpriteSetChoice,
  type StarterPackCard,
  StarterPackShelf,
  type PictureSizes,
  type SpriteSetImportResult,
  TerrainDefineDialog,
  type TerrainDraft,
  TileShapeDialog,
  tagsWritten,
  UntilShown,
  wordOfTile,
} from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { PieceEdit } from '../services/tiles-controller.ts'
import { canDrawOn } from '../services/draw-on-picture.ts'
import type { PicturePlace, PiecePlace } from '../services/picture-edits.ts'
import { type WholePicture, wholePicture } from '../services/whole-picture.ts'
import { isStepOfAnother } from '../services/delete-drawing.ts'
import { drawnFirst, isDrawnSheet, nameOfDrawn } from '../services/drawn-sheets.ts'
import { countMapsBySheet, isUsed, type SheetUsers, usersOfAll } from '../services/sheet-users.ts'
import { loadShelfPacks, packCards } from '../services/starter-pack-catalog.ts'
import { searchedPictures } from '../services/starter-names.ts'
import {
  type ActiveTileset,
  editableTilesetId,
  isBuiltInSpriteSet,
  moveBefore,
  resolvePaletteTarget,
  sheetAsCharacter,
  SORTABLE_FROM,
  sortTilesets,
  type TilesetSort,
} from '../services/tiles-view-model.ts'
import { DeletedRow } from './deleted-row.ts'
import { sheetBeside } from './scene-editor/listed-sheets.ts'
import { groupOfCards, LibrarySearch } from './library-search.ts'
import { AddGraphicsDialog } from './tiles/add-graphics-dialog.ts'
import {
  confirmDrawingsDelete,
  confirmSheetDelete,
  presentSheetInUse,
  presentSpriteSetImport,
  promptTilesetRename,
} from './tiles/tiles-dialogs.ts'
import { type MarkedSheet, PieceMarking } from './tiles/piece-marking.ts'
import type { ShownTiles, TileCollisionMap, TilesDetailActions, TilesDetailPane } from './tiles/tiles-detail-pane.ts'
import { wireAppearanceGallery, wireSort, wireTilesetGallery } from './tiles/tiles-view.wiring.ts'
import {
  animationCountLabel,
  buildAppearanceCard,
  buildAppearancePreview,
  buildTilesetCard,
  buildTilesetPreview,
} from './tiles/tileset-cards.ts'
import {
  drawingsOn,
  ensureSpriteSetLoaded,
  loadTilesetEntries,
  type TilesetEntry,
  tilesetCardFacts,
  tilesetName,
  tilesetSortKey,
} from './tiles/tileset-entries.ts'
import Template from './tiles-view.blp'

// Force registration so blueprint `$PixelRpg…` refs resolve at parse time.
GObject.type_ensure(CardGallery.$gtype)
GObject.type_ensure(DeletedRow.$gtype)
GObject.type_ensure(StarterPackShelf.$gtype)

/**
 * Typed view of the signals {@link TilesView} registers, layered on the parent's
 * own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface TilesViewSignals extends Adw.Bin.SignalSignatures {
  'notify::active-item-id': (pspec: GObject.ParamSpec) => void
  'spriteset-imported': (result: SpriteSetImportResult) => void
  'spriteset-rename-requested': (spriteSetId: string, name: string) => void
  'spriteset-reorder-requested': (orderedIds: string[]) => void
  'spriteset-delete-requested': (spriteSetIds: string[]) => void
  'detail-requested': () => void
  'detail-title': (title: string) => void
  'detail-gone': () => void
}

/**
 * The Library's **Graphics** gallery — tilesets and appearances as raw
 * assets, in two card sections over one search + sort. The detail half
 * is a {@link TilesDetailPane} in the `LibraryView` host's one
 * `Adw.NavigationSplitView`, joined by {@link attachDetail} so each
 * half connects its handlers in its own `vfunc_map` (a collapsed split
 * unmaps the sidebar while the detail shows).
 *
 * The host owns the navigation: this widget asks for the detail with
 * `detail-requested` and names it with `detail-title`.
 *
 * A tileset's detail is its full palette plus the tile inspector; an
 * appearance's is a read-only glance whose "Edit animations" jumps to
 * the Characters matrix, the authoring home. Each section's "+" imports
 * one (the same `SpriteSetImportDialog` the character dialog uses), and
 * each project sheet's card carries a delete affordance.
 *
 * The first entry is selected on arrival (REDESIGN.md § 4.4 — the detail
 * is never a "No selection" pane), but silently: an auto-selection emits
 * `detail-title` and never `detail-requested`, so a phone is not drilled
 * into a detail nobody asked for. The selection is this page's own and
 * survives a chip switch.
 *
 * Inspector edits mutate the `SpriteSetData` in memory, push the change
 * to the engine's live tilemap via `refreshTileSolidsForSprite`, and
 * persist the JSON via host-supplied callbacks (the host owns file IO).
 * Tileset create/delete also route to the host (shared with the Cast
 * controller's sprite-set CRUD + collab broadcast).
 */
export class TilesView extends Adw.Bin {
  declare _tilesets_gallery: CardGallery
  declare _search_place: Adw.Clamp
  declare _nothing_found: Gtk.Label
  declare _tilesets_section: Gtk.Box
  declare _appearances_section: Gtk.Box
  declare _sort_dropdown: Gtk.DropDown
  // ── Appearances (character sprite sheets) gallery ──
  // Asset management only: import / delete / glance. Editing an
  // appearance's animations happens in the Characters matrix — the
  // detail's "Edit animations" jumps there (`win.edit-appearance`).
  declare _appearances_gallery: CardGallery
  declare _deleted_row: DeletedRow
  declare _starter_shelf: StarterPackShelf
  declare _none_slot: Gtk.Box
  declare _sections: Gtk.Box

  /** The content half, joined by {@link attachDetail}. */
  private _detail: TilesDetailPane | null = null

  /** Near and far on the open sheet; `null` while none is on screen. */
  get sheetZoom(): SheetZoom | null {
    return this._detail?.sheetZoom ?? null
  }

  private signals = new SignalScope()
  private _fullView = false
  private _collapsed = false
  private _packCards: StarterPackCard[] = []
  private _spriteSets: TilesetEntry[] = []
  /** tileset id → how many maps reference it (for the card's "used by K" line). */
  private _mapUsage = new Map<string, number>()
  private _sort: TilesetSort = 'default'
  /**
   * The selected tileset AND the state of the grid on screen for it —
   * one field, written only by {@link _syncPalette}. Two separate fields
   * (an id plus whatever the palette happened to be showing) is how a
   * failed sheet load left the previous set's tiles under the new set's
   * id, after which a tile click wrote that sprite id into the new set.
   */
  private _active: ActiveTileset | null = null
  private _opening: Promise<void> = Promise.resolve()
  private readonly _tilesetCards = new UntilShown(this)
  private readonly _appearanceCards = new UntilShown(this)
  /** The tiles of the open set, in the detail. */
  private _grid: UntilShown | null = null
  /** Whose maps are to be counted before the cards say how many use a sheet. */
  private _uncounted: GameProjectResource | null = null
  private _selectedSpriteId: number | null = null
  /** It was taken by itself, though it is a part of a larger picture. */
  private _isAlone = false
  /** The tiles somebody collects to say what they are, `null` while nobody does. */
  private _collected: readonly number[] | null = null
  private _onPiecesChanged: ((spriteSetId: string, edit: PieceEdit) => void) | null = null
  private readonly _marking = new PieceMarking({
    sheet: () => this._markedSheet(),
    detail: () => this._detail,
    hero: async () => (await this.pictureSizes?.hero()) ?? null,
    change: (id, edit) => this._onPiecesChanged?.(id, edit),
  })
  // Which kind the detail + the lit card currently reflect. Both
  // sections share one detail pane and a select→show interaction; this
  // tracks which one is showing so a re-hydrate keeps the right card lit
  // and the detail renders the right page (palette vs. glance).
  private _activeKind: 'tileset' | 'appearance' = 'tileset'
  /**
   * Whether the current selection is one the page made for itself
   * (§ 4.4: never a "No selection" pane) rather than one anybody picked.
   *
   * It matters because the two sections are filled by two different
   * callers and the cast controller runs first: `setAppearances` would
   * light the first appearance while the tileset list was still empty,
   * and `setProject` then had to leave that glance alone. An auto-made
   * selection is provisional, so `setProject` may upgrade it to the
   * first tileset — the section the Graphics gallery leads with.
   */
  private _autoSelected = false

  /** Set by the window: who a drawing is compared with when it comes in. */
  pictureSizes: PictureSizes | null = null

  // Appearance state. Sourced from the cast controller (the owner of
  // sprite-sheet data) via `setAppearances`, NOT from `setProject` — so
  // an animation edit re-renders cheaply off the controller's memoised
  // preview cache instead of re-wrapping every tileset.
  private _appearances: SpriteSetChoice[] = []
  private _appearanceSetsById = new Map<string, GdkSpriteSetResource | null>()
  private _activeAppearanceId: string | null = null
  /** The sheet that was open is gone; nothing is open until somebody picks, or it comes back. */
  private _goneId: string | null = null
  /** Last value `active-item-id` was notified with — see `_notifyActiveItem`. */
  private _announcedItemId = ''

  private _onCollisionChanged: ((spriteSetId: string, spriteId: number, preset: string) => void) | null = null
  private _onBridgesChanged: ((spriteSetId: string, spriteIds: number[], on: boolean) => void) | null = null
  private _onCollisionsChanged: ((spriteSetId: string, spriteIds: number[], preset: string) => void) | null = null
  private _onShapesChanged: ((spriteSetId: string, spriteId: number, shapes: ColliderShape[]) => void) | null = null
  private _onSurfaceChanged: ((spriteSetId: string, spriteId: number, surface: string | null) => void) | null = null
  private _onTagsChanged: ((spriteSetId: string, tags: ReadonlyMap<number, readonly string[]>) => void) | null = null
  /** What a new brush's id has to carry, so that it is not a friend's (`ProjectStore.idMark`). */
  idMark: () => string | undefined = () => undefined
  private _onTerrainSaved: ((spriteSetId: string, draft: TerrainDraft) => void) | null = null
  private _onTerrainDeleted: ((spriteSetId: string, terrainId: string) => void) | null = null
  /** The sheet that {@link showReturned} waits for. */
  private _returned: string | null = null
  private _sheetUsers: ((spriteSetId: string) => SheetUsers) | null = null
  private _drawOn: ((place: PicturePlace | PiecePlace) => void) | null = null
  private _deletePicture: ((place: PicturePlace) => boolean) | null = null
  // Deleting an appearance routes to the host (it owns sprite-set data +
  // collab broadcast); keyed by sheet id. Animation edits live in Cast.
  private _onDeleteAppearanceRequested: ((sheetId: string) => void) | null = null

  static {
    GObject.registerClass(
      {
        GTypeName: 'TilesView',
        Template,
        InternalChildren: [
          'tilesets_gallery',
          'search_place',
          'nothing_found',
          'tilesets_section',
          'appearances_section',
          'sort_dropdown',
          'appearances_gallery',
          'starter_shelf',
          'none_slot',
          'sections',
          'deleted_row',
        ],
        Properties: {
          // Pushed down from the Library host so the import dialog this
          // view presents inherits the window's tier.
          'full-view': GObject.ParamSpec.boolean(
            'full-view',
            'Full view',
            'Whether the dialogs this view presents show their advanced rows',
            GObject.ParamFlags.READWRITE,
            false,
          ),
          // True on a phone, where the detail pane is out of sight.
          'inspector-collapsed': GObject.ParamSpec.boolean(
            'inspector-collapsed',
            'Inspector collapsed',
            'Whether the Library is collapsed to one pane (narrow)',
            GObject.ParamFlags.READWRITE,
            false,
          ),
          // What the Library host announces as our awareness place.
          // A property rather than a signal so a late listener (the
          // window wires presence after construction) can still read
          // where we already are.
          'active-item-id': GObject.ParamSpec.string(
            'active-item-id',
            'Active item id',
            'Id of the tileset or appearance currently selected, for presence — empty when none',
            GObject.ParamFlags.READABLE,
            '',
          ),
        },
        Signals: {
          // A tileset was imported via this view's dialog — payload is
          // the `SpriteSetImportResult`. The host routes it to the
          // shared sprite-set import path (copy + register + broadcast).
          'spriteset-imported': { param_types: [GObject.TYPE_JSOBJECT] },
          // The user renamed a tileset — payload is its id + the new name.
          // The host re-persists the descriptor + broadcasts the update.
          'spriteset-rename-requested': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] },
          // The user drag-reordered the tileset cards — payload is the
          // full ordered id list. The host rewrites `data.spriteSets[]`
          // order + persists (display order; local, not collab-synced).
          'spriteset-reorder-requested': { param_types: [GObject.TYPE_JSOBJECT] },
          // The user confirmed deleting a tileset — payload is its id.
          // The host removes the files + reference + broadcasts.
          'spriteset-delete-requested': { param_types: [GObject.TYPE_JSOBJECT] },
          // The user picked a card: show the detail half (on a collapsed
          // split that is the phone's drill-down).
          'detail-requested': {},
          // What the detail is showing, for the host's one header.
          'detail-title': { param_types: [GObject.TYPE_STRING] },
          // See `ObjectsView`.
          'detail-gone': {},
        },
      },
      TilesView,
    )
  }

  declare connect: GObject.SignalMethods<this, TilesViewSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, TilesViewSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, TilesViewSignals>['emit']

  /** The tilesets as they are sorted, by the name of their cards. */
  private _listed: readonly { readonly id: string; readonly name: string }[] = []
  private readonly _search = new LibrarySearch({
    open: (id) => {
      if (this._listed.some((entry) => entry.id === id)) this.focusTileset(id)
      else this.focusAppearance(id)
    },
    shown: ({ isTyped, isNothing }) => {
      this._nothing_found.set_visible(isNothing)
      // What is found stands in the order in which it fits.
      this._sort_dropdown.set_visible(!isTyped && this._spriteSets.length >= SORTABLE_FROM)
    },
  })

  constructor() {
    super()
    this._search_place.set_child(this._search.entry)
    // Tilesets are drag-reorderable (cosmetic display order); the Cast
    // galleries leave this off.
    this._tilesets_gallery.reorderable = true
  }

  /**
   * Join this gallery to its {@link TilesDetailPane}. Called once, from
   * the `LibraryView` host's constructor: the pane's own handlers live
   * in ITS `vfunc_map`, so the gestures it reports must be connected
   * outside any map scope — a collapsed split unmaps this half while
   * the detail is on screen.
   */
  attachDetail(detail: TilesDetailPane): void {
    this._detail = detail
    this._grid = new UntilShown(detail)
    detail.bindActions(this._detailActions())
    this._placeEmptyPage()
    this._refreshDetail()
  }

  private _detailActions(): TilesDetailActions {
    return {
      openBeside: (id) => this._openBeside(id),
      selectTile: (tileId, isAlone) => this._selectTile(tileId, isAlone),
      clearTileSelection: () => this._clearTileSelection(),
      setCollision: (preset) => this._applyCollision(preset),
      setCollisions: (tileIds, preset) => this._applyCollisions(tileIds, preset),
      setBridges: (tileIds, on) => this._applyBridges(tileIds, on),
      setSurface: (surface) => this._applySurface(surface),
      collectTiles: (tileIds) => this._collectTiles(tileIds),
      setWords: (text, shown) => this._applyWords(text, shown.split(', ')),
      nextCollection: () => {
        this._collected = []
        this._refreshInspector()
      },
      setCollecting: (collecting) => this._setCollecting(collecting),
      setMarking: (marking) => {
        if (marking) this._clearSelected()
        this._marking.setOn(marking)
      },
      markPiece: (span) => this._marking.mark(span),
      makePiece: (above) => this._marking.make(above),
      movePiece: (above) => this._marking.move(above),
      takePieceApart: () => this._marking.takeApart(),
      editAppearance: () => {
        if (this._activeAppearanceId) this._editAppearanceInCast(this._activeAppearanceId)
      },
      editShape: () => this._presentShapeEditor(),
      drawOn: () => {
        const spriteSetId = this._editableTilesetId()
        if (!spriteSetId || this._selectedSpriteId === null) return
        const tile = { spriteSetId, spriteId: this._selectedSpriteId }
        this._drawOn?.((!this._isAlone && this._wholePicture()) || tile)
      },
      deletePicture: () => {
        const spriteSetId = this._editableTilesetId()
        if (!spriteSetId || this._selectedSpriteId === null) return
        // What was just typed belongs to the picture, also when it comes back.
        this._detail?.finishWords()
        const isGone = this._deletePicture?.({ spriteSetId, spriteId: this._selectedSpriteId })
        if (isGone) this._clearTileSelection()
      },
      editTerrains: () => this.editTerrains(''),
    }
  }

  /**
   * Open the ground-brush dialog on the shown tileset, on the page
   * `target` names (see `win.edit-terrains`). Public because that
   * action reaches it too, not only the detail pane's row.
   */
  editTerrains(target: string): void {
    this._presentTerrainDialog(target)
  }

  /**
   * Signals wire in `vfunc_map` (not the constructor) so they
   * re-connect on every (re)map — `vfunc_unmap` does
   * `SignalScope.disconnectAll`. Without this, navigating away from
   * the Graphics page and back left the card connections disconnected,
   * so clicking a card no longer refreshed the detail.
   */
  vfunc_map(): void {
    super.vfunc_map()
    this.signals.connect(this._starter_shelf, 'pack-selected', (_s: StarterPackShelf, packId: string) => {
      this.activate_action('win.add-starter-pack', GLib.Variant.new_string(packId))
    })
    wireSort(this.signals, this._sort_dropdown, (sort) => {
      this._sort = sort
      this._rebuildGallery()
    })
    wireTilesetGallery(this.signals, this._tilesets_gallery, {
      select: (id) => this._selectTileset(id),
      openDetail: () => this.emit('detail-requested'),
      requestRename: (id) => this._presentRenameTileset(id),
      requestReorder: (draggedId, targetId) => this._reorderTilesets(draggedId, targetId),
      requestDelete: (id) => this._confirmDeleteTileset(id),
    })
    wireAppearanceGallery(this.signals, this._appearances_gallery, {
      select: (id) => this._selectAppearance(id),
      editInCast: (id) => this._editAppearanceInCast(id),
      requestDelete: (id) => this._confirmDeleteAppearance(id),
    })
  }

  vfunc_unmap(): void {
    this.signals.disconnectAll()
    super.vfunc_unmap()
  }

  /**
   * Wire host callbacks for property mutations. Decouples this view
   * from the file-IO + engine-refresh path — same pattern as
   * `CastView.bindCallbacks`.
   */
  bindCallbacks(callbacks: {
    setCollision: (spriteSetId: string, spriteId: number, preset: string) => void
    setCollisions: (spriteSetId: string, spriteIds: number[], preset: string) => void
    setBridges: (spriteSetId: string, spriteIds: number[], on: boolean) => void
    changePieces: (spriteSetId: string, edit: PieceEdit) => void
    setShapes: (spriteSetId: string, spriteId: number, shapes: ColliderShape[]) => void
    setSurface: (spriteSetId: string, spriteId: number, surface: string | null) => void
    setTags: (spriteSetId: string, tags: ReadonlyMap<number, readonly string[]>) => void
    setTerrain: (spriteSetId: string, draft: TerrainDraft) => void
    removeTerrain: (spriteSetId: string, terrainId: string) => void
    sheetUsers: (spriteSetId: string) => SheetUsers
    drawOn: (place: PicturePlace | PiecePlace) => void
    /** Answers whether it is gone: it stays as long as something shows it. */
    deletePicture: (place: PicturePlace) => boolean
  }): void {
    this._onCollisionChanged = callbacks.setCollision
    this._onCollisionsChanged = callbacks.setCollisions
    this._onBridgesChanged = callbacks.setBridges
    this._onPiecesChanged = callbacks.changePieces
    this._onShapesChanged = callbacks.setShapes
    this._onSurfaceChanged = callbacks.setSurface
    this._onTagsChanged = callbacks.setTags
    this._onTerrainSaved = callbacks.setTerrain
    this._onTerrainDeleted = callbacks.removeTerrain
    this._sheetUsers = callbacks.sheetUsers
    this._drawOn = callbacks.drawOn
    this._deletePicture = callbacks.deletePicture
  }

  /**
   * Wire the appearance (sprite-sheet) asset callbacks. Set once by the
   * host, which routes them to the project store — the single owner of
   * sprite-set data + collab broadcast. Only deletion lives here now;
   * animation authoring moved to the Cast view.
   */
  bindAppearanceCallbacks(callbacks: { deleteAppearance: (sheetId: string) => void }): void {
    this._onDeleteAppearanceRequested = callbacks.deleteAppearance
  }

  /**
   * Push the project's appearance (character-kind sprite-sheet) list +
   * the shared preview-resource map into the Graphics page. Called by
   * the host on every cast-controller refresh (project load + any
   * sprite-set or animation mutation). Preserves the active appearance
   * across re-pushes so an in-flight animation edit keeps its detail.
   * `isOther`: they are of another project.
   */
  setAppearances(
    sheets: SpriteSetChoice[],
    spriteSetsById: Map<string, GdkSpriteSetResource | null>,
    isOther = false,
  ): void {
    const open = this._appearances.find((s) => s.id === this._activeAppearanceId)
    this._appearances = sheets
    this._placeEmptyPage()
    this._appearanceSetsById = spriteSetsById
    if (isOther) this._goneId = null
    if (open && !sheets.some((s) => s.id === open.id)) {
      if (!isOther && this._activeKind === 'appearance') this._takenAway(open.id, open.name)
      this._activeAppearanceId = null
    }
    // Nothing selected in EITHER section: a project of appearances only
    // (no tilesets) still gets a filled detail. Set before the rebuild
    // so the card lights in the same pass. The one that was open and is
    // back is open again, and nothing else in its place.
    const shown = this._goneId ?? sheets[0]?.id
    if (!this._active && !this._activeAppearanceId && sheets.some((s) => s.id === shown)) {
      this._activeAppearanceId = shown
      this._activeKind = 'appearance'
      this._autoSelected = this._goneId === null
      this._goneId = null
    }
    this._rebuildAppearancesGallery()
    // If the user is currently on an appearance, refresh it (e.g. an
    // animation edit changed the count). Tileset details are untouched.
    if (this._activeKind === 'appearance') this._refreshDetail()
    this._notifyActiveItem()
    this._lookForReturned()
  }

  /**
   * Replace the view's data from a freshly loaded project resource.
   * Called by the host when entering the Library's Graphics chip and
   * after any tile-property mutation or tileset create/delete so the
   * gallery + detail reflect the persisted state. `isOther`: it is another
   * project than the one before.
   */
  async setProject(project: GameProjectResource | null, isOther = false): Promise<void> {
    if (!project) {
      this._clearProject()
      return
    }

    if (isOther) this._goneId = null
    const entries = await loadTilesetEntries(project)
    const open = this._activeSpriteSet()
    this._spriteSets = entries
    this._placeEmptyPage()
    const isGone = open !== null && !project.spriteSets.has(open.id)
    // Is there more that somebody drew, the card stays and what is left of it is shown.
    const hasMore = isGone && isDrawnSheet(open) && entries.some(isDrawnSheet)
    if (!isOther && isGone && !hasMore) this._takenAway(open.id, tilesetName(open))
    this._refreshStarterShelf(project)
    this._uncounted = project

    // Keep the active tileset if still present. Otherwise fall back to
    // the first one — but only when the OTHER section holds no selection
    // a person made, so a showing appearance glance is not yanked away.
    const keepId =
      this._active && this._spriteSets.some((entry) => entry.id === this._active?.id)
        ? (this._active?.id ?? null)
        : null
    const showingPickedAppearance = this._activeKind === 'appearance' && !this._autoSelected
    const nextId = this._goneId ?? this._spriteSets[0]?.id
    const canShow = !showingPickedAppearance && this._spriteSets.some(({ id }) => id === nextId)
    const fallbackId = canShow ? nextId : null
    await this._syncPalette(keepId ?? fallbackId)
    if (!keepId && fallbackId) {
      // Tilesets lead the gallery, so they win the provisional pick that
      // `setAppearances` may have made before this list existed.
      const wasAppearance = this._activeKind === 'appearance'
      this._activeKind = 'tileset'
      this._autoSelected = this._goneId === null
      this._goneId = null
      if (wasAppearance) this._rebuildAppearancesGallery()
    }
    this._rebuildGallery()
    if (this._activeKind === 'tileset') this._refreshDetail()
    this._notifyActiveItem()
    this._lookForReturned()
  }

  /** Count again which maps use which sheet: a map came or went, the sheets are the same. */
  refreshMapUsage(project: GameProjectResource | null): void {
    if (!project) return
    this._uncounted = project
    this._rebuildGallery()
  }

  private _countMaps(): void {
    const maps = this._uncounted?.maps
    this._uncounted = null
    if (!maps) return
    const datas = [...maps.values()].flatMap(({ mapData }) => (mapData ? [mapData] : []))
    this._mapUsage = countMapsBySheet(datas, (id) => this._cardOf(id))
  }

  showDeleted(pages: ReadonlySet<string>): void {
    this._deleted_row.showFor(pages)
  }

  /**
   * `id` was deleted here. Was it open, nothing is: whoever deleted it would have
   * "Delete" of the next one under the finger, see `ObjectsView.setObjects`.
   */
  leaveSheet(id: string): void {
    if (this.activeItemId !== id) return
    this._leaveOpen(id)
    this.emit('detail-gone')
  }

  /** A friend deleted what is open here. */
  private _takenAway(id: string, name: string): void {
    if (this._detail) sayGone(this._detail, name)
    this._leaveOpen(id)
  }

  /** All the sheets that are one card with `id`: what somebody drew is one, however many sheets it is on. */
  private _together(id: string): TilesetEntry[] {
    const isOne = isDrawnSheet({ id }) ? isDrawnSheet : (entry: TilesetEntry) => entry.id === id
    return this._spriteSets.filter(isOne)
  }

  private _cardOf(id: string): string {
    return this._together(id)[0]?.id ?? id
  }

  private _nameOf(entry: TilesetEntry): string {
    return isDrawnSheet(entry) ? nameOfDrawn(this._spriteSets, tilesetName) : tilesetName(entry)
  }

  private _leaveOpen(id: string): void {
    this._goneId = id
    this._activeAppearanceId = null
    void this._syncPalette(null)
    this._tilesets_gallery.setActiveId(null)
    this._appearances_gallery.setActiveId(null)
    this._refreshDetail()
    this._notifyActiveItem()
  }

  /** Show a sheet that was brought back, as soon as its card is here: the galleries are filled a moment later. */
  showReturned(id: string): void {
    this._returned = id
    this._lookForReturned()
  }

  private _lookForReturned(): void {
    const id = this._returned
    if (id === null) return
    if (this._spriteSets.some((entry) => entry.id === id)) {
      this._returned = null
      this.focusTileset(id)
      this._tilesetCards.catchUp()
      this._search.reveal(this._cardOf(id))
      this._tilesets_gallery.revealActive()
    } else if (this._appearances.some((sheet) => sheet.id === id)) {
      this._returned = null
      this.focusAppearance(id)
    }
  }

  /** Select a tileset by id + show its detail (host / MCP entry). */
  focusTileset(id: string): void {
    this._selectTileset(id)
  }

  /**
   * Select an appearance (sprite-sheet) by id, show its glance and
   * scroll its card into view — the Appearances section sits below the
   * tilesets, so a deep link would otherwise light a card the user
   * cannot see. Used by the `win.open-appearance` action + the character
   * detail's "Edit animations" deep-link (asset management). Animations
   * are authored under Characters — the glance's button jumps there.
   */
  focusAppearance(id: string): void {
    this._selectAppearance(id)
    this._appearanceCards.catchUp()
    this._search.reveal(id)
    this._appearances_gallery.revealActive()
  }

  /**
   * Present the sprite-set import dialog as the "New tileset" flow. On
   * import it emits `spriteset-imported` with the result; the host runs
   * the shared copy + register + broadcast path and re-hydrates this
   * view. Reuses the exact dialog the Cast view uses for sprite-sets.
   */
  get fullView(): boolean {
    return this._fullView ?? false
  }

  set fullView(value: boolean) {
    if (this._fullView === value) return
    this._fullView = value
    this.notify('full-view')
  }

  get inspectorCollapsed(): boolean {
    return this._collapsed ?? false
  }

  set inspectorCollapsed(value: boolean) {
    if (this._collapsed === value) return
    this._collapsed = value
    this.notify('inspector-collapsed')
    this._syncPackShelf()
    this._placeEmptyPage()
  }

  private _placeEmptyPage(): void {
    if (!this._detail) return
    const isInList = this._collapsed && !this._hasPictures()
    this._detail.placeEmptyPage(this._none_slot, isInList)
    this._sections.set_visible(!isInList)
  }

  private _hasPictures(): boolean {
    return this._spriteSets.length + this._appearances.length > 0
  }

  /** The gallery's own shelf: only where the detail's is out of sight and no tileset exists. */
  private _syncPackShelf(): void {
    this._starter_shelf?.set_visible(this._packCards.length > 0 && this._collapsed && this._spriteSets.length === 0)
  }

  /**
   * The Tilesets "+": starter packs first, an image import second. A
   * pack the project holds already shows as added and cannot be tapped.
   */
  presentAddGraphicsDialog(): void {
    const dialog = new AddGraphicsDialog()
    dialog.setPacks(this._packCards)
    dialog.connect('pack-selected', (_d: AddGraphicsDialog, packId: string) => {
      this.activate_action('win.add-starter-pack', GLib.Variant.new_string(packId))
    })
    dialog.connect('import-requested', () => this.presentTilesetImportDialog())
    dialog.connect('draw-requested', () => this.activate_action('win.draw-tiles', null))
    dialog.present(this)
  }

  presentTilesetImportDialog(): void {
    presentSpriteSetImport(this, 'tileset', (result) => {
      this.emit('spriteset-imported', result)
    })
  }

  /**
   * Present the sprite-set import dialog as the "Import appearance" flow
   * (the Appearances "+" button, wired to `win.new-spriteset`). Same
   * dialog as the tileset import but tagged `character` so the copy +
   * register path files it as an appearance; routes through the shared
   * `spriteset-imported` signal → the cast controller's import path.
   */
  presentAppearanceImportDialog(): void {
    const add = (result: SpriteSetImportResult) => this.emit('spriteset-imported', result)
    presentSpriteSetImport(this, 'character', add, this.pictureSizes)
  }

  /**
   * Push the selected tile's properties into the inspector. Called
   * after every selection change + after host-driven mutations so
   * the inspector mirrors the latest persisted state.
   */
  refreshInspectorForSelection(): void {
    this._refreshInspector()
  }

  /**
   * Re-hatch the palette after a collision edit landed on the shown set.
   * Separate from {@link refreshInspectorForSelection} because the
   * inspector describes ONE tile while the hatch covers the whole grid.
   */
  refreshTileCollision(): void {
    const id = this._active?.id ?? null
    // A grid that waits reads both when it is filled.
    if (!this._grid?.isBehind) {
      this._detail?.setCollision(this._collisionFor(id))
      this._detail?.setBridges(this._bridgesOf(id))
      for (const one of id ? this._together(id) : [])
        this._detail?.setCollisionBeside(one.id, this._collisionFor(one.id))
    }
    this._marking.refresh()
  }

  /**
   * Re-read how many ground brushes the shown set has, after one was
   * defined or deleted — here rather than inside the dialog, so a
   * brush a PEER defined updates the row too.
   */
  refreshTerrainCount(): void {
    this._detail?.setTerrainCount(this._activeSpriteSet()?.resource.data?.terrains?.length ?? 0)
  }

  /**
   * Id of the selected tileset or appearance, for presence. Both
   * sections share one id space as far as a peer is concerned — the
   * place is "which graphic is Mia looking at", not which gallery.
   */
  get activeItemId(): string {
    return (this._activeKind === 'appearance' ? this._activeAppearanceId : this._active?.id) ?? ''
  }

  /**
   * Show who has each graphic open, keyed by sprite-set id (§ 4.7).
   * One map feeds both galleries; each only finds its own ids.
   */
  setPeerMarkers(byId: ReadonlyMap<string, readonly PeerMarker[]>): void {
    const onCards = Map.groupBy(byId, ([id]) => this._cardOf(id))
    this._tilesets_gallery.setPeerMarkers(new Map([...onCards].map(([id, all]) => [id, all.flatMap(([, one]) => one)])))
    this._appearances_gallery.setPeerMarkers(byId)
  }

  /**
   * Notify `active-item-id` when it actually moved. The selection is
   * spread over three fields written by four callers, so each writer
   * calls this instead of trying to notify precisely.
   */
  private _notifyActiveItem(): void {
    const id = this.activeItemId
    if (id === this._announcedItemId) return
    this._announcedItemId = id
    this.notify('active-item-id')
  }

  /** Feed the empty state's pack shelf: a card says whether the project already holds the pack. */
  private _refreshStarterShelf(project: GameProjectResource): void {
    this._packCards = packCards(loadShelfPacks(), project.data?.spriteSets)
    this._detail?.setStarterPacks(this._packCards)
    this._starter_shelf.setCards(this._packCards)
    this._syncPackShelf()
  }

  /** Spinner on a pack card while the window copies the pack. */
  setStarterPackBusy(packId: string | null): void {
    this._detail?.setStarterPackBusy(packId)
    this._starter_shelf.setBusy(packId)
  }

  private _clearProject(): void {
    this._returned = null
    this._spriteSets = []
    this._active = null
    this._selectedSpriteId = null
    this._placeEmptyPage()
    this._activeKind = 'tileset'
    this._activeAppearanceId = null
    this._goneId = null
    this._autoSelected = false
    this._uncounted = null
    this._rebuildGallery()
    this._detail?.setStarterPacks([])
    this._packCards = []
    this._starter_shelf.setCards([])
    this._grid?.fillWith(() => this._detail?.clearTiles())
    this._detail?.setSprite(null, null)
    this._refreshDetail()
    this._notifyActiveItem()
  }

  private _mapUsers(id: string): number {
    return this._mapUsage.get(id) ?? 0
  }

  private _rebuildGallery(): void {
    this._tilesetCards.fillWith(() => this._fillGallery())
  }

  private _fillGallery(): void {
    this._countMaps()
    // A dropdown that is gone must not keep sorting.
    if (this._spriteSets.length < SORTABLE_FROM && this._sort !== 'default') {
      this._sort = 'default'
      this._sort_dropdown.set_selected(0)
    }
    const keyOf = (entry: TilesetEntry) => tilesetSortKey(entry, this._nameOf(entry), this._mapUsers(entry.id))
    const cards = this._spriteSets.filter(({ id }) => this._cardOf(id) === id)
    const entries = sortTilesets(cards, keyOf, this._sort)
    const byId = new Map(entries.map((entry) => [entry.id, entry]))
    this._tilesets_gallery.setItems(
      entries.map((entry) => {
        const [, ...more] = this._together(entry.id)
        return buildTilesetCard(tilesetCardFacts([entry, ...more], this._nameOf(entry), this._mapUsers(entry.id)))
      }),
      (item) => {
        const entry = byId.get(item.id)
        return entry ? buildTilesetPreview(entry.id, entry.gdk) : null
      },
    )
    // Only one card across both galleries is lit — the active selection's.
    const openId = this._activeKind === 'tileset' ? this._active?.id : undefined
    this._tilesets_gallery.setActiveId(openId === undefined ? null : this._cardOf(openId))
    this._listed = entries.map((entry) => ({ id: entry.id, name: this._nameOf(entry) }))
    this._searchThem()
  }

  /** Both kinds under one search: who looks for "forest" does not know which of the two it is. */
  private _searchThem(): void {
    this._search.setGroups([
      groupOfCards(this._tilesets_section, this._tilesets_gallery, this._listed),
      groupOfCards(this._appearances_section, this._appearances_gallery, this._appearances),
    ])
  }

  /**
   * Select a tileset: make it the active selection, refresh the detail
   * + (lazily) the palette, and highlight the card (clearing any
   * appearance highlight). Mirrors {@link _selectAppearance} so both
   * sections behave identically.
   */
  private _selectTileset(id: string): void {
    const entry = this._spriteSets.find((s) => s.id === id)
    if (!entry) return
    this._activeKind = 'tileset'
    this._autoSelected = false
    this._goneId = null
    // Start with the tile-properties sheet closed — no tile picked yet.
    this._detail?.revealTileSheet(false)
    this._tilesets_gallery.setActiveId(this._cardOf(id))
    this._appearances_gallery.setActiveId(null)
    // `_syncPalette` moves `_active` synchronously before its first
    // await, so the detail below already describes the new selection.
    void this._syncPalette(id)
    this._refreshDetail()
    this._notifyActiveItem()
    this.emit('detail-requested')
  }

  /**
   * Render the active selection into the detail pane and name it for the
   * host's one header — the SINGLE emitter of `detail-title`.
   *
   * Deliberately never emits `detail-requested`: this also runs for a
   * selection the page made by itself (first paint, a re-hydrate), and
   * drilling a collapsed split into a detail nobody asked for is how the
   * phone used to land in the palette on project load.
   */
  private _refreshDetail(): void {
    if (this._activeKind === 'appearance') this._showAppearanceDetail()
    else this._showTilesetDetail()
  }

  private _showNothingOpen(): void {
    this.emit('detail-title', _('Graphics'))
    if (this._hasPictures()) this._detail?.showEmpty()
    else this._detail?.showNoGraphics()
  }

  private _showAppearanceDetail(): void {
    const character = this._sheetAsCharacter(this._activeAppearanceId)
    if (!character) {
      this._showNothingOpen()
      return
    }
    const sheet = this._activeAppearanceId ? (this._appearanceSetsById.get(this._activeAppearanceId) ?? null) : null
    this.emit('detail-title', character.name)
    this._detail?.showAppearance({
      character,
      spriteSet: sheet,
      subtitle: animationCountLabel(sheet?.data?.characterAnimations?.length ?? 0),
    })
  }

  private _showTilesetDetail(): void {
    const active = this._activeSpriteSet()
    if (!active) {
      this._showNothingOpen()
      return
    }
    this.emit('detail-title', this._nameOf(active))
    this._detail?.showTileset()
    this._detail?.setTerrainCount(active.resource.data?.terrains?.length ?? 0)
  }

  private _activeSpriteSet(): TilesetEntry | null {
    const id = this._active?.id
    return id ? (this._spriteSets.find((s) => s.id === id) ?? null) : null
  }

  /**
   * The ONE writer of {@link _active} and of the palette's contents.
   *
   * Moves the selection to `id` (synchronously, before the first await,
   * so the gallery + detail already describe it), loads that set's
   * sheet, and applies exactly one of the three outcomes
   * `resolvePaletteTarget` can produce. There is deliberately no
   * "leave the palette as it was" branch: a failed load CLEARS the grid
   * and marks the selection `unavailable`, because the previous set's
   * tiles under the new set's id is how a tile click ended up writing a
   * stale sprite id into a different set's id space.
   *
   * A slower load losing the race to a newer selection drops its result
   * — the newest selection owns the palette.
   */
  private async _syncPalette(id: string | null): Promise<void> {
    const isOther = this._active?.id !== id
    if (isOther) {
      this._detail?.finishWords()
      this._selectedSpriteId = null
      if (this._collected) this._collected = []
    }
    // Grid not valid for this id until the load lands.
    this._active = id ? { id, palette: 'unavailable' } : null
    if (isOther) this._refreshInspector()
    const { active, sheet } = await resolvePaletteTarget(id, async (setId) => {
      const entry = this._spriteSets.find((s) => s.id === setId)
      if (!entry || !(await ensureSpriteSetLoaded(entry))) return null
      return entry.gdk?.spriteSheet ?? null
    })
    if (this._active?.id !== id) return
    this._active = active
    this._notifyActiveItem()
    if (isOther) this._marking.mark(null)
    this._refreshInspector()
    this._grid?.fillWith(() => {
      const tiles = sheet ? this._shownTiles() : null
      if (tiles) this._detail?.showTiles(tiles)
      else this._detail?.clearTiles()
      if (tiles && id) this._detail?.showBeside(this._besideOf(id), id)
      this._detail?.setBridges(this._bridgesOf(id))
      this._marking.refresh()
      // Another picture has lost its ring and its marks.
      this._refreshInspector()
    })
  }

  /** Another sheet of the open card: what somebody does on it is meant for that one. */
  private async _openBeside(id: string): Promise<void> {
    // A tap says two things at once, and the second one waits for the same sheet.
    if (this._active?.id !== id) this._opening = this._syncPalette(id)
    await this._opening
  }

  private _besideOf(id: string): SheetBeside[] {
    return this._together(id).flatMap(({ id, gdk }) => (gdk ? sheetBeside(id, gdk) : []))
  }

  private _shownTiles(): ShownTiles | null {
    const active = this._activeSpriteSet()
    const data = active?.resource.data
    const texture = active?.gdk?.imageTexture?.texture
    if (!active || !data || !texture) return null
    const describe = (tileId: number) => {
      const sprite = searchedPictures({ data, path: active.resource.path }).sprites.find(({ id }) => id === tileId)
      return sprite ? wordOfTile(sprite) : null
    }
    const grid = sheetGridOf(data, texture.get_width(), texture.get_height())
    const sprites = active.gdk?.spriteSheet?.sprites ?? []
    return { texture, grid, sprites, collision: this._collisionFor(active.id), describe }
  }

  /**
   * What every tile of a set blocks, for the palette's "Show walls"
   * hatch. Only solid tiles are listed, so a 1024-tile set with a
   * handful of walls carries a handful of entries.
   */
  private _collisionFor(id: string | null): TileCollisionMap | null {
    const entry = id ? this._spriteSets.find((s) => s.id === id) : null
    const sprites = entry?.resource.data?.sprites
    return sprites ? spriteSetCollisionRefs(sprites) : null
  }

  private _bridgesOf(id: string | null): number[] {
    const sprites = this._spriteSets.find((s) => s.id === id)?.resource.data?.sprites ?? []
    return sprites.filter(({ tileProperties }) => tileProperties?.carries).map((sprite) => sprite.id)
  }

  private _selectTile(tileId: number, isAlone: boolean): void {
    // Picking a tile refreshes the inspector. On phone that means sliding
    // the bottom sheet up; on desktop the sidebar is already visible, so it
    // just updates in place. A palette that isn't this set's own grid has
    // no tile to select (see `_syncPalette`).
    if (!editableTilesetId(this._active)) return
    this._detail?.finishWords()
    this._selectedSpriteId = tileId
    this._isAlone = isAlone
    this._refreshInspector()
    this._detail?.revealTileSheet(true)
  }

  /** The phone sheet's close button: slide it back down + drop the selection. */
  private _clearTileSelection(): void {
    this._detail?.finishWords()
    // Closing the sheet ends the collecting it is about.
    this._detail?.stopCollecting()
    this._detail?.revealTileSheet(false)
    this._selectedSpriteId = null
    this._refreshInspector()
  }

  private _setCollecting(collecting: boolean): void {
    if (collecting === (this._collected !== null)) return
    this._detail?.finishWords()
    this._collected = collecting ? [] : null
    this._selectedSpriteId = null
    this._refreshInspector()
    if (!collecting) this._detail?.revealTileSheet(false)
  }

  private _clearSelected(): void {
    this._detail?.finishWords()
    this._selectedSpriteId = null
    this._refreshInspector()
  }

  private _markedSheet(): MarkedSheet | null {
    const active = this._activeSpriteSet()
    const [id, data] = [this._editableTilesetId(), active?.resource.data]
    const texture = active?.gdk?.imageTexture?.texture
    if (!active || !id || !data || !texture) return null
    return { id, data, pieces: searchedPictures({ data, path: active.resource.path }).pieces ?? [], texture }
  }

  /** A stroke that starts on a collected tile takes tiles out, any other takes them in. */
  private _collectTiles(tileIds: readonly number[]): void {
    if (!editableTilesetId(this._active) || !this._collected) return
    const others = this._collected.filter((id) => !tileIds.includes(id))
    this._collected = this._collected.includes(tileIds[0]) ? others : [...others, ...tileIds]
    this._refreshInspector()
  }

  /** The tiles the question "What is this?" is about, with the words the search knows. */
  private _namedSprites(): SpriteDataSet[] {
    const active = this._activeSpriteSet()
    const data = active?.resource.data
    if (!active || !data) return []
    const wanted = new Set(this._collected ?? (this._selectedSpriteId === null ? [] : [this._selectedSpriteId]))
    return searchedPictures({ data, path: active.resource.path }).sprites.filter(({ id }) => wanted.has(id))
  }

  private _applyWords(text: string, shown: readonly string[]): void {
    // Not `_editableTilesetId`: the selection is of this set also while its grid loads again.
    const id = this._active?.id
    const sprites = this._namedSprites()
    if (!id || sprites.length === 0) return
    this._onTagsChanged?.(id, new Map(sprites.map((one) => [one.id, tagsWritten(one.tags ?? [], shown, text)])))
    this._refreshInspector()
  }

  private _refreshInspector(): void {
    if (this._collected) {
      this._detail?.setCollected(this._namedSprites())
      return
    }
    const active = this._activeSpriteSet()
    if (!active || this._selectedSpriteId == null) {
      this._detail?.setSprite(null, null)
      return
    }
    const data = active.resource.data
    const [def] = this._namedSprites()
    const sprite = active.gdk?.getSprite(this._selectedSpriteId)
    // The sheet's grid decides which collision pictogram a stored shape
    // matches — a half-tile box is 8 px on a 16 px sheet, 16 on a 32 px one.
    const tileSize = data ? { width: data.spriteWidth, height: data.spriteHeight } : undefined
    this._detail?.setDrawing(data && sprite && canDrawOn(data) ? this._drawingWords() : null)
    this._detail?.setDeletable(!!data && isDrawnSheet(active) && !isStepOfAnother(data, this._selectedSpriteId))
    this._detail?.setSprite(def ?? null, sprite?.createPaintable() ?? null, tileSize)
  }

  /** The picture of several tiles the selected one is a part of. */
  private _wholePicture(): WholePicture | null {
    const [active, spriteSetId] = [this._activeSpriteSet(), this._editableTilesetId()]
    if (!active?.resource.data || !spriteSetId || this._selectedSpriteId === null) return null
    const { data, path } = active.resource
    return wholePicture({ data, path }, { spriteSetId, spriteId: this._selectedSpriteId })
  }

  /** On the button: the preview above it shows one tile, so it says when more is meant. */
  private _drawingWords(): string {
    if (!this._wholePicture()) return _('Draw on it')
    return this._isAlone ? _('Draw on just this tile') : _('Draw on the whole picture')
  }

  /**
   * The sprite-set id a tile-property edit is attributed to. Only a set
   * whose OWN grid is on screen qualifies — see {@link _syncPalette}.
   */
  private _editableTilesetId(): string | null {
    return editableTilesetId(this._active)
  }

  private _applyCollision(preset: string): void {
    const id = this._editableTilesetId()
    if (!id || this._selectedSpriteId == null) return
    this._onCollisionChanged?.(id, this._selectedSpriteId, preset)
  }

  /**
   * One Wall-brush stroke. Unlike {@link _applyCollision} this carries
   * its own tile ids — the stroke paints what the pointer crossed, which
   * has nothing to do with the inspector's single selection (paint mode
   * clears it).
   */
  private _applyCollisions(tileIds: number[], preset: string): void {
    const id = this._editableTilesetId()
    if (!id || tileIds.length === 0) return
    this._onCollisionsChanged?.(id, tileIds, preset)
  }

  /** Without `tileIds` it is about the tile in the inspector. */
  private _applyBridges(tileIds: number[] | null, on: boolean): void {
    const id = this._editableTilesetId()
    const ids = tileIds ?? (this._selectedSpriteId === null ? [] : [this._selectedSpriteId])
    if (id && ids.length > 0) this._onBridgesChanged?.(id, ids, on)
  }

  /**
   * Open the Full-view shape editor on the selected tile.
   *
   * The dialog is built per visit rather than kept around: it is a rare
   * surface, and a fresh one cannot carry a previous tile's draft into
   * the next tile by accident. Presenting from the app layer mirrors
   * {@link _presentRenameTileset} — the pane reports the gesture, the
   * view owns the dialog and the store write.
   */
  private _presentShapeEditor(): void {
    const id = this._editableTilesetId()
    const active = this._activeSpriteSet()
    if (!id || !active || this._selectedSpriteId == null) return
    const data = active.resource.data
    const def = data?.sprites.find((s) => s.id === this._selectedSpriteId)
    if (!data || !def) return

    const spriteId = this._selectedSpriteId
    const dialog = new TileShapeDialog()
    dialog.setTile(
      active.gdk?.getSprite(spriteId) ?? null,
      { width: data.spriteWidth, height: data.spriteHeight },
      def.colliders ?? [],
      def.name ?? _('Tile %d').replace('%d', String(spriteId)),
    )
    dialog.connect('shapes-saved', (_d: TileShapeDialog, shapes: ColliderShape[]) => {
      this._onShapesChanged?.(id, spriteId, shapes)
    })
    dialog.present(this)
  }

  /**
   * Open the ground-brush dialog on the shown tileset (TERRAIN.md § 5).
   *
   * Built per visit like {@link _presentShapeEditor}, and handed the
   * set's texture plus a paintable reader rather than the set itself:
   * the dialog draws the sheet and the live sample, and never learns
   * what a project is.
   *
   * The paintables are cached for the dialog's lifetime — the sample is
   * 140 cells and redraws on every nudge, so a fresh paintable per cell
   * per frame would be 140 allocations a keystroke.
   */
  private _presentTerrainDialog(target: string): void {
    const id = this._editableTilesetId()
    const active = this._activeSpriteSet()
    const data = active?.resource.data
    const texture = active?.gdk?.imageTexture?.texture
    if (!id || !active || !data || !texture) return

    const paintables = new Map<number, Gdk.Paintable | null>()
    const dialog = new TerrainDefineDialog()
    dialog.idMark = this.idMark
    // Before the sheet: the tier decides which preset cards exist.
    dialog.setFullView(this.fullView)
    dialog.setSheet(
      {
        texture,
        grid: sheetGridOf(data, texture.get_width(), texture.get_height()),
        paintable: (spriteId) => {
          if (!paintables.has(spriteId)) {
            paintables.set(spriteId, active.gdk?.getSprite(spriteId)?.createPaintable() ?? null)
          }
          return paintables.get(spriteId) ?? null
        },
        // Read live: a save replaces the descriptor object `data` points at.
        walkOf: (spriteId) => {
          const sprite = active.resource.data?.sprites.find((candidate) => candidate.id === spriteId)
          if (!sprite) return undefined
          if (!isSpriteRefSolid(sprite)) return 'free'
          return sprite.colliders?.length ? 'shape' : 'wall'
        },
        surfaceOf: (spriteId) => {
          const sprite = active.resource.data?.sprites.find((candidate) => candidate.id === spriteId)
          return sprite && (sprite.tileProperties?.surface ?? null)
        },
        floorSpriteId: floorSpriteIdOf(data),
      },
      data.terrains ?? [],
    )
    dialog.connect('terrain-saved', (_d: TerrainDefineDialog, draft: TerrainDraft) => {
      this._onTerrainSaved?.(id, draft)
    })
    dialog.connect('terrain-deleted', (_d: TerrainDefineDialog, terrainId: string) => {
      this._onTerrainDeleted?.(id, terrainId)
    })
    dialog.openAt(target)
    dialog.present(this)
  }

  private _applySurface(surface: string | null): void {
    const id = this._editableTilesetId()
    if (!id || this._selectedSpriteId == null) return
    this._onSurfaceChanged?.(id, this._selectedSpriteId, surface)
  }

  /**
   * Prompt for a new display name for a tileset, then emit
   * `spriteset-rename-requested` (id + name) so the host re-persists the
   * descriptor + broadcasts the update over collab. Built-ins (no project
   * files) aren't renamable — their cards don't offer the menu item.
   */
  private _presentRenameTileset(id: string): void {
    const entry = this._spriteSets.find((s) => s.id === id)
    if (!entry || isBuiltInSpriteSet(id)) return
    void promptTilesetRename(this, this._nameOf(entry)).then((name) => {
      if (name) this.emit('spriteset-rename-requested', id, name)
    })
  }

  /**
   * Confirm + request deletion of a tileset. Destructive (removes the
   * project's `<id>.png` + `<id>.json` and, in collab, broadcasts the
   * removal) so it routes through an `Adw.AlertDialog` first; the host
   * does the actual removal on confirm.
   */
  private _confirmDeleteTileset(id: string): void {
    const entry = this._spriteSets.find((s) => s.id === id)
    if (!entry || isBuiltInSpriteSet(id)) return
    const all = this._together(id)
    const ids = all.map((one) => one.id)
    const name = this._nameOf(entry)
    const ask = () =>
      isDrawnSheet(entry)
        ? confirmDrawingsDelete(this, drawingsOn(all))
        : confirmSheetDelete(this, _('Delete tileset?'), name)
    this._confirmDeleteSheet(ids, name, ask, () => this.emit('spriteset-delete-requested', ids))
  }

  /** A sheet somebody draws with is not deleted, here it says where. A friend may start while the question is open. */
  private _confirmDeleteSheet(
    ids: readonly string[],
    name: string,
    ask: () => Promise<boolean>,
    confirmed: () => void,
  ): void {
    const usersNow = () => usersOfAll(ids.flatMap((id) => this._sheetUsers?.(id) ?? []))
    const users = usersNow()
    if (isUsed(users)) {
      presentSheetInUse(this, name, users)
      return
    }
    void ask().then((yes) => {
      if (!yes) return
      const now = usersNow()
      if (isUsed(now)) presentSheetInUse(this, name, now)
      else confirmed()
    })
  }

  /**
   * Move `draggedId` to just before `targetId` in the gallery, rebuild
   * for instant feedback, and emit the full ordered id list so the host
   * rewrites `data.spriteSets[]` order + persists.
   */
  private _reorderTilesets(draggedId: string, targetId: string): void {
    // What somebody drew stays the first.
    if (isDrawnSheet({ id: draggedId })) return
    const next = moveBefore(this._spriteSets, (entry) => entry.id, draggedId, targetId)
    if (!next) return
    this._spriteSets = drawnFirst(next)
    this._rebuildGallery()
    this.emit(
      'spriteset-reorder-requested',
      this._spriteSets.map((s) => s.id),
    )
  }

  // ── Appearances (character sprite sheets) ─────────────────────────

  /**
   * Rebuild the appearance cards. Each previews the sheet's animations
   * via a showcase `CharacterPreview` bound to a synthetic character
   * (see {@link _sheetAsCharacter}).
   */
  private _rebuildAppearancesGallery(): void {
    this._appearanceCards.fillWith(() => this._fillAppearances())
  }

  private _fillAppearances(): void {
    this._appearances_gallery.setItems(
      this._appearances.map((sheet) => buildAppearanceCard(sheet, this._sheetAnimations(sheet.id).length)),
      (item) => buildAppearancePreview(this._sheetAsCharacter(item.id), this._appearanceSetsById.get(item.id) ?? null),
    )
    // Lit only when an appearance is the active selection (see `_rebuildGallery`).
    this._appearances_gallery.setActiveId(this._activeKind === 'appearance' ? this._activeAppearanceId : null)
    this._searchThem()
  }

  /**
   * Select an appearance: make it the active selection, show its glance
   * in the detail, and highlight the card (clearing any tileset
   * highlight). Mirrors {@link _selectTileset} so both sections behave
   * identically.
   */
  private _selectAppearance(id: string): void {
    const sheet = this._appearances.find((s) => s.id === id)
    if (!sheet) return
    this._activeAppearanceId = id
    this._activeKind = 'appearance'
    this._autoSelected = false
    this._goneId = null
    this._appearances_gallery.setActiveId(id)
    this._tilesets_gallery.setActiveId(null)
    this._refreshDetail()
    this._notifyActiveItem()
    this.emit('detail-requested')
  }

  /**
   * Jump to the Cast view to edit an appearance's animations — the
   * authoring home. The window action selects the first character wearing
   * the sheet (or toasts when it's an orphan appearance).
   */
  private _editAppearanceInCast(id: string): void {
    this.activate_action('win.edit-appearance', GLib.Variant.new_string(id))
  }

  /** The animations owned by the appearance sheet with `spriteSetId`. */
  private _sheetAnimations(spriteSetId: string) {
    return this._appearanceSetsById.get(spriteSetId)?.data?.characterAnimations ?? []
  }

  private _sheetAsCharacter(sheetId: string | null): CharacterDefinition | null {
    return sheetAsCharacter(sheetId, this._appearances, (id) => this._sheetAnimations(id))
  }

  /** Confirm + delete an appearance sheet, with its animations. */
  private _confirmDeleteAppearance(id: string): void {
    const sheet = this._appearances.find((s) => s.id === id)
    if (!sheet) return
    const ask = () => confirmSheetDelete(this, _('Delete appearance?'), sheet.name)
    this._confirmDeleteSheet([id], sheet.name, ask, () => this._onDeleteAppearanceRequested?.(id))
  }
}

GObject.type_ensure(TilesView.$gtype)
