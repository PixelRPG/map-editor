import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { type BrushStops, LAYER_PLANES, type LayerPlane, type TileCollisionRef } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import type { GdkSprite } from '../../sprite/objects/GdkSprite.ts'
import { discardToggles, signalsOf } from '../../utils/discard.ts'
import { findAmong } from '../../utils/find-words.ts'
import { forInput, onInputChanged } from '../../utils/input-kind.ts'
import { inTwoLines } from '../../utils/two-lines.ts'
import { rememberScroll, scrollRectIntoView, scrollRectToStart } from '../../utils/scroll-into-view.ts'
import { SignalScope } from '../../utils/signal-scope.ts'
import { letWheelMoveRow } from '../../utils/wheel-along.ts'
import { type SheetPart, SheetThumbnail } from '../tiles/sheet-thumbnail.ts'
import { BrushFinder, type ExampleWord, type FoundTile, type ReadyMadeCard } from './brush-finder.ts'
import { BuildingStrip, type HeldBuilding } from './building-strip.ts'
import { DepthGlyph } from './depth-glyph.ts'
import { GLYPH_SIZES } from './depth-glyph.geometry.ts'
import { cellsFound, groundsCalled, hasWord, meantOf, type PictureSetData, type Typed } from './picture-picker.model.ts'
import { MOST_EXAMPLES, picturesToLookFor, pictureWords, searchWords, WALL_TAGS, wordOfTile } from './picture-words.ts'
import { SEARCHABLE_FROM, searchField, TARGET_PX } from './searchable-choices.ts'
import { TerrainThumbnail } from './terrain-thumbnail.ts'
import { SheetZoom } from './sheet-zoom.ts'
import { type PickBeside, SheetsBeside } from './sheets-beside.ts'
import { StarterPackShelf, type StarterPackCard } from './starter-pack-shelf.ts'
import { TilePalette } from './tile-palette.ts'
import { TileSheet } from './tile-sheet.ts'
import {
  indicesOfSpan,
  type SheetGrid,
  type SheetSpan,
  type SheetStampPick,
  spanOfIndex,
} from './tile-sheet.geometry.ts'
import { ZoneList } from './zone-list.ts'
import type { ZoneRow } from './zone-list.model.ts'

import Template from './brush-page.blp'

GObject.type_ensure(TilePalette.$gtype)
GObject.type_ensure(StarterPackShelf.$gtype)
GObject.type_ensure(TileSheet.$gtype)
GObject.type_ensure(DepthGlyph.$gtype)
GObject.type_ensure(TerrainThumbnail.$gtype)
GObject.type_ensure(ZoneList.$gtype)

/** One placeable library object shown in the page's Things grid. */
export interface ObjectBrushDescriptor {
  /** Library entity id (string — unlike numeric tile ids). */
  id: string
  name?: string
  /** Sprite thumbnail; falls back to {@link ObjectBrushDescriptor.color}. */
  paintable?: Gdk.Paintable | null
  /** Solid fallback swatch colour (e.g. the def's marker colour). */
  color?: string
}

/** One tileset the map references, shown as a chip above the sheet. */
export interface TilesetChipDescriptor {
  /** Sprite-set id — what {@link BrushPage} emits when the chip is tapped. */
  id: string
  name: string
  /** What a chip is called that stands for several sheets: all with the same words here are one. */
  chip?: string
  /**
   * The sheet's own texture, drawn whole by {@link SheetThumbnail}; an
   * icon stands in without one. The chip takes the FULL texture rather
   * than a pre-shrunk copy so the sheet is resampled exactly once, with
   * the filter its fit asks for (§ 7).
   */
  sheet?: Gdk.Texture | null
  /** The part of it that stands for it; all of it without one. */
  cover?: SheetPart
  /** What its tiles are called, for the search. */
  pictures?: PictureSetData
  /** All of its tiles in their order: those that move by themselves do so on the page. */
  sprites?: readonly GdkSprite[]
  /** Where they are on it. */
  grid?: SheetGrid
  /** The picture of one of its tiles. */
  tile?: (cell: number) => Gdk.Paintable | null
  /** What its tiles block, for "Show walls" where it is not the open one. */
  collision?: ReadonlyMap<number, TileCollisionRef>
  /** What its ground brushes are called, for the search. */
  grounds?: ReadonlyArray<Pick<TerrainChipDescriptor, 'id' | 'name'>>
}

/** One terrain brush of the loaded tileset, shown as a chip above the sheet. */
export interface TerrainChipDescriptor {
  /** Terrain id, unique within its sprite set — what the chip emits. */
  id: string
  name: string
  /**
   * The nine sprites of the brush's 3×3 sample, row-major (the engine's
   * `terrainPreviewSpriteIds`, resolved to paintables by the host). A
   * `null` entry draws as bare checkerboard.
   */
  tiles: ReadonlyArray<Gdk.Paintable | null>
  /** Side of one tile in the source sheet, so the patch is drawn at a whole scale. */
  tilePx?: number
  /** Somebody made it, and the open sheet is another one. */
  isOwn?: boolean
}

/** The three planes, top of the world first — the order the Layers page shows. */
const CHIP_PLANES: readonly LayerPlane[] = ['overlay', 'hero', 'ground'] as const

/** The bar of a row that is panned lies over its lower end, and there the names of the grounds have two lines. */
const ROOM_FOR_BAR = 12

/** What the page offers: tiles, things, or the map's zones. */
export type BrushMode = 'tiles' | 'things' | 'zones'

/** The child-legible name of each plane. The long form is the tooltip. */
const PLANE_CAPTIONS: Record<LayerPlane, { short: () => string; long: () => string }> = {
  ground: { short: () => _('Below'), long: () => _('Below the hero') },
  hero: { short: () => _('Hero height'), long: () => _('At hero height') },
  overlay: { short: () => _('Above'), long: () => _('Above the hero') },
}

/** As many as stand side by side on a phone with their word below. */
const EXAMPLE_WORDS = 6

/** Thumbnail box of a tileset chip — landscape, because sheets are wide. */
const CHIP_THUMB = { width: 56, height: 40 } as const

/** A longer name of a chip is cut: somebody gave it, ours are shorter. The tooltip has all of it. */
const CAPTION_CHARS = 18
/** So much of it stands in one line below a picture. */
const LINE_CHARS = 10

/** The same where a chip is one line high, see {@link BrushPage.setSmall}. */
const SHEET_THUMB = { width: 34, height: 24 } as const

/**
 * Typed view of the signals {@link BrushPage} registers, layered on the
 * parent's own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface BrushPageSignals extends Adw.Bin.SignalSignatures {
  'tile-selected': (tileId: number) => void
  'stamp-selected': (pick: SheetStampPick) => void
  'object-brush-selected': (defId: string) => void
  'plane-selected': (plane: string) => void
  'tileset-selected': (spriteSetId: string) => void
  'picked-beside': (pick: PickBeside) => void
  'terrain-selected': (terrainId: string) => void
  'layers-requested': () => void
  'mode-selected': (mode: BrushMode) => void
  'zone-selected': (zoneId: string) => void
  'new-zone-requested': () => void
  'zone-settings-requested': (zoneId: string) => void
  'starter-pack-selected': (packId: string) => void
  'find-opened': () => void
  'ready-made-selected': (id: string) => void
  'building-colour-selected': (part: string, colour: number) => void
}

/** The corner of a widget. */
const NO_RECT = { x: 0, y: 0, width: 0, height: 0 }

/**
 * Everything that decides what the next stroke lays: which plane, which
 * layer, which tileset, which tile, which object.
 *
 * Tiles and Things are PEERS here, one `Adw.ToggleGroup` apart. They used
 * to share a scroll with the Things grid below a palette tall enough to
 * need its own scrollbar, so on a phone sheet nobody ever reached it.
 *
 * One instance with two homes — the wide inspector's Brush page and the
 * phone sheet's Brush page — because "what the next stroke lays" should
 * have one implementation, not an inspector copy and a sheet copy that
 * drift. `EditorPages.host` moves it between the two slot sets; nothing
 * about the widget knows which home it is in.
 *
 * Pure view: it renders what the host pushes in and emits what the user
 * picked. The host owns the engine writes.
 */
export class BrushPage extends Adw.Bin {
  /**
   * The three planes as pictures, not a list: "below the hero", "at hero
   * height", "above the hero". Tapping one activates that plane's last-used
   * layer.
   */
  readonly planeChips = new Adw.ToggleGroup({
    // Each as wide as its word: the search beside them leaves no third for the longest one.
    homogeneous: false,
    can_shrink: false,
    tooltip_text: _('Where you paint: below the hero, at the same height or above'),
  })

  private readonly _finder = new BrushFinder(this.planeChips, {
    onChanged: () => this._showFound(),
    onEnter: () => this._takeFirstFound(),
    onGoTo: (spriteSetId) => this.emit('tileset-selected', spriteSetId),
    onReadyMade: (id) => this._takeReadyMade(id),
  })

  private readonly _buildings = new BuildingStrip({
    onTake: (id) => this._takeReadyMade(id),
    onColour: (part, colour) => this.emit('building-colour-selected', part, colour),
    chip: (picture, name) => (this._isSmall ? named(picture, name) : chipChild(picture, name, false)),
  })

  declare _layers_button: Gtk.Button
  declare _rows_box: Gtk.Box
  declare _more_box: Gtk.Box
  declare _draw_box: Gtk.Box
  declare _draw_words: Gtk.Label
  declare _walls_box: Gtk.Box
  declare _layer_row: Gtk.Box
  declare _mode_toggle: Adw.ToggleGroup
  declare _mode_stack: Gtk.Stack
  declare _zone_list: ZoneList
  declare _tiles_pane: Gtk.Box
  declare _tileset_row: Gtk.Box
  declare _tileset_scroller: Gtk.ScrolledWindow
  declare _tileset_chips: Adw.ToggleGroup
  declare _terrain_row: Gtk.ScrolledWindow
  declare _terrain_chips: Adw.ToggleGroup
  declare _terrain_box: Gtk.Box
  declare _building_line: Gtk.Separator
  declare _building_row: Gtk.ScrolledWindow
  declare _pull_button: Gtk.Button
  declare _own_ground_button: Gtk.Button
  declare _own_ground_box: Gtk.Box
  declare _own_ground_chips: Adw.ToggleGroup
  declare _building_box: Gtk.Box
  declare _sheet_scroller: Gtk.ScrolledWindow
  declare _sheets_box: Gtk.Box
  declare _sheet_bar: Gtk.Scrollbar
  declare _sheet_hint: Gtk.Label
  declare _walls_toggle: Gtk.ToggleButton
  declare _walls_legend: Gtk.Label
  declare _sheet: TileSheet
  declare _empty_state: Adw.StatusPage
  declare _other_sheets: Gtk.Button
  declare _starter_shelf: StarterPackShelf
  declare _empty_shelf: StarterPackShelf
  declare _object_palette: TilePalette
  declare _objects_empty: Gtk.Label
  declare _object_name: Gtk.Label
  declare _object_search_place: Adw.Bin
  declare _objects_not_found: Gtk.Label

  /** See {@link setSmall}. */
  private _isSmall = false
  /** See {@link setLow}. */
  private _isLow = false
  private _layerName = ''
  private _objectBrushes: readonly ObjectBrushDescriptor[] = []
  /** Those of them in the grid: all, or the ones the word in the search finds, the best first. */
  private _shownBrushes: readonly ObjectBrushDescriptor[] = []
  private _findBrushes: (typed: string) => number[] = () => []
  private _chosenObject: string | null = null
  /** There from as many things on as in the Library's list. */
  private readonly _objectSearch = searchField(() => this._object_palette.child_focus(Gtk.DirectionType.TAB_FORWARD))
  private _planes = new Set<LayerPlane>()
  /** Set while a programmatic plane write is in flight, so it never re-emits. */
  private _echo = false
  /** The same guard for the tileset chips, which the host also writes. */
  private _tilesetEcho = false
  /** And for the terrain chips, which the host clears whenever a tile is picked. */
  private _terrainEcho = false
  /** And for the mode, which the host writes when the engine starts or ends zone editing. */
  private _modeEcho = false
  private _tilesets: readonly TilesetChipDescriptor[] = []
  /** The one on the page; its chip may stand for others as well. */
  private _openId: string | null = null
  /** The brushes of the loaded tileset; a search leaves chips for some of them. */
  private _terrains: readonly TerrainChipDescriptor[] = []
  private _readyMade: readonly ReadyMadeCard[] = []
  private _shownReadyMade: readonly ReadyMadeCard[] = []
  /** How many of the shown ones Enter took already. */
  private _readyMadeTaken = 0
  private _shownTerrains: readonly TerrainChipDescriptor[] = []
  private _armedTerrain: string | null = null
  /** The tiles of each sheet on the page that the word finds. */
  private _found: ReadonlyMap<string, ReadonlySet<number>> = new Map()
  /** The word and tileset the sheet was last scrolled for, so that nothing else moves it. */
  private _scrolledFor = ''
  /** What leads back to where one was before the search; `null` while there is none. */
  private _wayBack: (() => void) | null = null
  /** Whether a sheet is loaded at all; the chip row cannot outlive it. */
  private _hasSheet = false
  private _brushStops: BrushStops | null = null
  /** Whether the shelves have a card to show. */
  private _hasPacks = false
  private _signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgBrushPage',
        Template,
        InternalChildren: [
          'rows_box',
          'more_box',
          'draw_box',
          'draw_words',
          'walls_box',
          'layer_row',
          'layers_button',
          'mode_toggle',
          'mode_stack',
          'zone_list',
          'tiles_pane',
          'tileset_row',
          'tileset_scroller',
          'tileset_chips',
          'terrain_row',
          'terrain_chips',
          'terrain_box',
          'building_line',
          'building_row',
          'pull_button',
          'own_ground_button',
          'own_ground_box',
          'own_ground_chips',
          'building_box',
          'sheet_scroller',
          'sheets_box',
          'sheet_bar',
          'sheet_hint',
          'walls_toggle',
          'walls_legend',
          'sheet',
          'empty_state',
          'other_sheets',
          'starter_shelf',
          'empty_shelf',
          'object_search_place',
          'object_palette',
          'objects_empty',
          'objects_not_found',
          'object_name',
        ],
        Properties: {
          'layer-name': GObject.ParamSpec.string(
            'layer-name',
            'Layer Name',
            'Name of the active layer, shown above the palette',
            GObject.ParamFlags.READWRITE,
            '',
          ),
        },
        Signals: {
          'tile-selected': { param_types: [GObject.TYPE_INT] },
          // The sheet's multi-tile pick, forwarded as it arrives: right
          // after the `tile-selected` that carries its anchor.
          'stamp-selected': { param_types: [GObject.TYPE_JSOBJECT] },
          'object-brush-selected': { param_types: [GObject.TYPE_STRING] },
          // A plane chip was tapped — the host activates that plane's
          // last-used layer.
          'plane-selected': { param_types: [GObject.TYPE_STRING] },
          // A tileset chip was tapped — the host re-points the sheet.
          'tileset-selected': { param_types: [GObject.TYPE_STRING] },
          // Something on another sheet of the same chip was tapped — the host re-points the sheet and takes it.
          'picked-beside': { param_types: [GObject.TYPE_JSOBJECT] },
          // A brush chip was tapped — the host arms that terrain. Only
          // ever carries an id: a brush is disarmed by picking a tile,
          // not by tapping the armed chip again.
          'terrain-selected': { param_types: [GObject.TYPE_STRING] },
          // "Layers…" — the host opens the full list.
          'layers-requested': { param_types: [] },
          // Tiles, Things or Zones was tapped — the host starts or ends zone editing.
          'mode-selected': { param_types: [GObject.TYPE_STRING] },
          'zone-selected': { param_types: [GObject.TYPE_STRING] },
          'new-zone-requested': { param_types: [] },
          'zone-settings-requested': { param_types: [GObject.TYPE_STRING] },
          // A starter-pack card was tapped — the host adds the pack.
          'starter-pack-selected': { param_types: [GObject.TYPE_STRING] },
          // The search is on show — a phone gives it the whole sheet.
          'find-opened': { param_types: [] },
          // A whole house was tapped: the host puts it into the hand.
          'ready-made-selected': { param_types: [GObject.TYPE_STRING] },
          // Another colour for a part of the building in the hand.
          'building-colour-selected': { param_types: [GObject.TYPE_STRING, GObject.TYPE_INT] },
        },
      },
      BrushPage,
    )
  }

  declare connect: GObject.SignalMethods<this, BrushPageSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, BrushPageSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, BrushPageSignals>['emit']

  private _sheetZoom: SheetZoom
  private _beside: SheetsBeside

  constructor() {
    super()
    this._sheetZoom = new SheetZoom(this._sheet, this._sheet_scroller, true)
    this._beside = new SheetsBeside({
      box: this._sheets_box,
      open: this._sheet,
      zoom: this._sheetZoom,
      walls: this._walls_toggle,
      wordOf,
      onDrawn: (sheet, spriteSetId) => {
        // All that was taken is ringed by then, also where it is more than this tile.
        signalsOf(sheet).connect(sheet, 'tile-selected', () => {
          const { grid, selectedSpan: span } = sheet
          if (grid && span) this._takeBeside({ spriteSetId, span, indices: indicesOfSpan(grid, span) })
        })
      },
    })
    for (const row of [this._tileset_scroller, this._terrain_row]) letWheelMoveRow(row)
    this._buildPlaneChips()
    // Whoever went down the tiles still sees the way to the things.
    this._rows_box.remove(this._mode_toggle)
    this._finder.head.prepend(this._mode_toggle)
    this._tiles_pane.append(this._finder.answer)
    this._placeBuildings()
    this._object_search_place.set_child(this._objectSearch)
    this._finder.openButton.connect('clicked', () => this.openFind())
    // Not under `_signals`: the host writes the mode while the page is unmapped too.
    this._mode_toggle.connect('notify::active-name', () => {
      this._showMode()
      if (!this._modeEcho) this.emit('mode-selected', this.mode)
    })
    this._showMode()
  }

  private _syncSheetHint(): void {
    this._sheet_hint.set_label(
      forInput(this, {
        // Translators: "Pick" is the tool that takes tiles from the map.
        mouse: _('Drag over tiles to take more, right-click for just one. On the map with “Pick”.'),
        finger: _('Hold a tile to take just that one, then slide to take more. On the map too.'),
      }),
    )
  }

  vfunc_map(): void {
    super.vfunc_map()
    // After a test run, for one: everything stands at its top then.
    this.showFirstFound()
    this._syncSheetHint()
    this._stopHints = onInputChanged(() => this._syncSheetHint())
    this._sheetZoom.connect(this._signals)
    this._sheet.setWords((cell) => wordOf(this._openTileset, cell))
    this._signals.connect(this._sheet, 'tile-selected', (_s: TileSheet, tileId: number) => {
      const building = this._readyMadeOn(this._sheet.selectedSpan)
      if (!building) return this._takeTile(tileId)
      this._takeReadyMade(building.id)
      // What was tapped stays framed, as any picture of several tiles.
      this._sheet.selectStamp(building.block)
    })
    this._signals.connect(this._sheet, 'stamp-selected', (_s: TileSheet, pick: SheetStampPick) => {
      if (!this._readyMadeOn(pick.span)) this.emit('stamp-selected', pick)
    })
    this._signals.connect(this._object_palette, 'tile-selected', (_p: TilePalette, idx: number) => {
      this._chooseObject(this._shownBrushes[idx])
    })
    this._signals.connect(this._objectSearch, 'search-changed', () => {
      this._showObjects()
      // What it finds is below the edge of a phone's half-open sheet else.
      if (this._objectSearch.get_text().trim())
        scrollRectToStart(() => ({ widget: this._objectSearch, rect: NO_RECT }), 6)
    })
    this._signals.connect(this._objectSearch, 'activate', () => {
      const first = this._shownBrushes[0]
      if (!first || !this._objectSearch.get_text().trim()) return
      this._object_palette.selectTile(0)
      // The letters are tools again.
      this._object_palette.child_focus(Gtk.DirectionType.TAB_FORWARD)
      this._chooseObject(first)
    })
    this._signals.connect(this.planeChips, 'notify::active-name', () => {
      if (this._echo) return
      const name = this.planeChips.get_active_name()
      if (name) this.emit('plane-selected', name)
    })
    this._signals.connect(this._tileset_chips, 'notify::active-name', () => {
      if (this._tilesetEcho) return
      const name = this._tileset_chips.get_active_name()
      if (name) this.emit('tileset-selected', name)
    })
    for (const chips of this._groundChips) {
      this._signals.connect(chips, 'notify::active-name', () => {
        if (this._terrainEcho) return
        const name = chips.get_active_name()
        if (name) this._takeTerrain(name)
      })
    }
    this._signals.connect(this._layers_button, 'clicked', () => this.emit('layers-requested'))
    this._signals.connect(this._zone_list, 'zone-selected', (_l: ZoneList, id: string) =>
      this.emit('zone-selected', id),
    )
    this._signals.connect(this._zone_list, 'new-zone-requested', () => this.emit('new-zone-requested'))
    this._signals.connect(this._zone_list, 'zone-settings-requested', (_l: ZoneList, id: string) =>
      this.emit('zone-settings-requested', id),
    )
    for (const shelf of [this._starter_shelf, this._empty_shelf]) {
      this._signals.connect(shelf, 'pack-selected', (_s: StarterPackShelf, id: string) =>
        this.emit('starter-pack-selected', id),
      )
    }
  }

  private _stopHints: (() => void) | null = null

  vfunc_unmap(): void {
    this._stopHints?.()
    this._stopHints = null
    this._signals.disconnectAll()
    super.vfunc_unmap()
  }

  get mode(): BrushMode {
    return (this._mode_toggle.get_active_name() as BrushMode | null) ?? 'tiles'
  }

  /** Show what the host says the next stroke is about, without emitting `mode-selected`. */
  set mode(value: BrushMode) {
    this._modeEcho = true
    try {
      this._mode_toggle.set_active_name(value)
    } finally {
      this._modeEcho = false
    }
  }

  setZones(zones: readonly ZoneRow[]): void {
    this._zone_list.setZones(zones)
  }

  /** Move the keyboard to the list of zones. */
  focusZones(): void {
    this._zone_list.focusList()
  }

  /** A zone is on no plane and no layer, so its page shows neither. */
  private _showMode(): void {
    const mode = this.mode
    this._mode_stack.set_visible_child_name(mode)
    if (mode !== 'tiles') this.closeFind()
    this._syncParts()
  }

  /** What stands above the page and does not scroll: it is wanted between two tiles of a sheet many screens tall. */
  get head(): Gtk.Widget {
    return this._finder.head
  }

  get isFinding(): boolean {
    return this._finder.isOpen
  }

  /** Search the tiles and ground brushes for a word. Nothing happens where none of them has a name. */
  openFind(): void {
    this._mode_toggle.set_active_name('tiles')
    if (!this._canFind) return
    if (!this.isFinding) this._wayBack = rememberScroll(this._sheet)
    this._finder.open()
    this.emit('find-opened')
  }

  closeFind(): void {
    this._finder.close()
  }

  private get _canFind(): boolean {
    return (
      this._hasSheet &&
      this._tilesets.some(
        ({ pictures, grounds = [] }) =>
          grounds.length > 0 || pictures?.sprites.some(({ name, tags = [] }) => name || tags.length > 0),
      )
    )
  }

  private get _groundChips(): readonly Adw.ToggleGroup[] {
    return [this._terrain_chips, this._own_ground_chips]
  }

  private get _openTileset(): TilesetChipDescriptor | undefined {
    return this._tilesets.find(({ id }) => id === this._openId)
  }

  /** The ground brushes and tiles that the word finds, in their colours; everything as it is without a word. */
  private _showFound(): void {
    const word = this._asked(this._finder.word)
    const open = this._openTileset
    this._sheet.setPieces(open?.pictures?.pieces ?? [])
    const ready = word ? this._readyMadeCalled(word) : []
    const sheets = word && open ? this._sheetsOfChip(open) : []
    // All of it, or its door stays pale because that is called a door.
    this._found = new Map(
      sheets.map((one) => [one.id, new Set([...cellsIn(one, word ?? ''), ...this._cellsOf(ready, one)])]),
    )
    const terrains = word ? groundsCalled(this._terrains, word, searchWords, open?.pictures) : this._terrains
    this._markFound()
    const isHouse = word !== null && !!open?.pictures && isHouseInParts(open.pictures, word)
    const first = isHouse ? 'whole' : word && meansWall(word) ? 'walls' : null
    this._finder.steps.set(word ? sheets.flatMap((one) => this._stepsOn(one, ready, first)) : null)
    this._setTerrainChips(terrains)
    if (ready.map(({ id }) => id).join() !== this._shownReadyMade.map(({ id }) => id).join()) this._readyMadeTaken = 0
    this._shownReadyMade = ready
    this._finder.setReadyMade(ready)
    this._finder.setTip(isHouse && ready.length === 0 ? houseTip() : null)
    const isMissing = word !== null && this._hasSheet && this._countFound() + terrains.length + ready.length === 0
    this._finder.say(isMissing ? this._elsewhere(word) : null)
    this._finder.setExamples(this.isFinding && !word ? this._exampleWords() : [])
    this._syncParts()
    this._goToFound(word ? this._placeOfWord : '')
  }

  /** In which tiles somebody looks for which word. Those of one chip are the same tiles, whichever sheet is open. */
  private get _placeOfWord(): string {
    const open = this._openTileset
    return `${open && this._sheetsOfChip(open)[0].id} ${this._finder.word}`
  }

  /** The pictures of a sheet one goes to one after the other. What is found whole is no other hit. */
  private _stepsOn(
    tileset: TilesetChipDescriptor,
    ready: readonly ReadyMadeCard[],
    first: 'whole' | 'walls' | null,
  ): FoundTile[] {
    const whole = this._cellsOf(ready, tileset)
    const others = new Set([...(this._found.get(tileset.id) ?? [])].filter((cell) => !whole.has(cell)))
    const cells = this._sheetOf(tileset.id)?.picturesIn(others, first) ?? []
    return cells.map((cell) => ({ spriteSetId: tileset.id, cell }))
  }

  private _sheetOf(spriteSetId: string): TileSheet | null {
    return spriteSetId === this._openId ? this._sheet : this._beside.get(spriteSetId)
  }

  private _countFound(): number {
    return [...this._found.values()].reduce((sum, { size }) => sum + size, 0)
  }

  /** What the word does not find is pale, and a sheet without any of it makes room for the others of its chip. */
  private _markFound(): void {
    const isNowhere = this._countFound() === 0
    for (const [id, sheet] of [[this._openId ?? '', this._sheet] as const, ...this._beside.all]) {
      const found = this._found.get(id) ?? null
      sheet.setFound(found)
      sheet.set_visible(isNowhere || (found?.size ?? 0) > 0)
    }
  }

  /** What to look for: `word`, or what was meant by it where no sheet of the map has that; `null` without a word. */
  private _asked(word: string): Typed | null {
    if (!word) return null
    if (this._tilesets.some((tileset) => hasCalled(tileset, word)) || this._readyMadeCalled(word).length > 0)
      return word
    const sheets = this._tilesets.flatMap((tileset) => searchedSheet(tileset) ?? [])
    const grounds = [...this._tilesets.flatMap((tileset) => tileset.grounds ?? []), ...this._readyMade.map(asGround)]
    return meantOf(word, sheets, grounds, searchWords) ?? word
  }

  /** Words that find a tile of this map, those of the open tileset first. */
  private _exampleWords(): ExampleWord[] {
    const open = this._openTileset
    // First what is whole: it is the shortest way to something that looks like a place.
    const whole = Map.groupBy(this._readyMade, ({ words }) => words.split(' ')[0])
    const found = new Map<string, ExampleWord>()
    for (const [word, [{ paintable }]] of whole) found.set(word, { word, paintable })
    for (const tileset of open ? [open, ...this._tilesets.filter((other) => other !== open)] : this._tilesets) {
      for (const word of picturesToLookFor(tagsIn(tileset))) {
        if (found.size === EXAMPLE_WORDS) return [...found.values()]
        if (found.has(word)) continue
        const cells = cellsIn(tileset, word)
        if (cells.size > 0) found.set(word, { word, paintable: tileset.tile?.(Math.min(...cells)) ?? null })
      }
    }
    return [...found.values()]
  }

  /** What there is whole to lay with one tap. */
  setReadyMade(cards: readonly ReadyMadeCard[]): void {
    this._readyMade = cards
    this._buildings.setCards(cards.filter(({ isBuilding }) => isBuilding))
    this._showFound()
  }

  /** The building in the hand, with the colours its parts can have; `null` when it is another brush. */
  setBuilding(held: HeldBuilding | null): void {
    if (held === null && !this._buildings.isHeld) return
    this._buildings.hold(held)
    this._syncParts()
  }

  /** Whether a picture of several tiles is in the hand that somebody can say of how it is pulled larger. */
  setCanPull(canPull: boolean): void {
    if (this._pull_button.get_visible() === canPull) return
    this._pull_button.set_visible(canPull)
    this._syncParts()
  }

  /**
   * The buildings have a row of their own, with their colours below. On a phone that would take the
   * last row of tiles: there they are in the row of the ground brushes, the last used one and a button for all, and the colours in the place of the planes.
   */
  private _placeBuildings(): void {
    const { row, colours } = this._buildings
    for (const widget of [row, colours, this._pull_button]) (widget.get_parent() as Gtk.Box | null)?.remove(widget)
    if (this._isSmall) {
      for (const widget of [row, this._pull_button])
        this._terrain_box.insert_child_after(widget, this._own_ground_button)
    } else {
      this._building_box.append(row)
      this._tiles_pane.insert_child_after(colours, this._building_row)
      this._tiles_pane.insert_child_after(this._pull_button, colours)
    }
    this._buildings.setRoom(this._isSmall, (this._isSmall ? SHEET_THUMB : CHIP_THUMB).height)
  }

  /** The whole things called like `word`, by the rule of the ground brushes. */
  private _readyMadeCalled(word: Typed): ReadyMadeCard[] {
    const called = groundsCalled(this._readyMade.map(asGround), word, () => '', this._openTileset?.pictures)
    return called.map(({ card }) => card)
  }

  /** The whole things whose smallest size is a picture on that tileset. */
  private _readyMadeOf(spriteSetId: string | null) {
    return this._readyMade.flatMap(({ id, onSheet }) =>
      onSheet && onSheet.spriteSetId === spriteSetId ? [{ id, block: onSheet.block }] : [],
    )
  }

  /** What is offered whole and is this block of the open tileset, or of the one that is named. */
  private _readyMadeOn(span: SheetSpan | null, spriteSetId = this._openId) {
    return span && this._readyMadeOf(spriteSetId).find(({ block }) => isSameBlock(block, span))
  }

  private _takeBeside(pick: PickBeside): void {
    const building = this._readyMadeOn(pick.span, pick.spriteSetId)
    if (building) this._takeReadyMade(building.id)
    else {
      this._finder.releaseKeys()
      this.emit('picked-beside', pick)
    }
  }

  /** The tiles of a tileset that are one of `cards` in its smallest size. */
  private _cellsOf(cards: readonly ReadyMadeCard[], { id: spriteSetId }: TilesetChipDescriptor) {
    const grid = this._sheetOf(spriteSetId)?.grid
    const shown = this._readyMadeOf(spriteSetId).filter(({ id }) => cards.some((card) => card.id === id))
    return new Set(grid ? shown.flatMap(({ block }) => indicesOfSpan(grid, block)) : [])
  }

  private _takeReadyMade(id: string): void {
    this._finder.releaseKeys()
    this.emit('ready-made-selected', id)
  }

  /** Where else on this map `word` finds something, or which words would. */
  private _elsewhere(word: Typed) {
    const open = this._openTileset
    const here = open ? this._sheetsOfChip(open) : []
    const tilesets = this._tilesets.filter((tileset) => !here.includes(tileset) && hasCalled(tileset, word))
    const tags = this._tilesets.flatMap((tileset) => [...tagsIn(tileset)])
    if (tags.length > 0) return { tilesets, examples: picturesToLookFor(new Set(tags)) }
    const grounds = this._tilesets.flatMap((tileset) => tileset.grounds ?? [])
    // What somebody drew has a name, and no tag.
    const drawn = this._tilesets.flatMap(({ pictures }) => pictures?.sprites ?? [])
    const names = new Set([...grounds, ...drawn].flatMap(({ name }) => name ?? []))
    return { tilesets, examples: [...names].slice(0, MOST_EXAMPLES) }
  }

  /** The first hit right below the field: a phone's keyboard covers the lower half. */
  private _goToFound(what: string): void {
    // The rows above the sheet are gone while one searches, so it moves even without a word.
    if (!what && (this._scrolledFor || !this.isFinding)) this._wayBack?.()
    if (!this.isFinding) this._wayBack = null
    if (what === this._scrolledFor) return
    this._scrolledFor = what
    if (this._countFound() === 0) return
    this._scrollTo(() => this._finder.steps.first ?? this._firstFound())
  }

  private _firstFound(): FoundTile | null {
    const [spriteSetId, cells] = [...this._found].find(([, { size }]) => size > 0) ?? []
    return spriteSetId && cells ? { spriteSetId, cell: Math.min(...cells) } : null
  }

  private _scrollTo(tile: () => FoundTile | null): void {
    scrollRectToStart(() => {
      const at = tile()
      const widget = at && this._sheetOf(at.spriteSetId)
      const rect = widget?.grid ? widget.rectOfSpan(spanOfIndex(widget.grid, at?.cell ?? 0)) : null
      return widget && rect && { widget, rect }
    }, TARGET_PX)
  }

  /** The tiles are on show again: with a word in the field they begin at the first hit once more. */
  showFirstFound(): void {
    this._scrolledFor = ''
    if (this._finder.word) this._goToFound(this._placeOfWord)
  }

  /**
   * Enter takes a whole house first, one after the other, then what it is made of.
   * It takes the ground brush before a tile: that one lays the edges by itself. Else it takes one tile after
   * the other and leaves the keyboard in the field. With neither it goes where there is one.
   */
  private _takeFirstFound(): void {
    const word = this._asked(this._finder.word)
    if (!word) return
    const ready = this._shownReadyMade[this._readyMadeTaken]
    if (ready) {
      this._readyMadeTaken++
      this.emit('ready-made-selected', ready.id)
      return
    }
    const [terrain] = this._shownTerrains
    if (terrain) {
      this.selectTerrain(terrain.id)
      this._takeTerrain(terrain.id)
    } else if (this._countFound() > 0) {
      const tile = this._finder.steps.next()
      if (tile) this._takeFound(tile)
    } else {
      const [other] = this._elsewhere(word).tilesets
      if (other) this.emit('tileset-selected', other.id)
    }
  }

  private _takeFound(tile: FoundTile): void {
    const { spriteSetId, cell } = tile
    const sheet = this._sheetOf(spriteSetId)
    const grid = sheet?.grid
    if (!sheet || !grid) return
    const piece = sheet.pieceAt(cell)
    const building = this._readyMadeOn(piece, spriteSetId)
    if (building) {
      this.emit('ready-made-selected', building.id)
      return
    }
    this._scrollTo(() => tile)
    if (sheet !== this._sheet) {
      const span = piece ?? spanOfIndex(grid, cell)
      if (span) this.emit('picked-beside', { spriteSetId, span, indices: indicesOfSpan(grid, span) })
      return
    }
    sheet.selectTile(cell)
    this.emit('tile-selected', cell)
    if (piece) this.emit('stamp-selected', { span: piece, indices: indicesOfSpan(grid, piece) })
  }

  /** The search stays: a tree has more than one piece. The letters are tools again. */
  private _takeTile(tileId: number): void {
    this._finder.releaseKeys()
    this.emit('tile-selected', tileId)
  }

  private _takeTerrain(terrainId: string): void {
    this._finder.releaseKeys()
    this._armedTerrain = terrainId
    this.emit('terrain-selected', terrainId)
  }

  /**
   * On a phone the page is in a sheet over the lower half of the map, or, held on its side,
   * beside a low one. There every row above the tiles is one line high, so that tiles are the
   * first thing one sees.
   */
  setSmall(isSmall: boolean): void {
    if (this._isSmall === isSmall) return
    this._isSmall = isSmall
    const across = isSmall ? Gtk.Orientation.HORIZONTAL : Gtk.Orientation.VERTICAL
    for (const box of [this._more_box, this._draw_box, this._walls_box, this._own_ground_box]) {
      box.set_orientation(across)
      box.set_spacing(isSmall ? 6 : 3)
    }
    // The view menu has the same switch, and with it here "Landscape" would be cut off.
    this._walls_toggle.set_visible(!isSmall)
    this._draw_words.set_wrap(!isSmall)
    // A finger pans the rows themselves, and a bar would lie across their words and take the taps.
    for (const row of [this._tileset_scroller, this._terrain_row])
      row.hscrollbarPolicy = isSmall ? Gtk.PolicyType.EXTERNAL : Gtk.PolicyType.AUTOMATIC
    for (const box of [this._finder.head, this._rows_box, this._tiles_pane]) box.set_spacing(isSmall ? 6 : 12)
    for (const box of [this._finder.head, this._rows_box]) box.set_margin_top(isSmall ? 6 : 12)
    this._drawTilesetChips()
    this._drawTerrainChips(this._shownTerrains)
    this._finder.setInsteadOfPlanes(null)
    this._placeBuildings()
    this._syncParts()
  }

  /** Whether there is hardly a row of tiles, as in the sheet half open: what explains them is not there then. */
  setLow(isLow: boolean): void {
    if (this._isLow === isLow) return
    this._isLow = isLow
    this._syncParts()
  }

  /** Which rows are there. A search gives the room of all that is not a hit to the tiles. */
  private _syncParts(): void {
    const mode = this.mode
    const finding = this.isFinding
    const has = this._hasSheet
    this._finder.showPlanes(mode !== 'zones')
    this._finder.openButton.set_visible(mode === 'tiles' && this._canFind)
    // There "Layers" is a tab right above, and marks the one that is painted on.
    this._layer_row.set_visible(mode !== 'zones' && !finding && !this._isSmall)
    this._mode_toggle.set_visible(!finding)
    this._tileset_row.set_visible(has && !finding)
    this._sheet_hint.set_visible(has && !finding && !this._isLow)
    // The room of the line is for the tiles where there is little.
    this._finder.setReach(
      // That nobody walks through a house needs no line.
      has && mode === 'tiles' && !this._buildings.isHeld ? this._brushStops : null,
      mode !== 'zones' && !finding && !this._isLow,
    )
    const showsSheet = has && !this._finder.answer.get_visible()
    // A finger pans the tiles themselves.
    this._sheet_bar.set_visible(showsSheet && !this._isLow)
    this._sheet_scroller.set_visible(showsSheet)
    this._empty_state.set_visible(!has)
    this._syncBuildings(has && !finding)
    // Found brushes stay on show beside the field, however far down the sheet the found tiles are.
    if (finding !== (this._terrain_row.get_parent() === this.head)) this._moveTerrainRow(finding)
    // One shelf at a time: under the sheet when there is one, else in the empty state.
    this._starter_shelf.set_visible(this._hasPacks && has && !finding)
    this._empty_shelf.set_visible(this._hasPacks && !has)
  }

  /** `isWanted` = not while one searches: there they are among what was found. */
  private _syncBuildings(isWanted: boolean): void {
    const isThere = isWanted && this._buildings.hasCards
    const [hasOfSheet, hasOwn] = [false, true].map(
      (isOwn) => this._hasSheet && this._shownTerrains.some((terrain) => !!terrain.isOwn === isOwn),
    )
    const hasTerrains = hasOfSheet || hasOwn
    const isHeld = isThere && this._buildings.isHeld && this.mode === 'tiles'
    this._buildings.row.set_visible(isThere)
    this._buildings.colours.set_visible(isHeld)
    this._building_row.set_visible(isThere && !this._isSmall)
    this._building_line.set_visible(isThere && this._isSmall && hasTerrains)
    this._terrain_chips.set_visible(hasOfSheet)
    this._own_ground_chips.set_visible(hasOwn)
    this._terrain_box.set_margin_bottom(hasOwn && !this._isSmall ? ROOM_FOR_BAR : 0)
    // What is searched for is there already.
    const canDraw = this._hasSheet && !this.isFinding
    this._own_ground_button.set_visible(canDraw)
    this._terrain_row.set_visible(
      hasTerrains || canDraw || (this._isSmall && (isThere || this._pull_button.get_visible())),
    )
    if (this._isSmall) this._finder.setInsteadOfPlanes(isHeld ? this._buildings.colours : null)
  }

  private _moveTerrainRow(intoHead: boolean): void {
    if (intoHead) {
      this._tiles_pane.remove(this._terrain_row)
      this._finder.head.append(this._terrain_row)
    } else {
      this._finder.head.remove(this._terrain_row)
      this._tiles_pane.insert_child_after(this._terrain_row, this._tileset_row)
    }
  }

  get layerName(): string {
    return this._layerName ?? ''
  }

  set layerName(value: string) {
    if (this._layerName === value) return
    this._layerName = value
    this.notify('layer-name')
  }

  /** The project's player sprite, drawn in every plane chip's glyph. */
  set heroPaintable(paintable: Gdk.Paintable | null) {
    for (const plane of CHIP_PLANES) {
      const glyph = this.planeChips.get_toggle_by_name(plane)?.get_child()?.get_first_child()
      if (glyph instanceof DepthGlyph) glyph.heroPaintable = paintable
    }
  }

  /**
   * Show a tileset as the contiguous picture it is. Passing `null` for
   * either argument swaps the sheet for the "Import a picture…" state.
   *
   * `collision` is what each tile blocks, for the "Show walls" hatch.
   * It rides along with the texture rather than arriving on its own
   * setter so it can never describe the previous tileset.
   */
  setSheet(
    texture: Gdk.Texture | null,
    grid: SheetGrid | null,
    collision: ReadonlyMap<number, TileCollisionRef> | null = null,
  ): void {
    const has = texture !== null && grid !== null
    this._hasSheet = has
    this._sheet.setSheet(texture, grid)
    this._sheet.setCollision(collision)
    if (!has) {
      this.closeFind()
      this._beside.clear()
    }
    this._syncParts()
  }

  /**
   * Show the starter packs on both shelves — the foot of the sheet and
   * the empty state — or hide them with an empty list.
   */
  setStarterPacks(cards: readonly StarterPackCard[]): void {
    this._hasPacks = cards.length > 0
    this._starter_shelf.setCards(cards)
    this._empty_shelf.setCards(cards)
    this._syncParts()
  }

  /** Whether the game has tilesets this map does not have; an empty page leads to them. */
  setHasOtherSheets(has: boolean): void {
    this._other_sheets.set_visible(has)
  }

  /** Spinner on one card while the host copies the pack; `null` clears it. */
  setStarterPackBusy(packId: string | null): void {
    this._starter_shelf.setBusy(packId)
    this._empty_shelf.setBusy(packId)
  }

  /**
   * Re-point the wall hatch without touching the picture — for a
   * collision edit that landed while this sheet was already loaded.
   * The host owns the "is this still the same tileset?" check.
   */
  setCollision(collision: ReadonlyMap<number, TileCollisionRef> | null): void {
    this._sheet.setCollision(collision)
  }

  /** The same for a sheet that is not the open one. */
  setCollisionBeside(spriteSetId: string, collision: ReadonlyMap<number, TileCollisionRef>): void {
    this._tilesets = this._tilesets.map((one) => (one.id === spriteSetId ? { ...one, collision } : one))
    this._beside.setCollision(spriteSetId, collision)
  }

  /** Whether what is in the hand stops the hero, `null` when it lays no tile. */
  setBrushStops(stops: BrushStops | null): void {
    this._brushStops = stops
    this._syncParts()
  }

  /** Ring the active tile on the sheet without re-emitting. */
  selectTile(id: number): void {
    this._sheet.selectTile(id)
  }

  /** Ring the whole armed block on the sheet without re-emitting. */
  selectStamp(span: SheetSpan | null): void {
    this._sheet.selectStamp(span)
  }

  /**
   * Check the chip of the tileset the host actually loaded, without
   * re-emitting — the load can be refused or redirected, so the chips
   * follow the host's answer rather than the tap.
   */
  selectTileset(spriteSetId: string): void {
    const open = this._tilesets.find(({ id }) => id === spriteSetId)
    if (!open) return
    this._openId = spriteSetId
    const together = this._sheetsOfChip(open)
    this._tilesetEcho = true
    try {
      this._tileset_chips.set_active_name(together[0].id)
    } finally {
      this._tilesetEcho = false
    }
    this._sheet.setPieces(open.pictures?.pieces ?? [])
    if (open.sheet && open.grid && open.sprites) this._sheet.setPictures(open.sheet, open.grid, open.sprites)
    this._beside.show(together, spriteSetId)
    // They are others now, or stand in another place.
    if (this.isFinding) this._showFound()
  }

  /**
   * List the map's tilesets as chips and check the active one. This is
   * the ONLY way to change the painting tileset — there is no second
   * "Switch…" path that could hold a different answer.
   */
  setTilesets(tilesets: ReadonlyArray<TilesetChipDescriptor>, activeId: string | null): void {
    this._tilesets = tilesets
    this._openId = tilesets.some(({ id }) => id === activeId) ? activeId : null
    this._drawTilesetChips()
    this._showFound()
  }

  /** All that the chip of `tileset` stands for, in the order they are listed: the first gives it its picture. */
  private _sheetsOfChip(tileset: TilesetChipDescriptor): TilesetChipDescriptor[] {
    return tileset.chip === undefined ? [tileset] : this._tilesets.filter(({ chip }) => chip === tileset.chip)
  }

  private _drawTilesetChips(): void {
    this._tilesetEcho = true
    try {
      discardToggles(this._tileset_chips)
      for (const tileset of this._tilesets) {
        if (this._sheetsOfChip(tileset)[0] !== tileset) continue
        const name = tileset.chip ?? tileset.name
        const child = tilesetChipChild({ ...tileset, name }, this._isSmall)
        this._tileset_chips.add(new Adw.Toggle({ name: tileset.id, child, tooltip: name }))
      }
      const open = this._openTileset
      if (open) this._tileset_chips.set_active_name(this._sheetsOfChip(open)[0].id)
    } finally {
      this._tilesetEcho = false
    }
  }

  /** What the tiles of one listed tileset are called now. */
  setPictures(spriteSetId: string, pictures: PictureSetData): void {
    if (!this._tilesets.some(({ id }) => id === spriteSetId)) return
    this._tilesets = this._tilesets.map((one) => (one.id === spriteSetId ? { ...one, pictures } : one))
    this._showFound()
  }

  /**
   * List the loaded tileset's terrain brushes as chips between the
   * tileset row and the sheet, and check the armed one (`null`: none).
   *
   * Called on every tileset load, so an empty list is the normal way the
   * row disappears again — a brush of the previous sheet must never stay
   * on screen, since terrain ids are only unique within their set.
   */
  setTerrains(terrains: ReadonlyArray<TerrainChipDescriptor>, activeId: string | null): void {
    this._terrains = terrains
    this._armedTerrain = activeId
    this._showFound()
    this.selectTerrain(activeId)
  }

  private _setTerrainChips(terrains: readonly TerrainChipDescriptor[]): void {
    const [now, next] = [this._shownTerrains, terrains]
    if (now.length === next.length && now.every((terrain, i) => terrain === next[i])) return
    this._shownTerrains = terrains
    this._drawTerrainChips(terrains)
  }

  private _drawTerrainChips(terrains: readonly TerrainChipDescriptor[]): void {
    this._terrainEcho = true
    try {
      for (const chips of this._groundChips) discardToggles(chips)
      for (const terrain of terrains) {
        const chips = terrain.isOwn ? this._own_ground_chips : this._terrain_chips
        chips.add(
          new Adw.Toggle({ name: terrain.id, child: terrainChipChild(terrain, this._isSmall), tooltip: terrain.name }),
        )
      }
    } finally {
      this._terrainEcho = false
    }
    this.selectTerrain(this._armedTerrain)
  }

  /**
   * Check the chip of the armed brush, or none on `null`, without
   * re-emitting. `null` is the common case: every tile pick disarms the
   * brush (§6.2's mutual exclusion), and the row has to say so — an
   * armed-looking chip that paints nothing is worse than no chip.
   */
  selectTerrain(terrainId: string | null): void {
    this._armedTerrain = terrainId
    this._terrainEcho = true
    try {
      for (const chips of this._groundChips) {
        chips.set_active_name(terrainId && chips.get_toggle_by_name(terrainId) ? terrainId : null)
      }
    } finally {
      this._terrainEcho = false
    }
  }

  /** Pan the row to the brush of a ground: a new one stands behind the others. */
  showTerrain(terrainId: string): void {
    scrollRectIntoView(() => {
      const toggles = this._groundChips.map((chips) => chips.get_toggle_by_name(terrainId))
      const widget = toggles.find((toggle) => toggle !== null)?.get_child()
      return widget ? { widget, rect: { x: 0, y: 0, width: widget.get_width(), height: widget.get_height() } } : null
    })
  }

  setObjectBrushes(brushes: ReadonlyArray<ObjectBrushDescriptor>): void {
    this._objectBrushes = [...brushes]
    this._findBrushes = findAmong(brushes.map(({ name }) => name ?? ''))
    const isLong = brushes.length >= SEARCHABLE_FROM
    if (!isLong) this._objectSearch.set_text('')
    this._object_search_place.set_visible(isLong)
    this._objects_empty.set_visible(brushes.length === 0)
    this._chosenObject = null
    this._showObjects()
    this._nameObject()
  }

  /** Fill the grid with what the search finds. The chosen one stays the chosen one, on show or not. */
  private _showObjects(): void {
    this._shownBrushes = this._findBrushes(this._objectSearch.get_text().trim()).map((i) => this._objectBrushes[i])
    this._object_palette.setTiles(
      this._shownBrushes.map(({ name, color, paintable }, id) => ({
        id,
        name,
        color,
        paintable: paintable ?? undefined,
      })),
    )
    this._objects_not_found.set_visible(this._objectBrushes.length > 0 && this._shownBrushes.length === 0)
    this._markObject()
  }

  private _markObject(): void {
    const at = this._shownBrushes.findIndex(({ id }) => id === this._chosenObject)
    if (at < 0) this._object_palette.clearSelection()
    else this._object_palette.selectTile(at)
  }

  private _chooseObject(chosen: ObjectBrushDescriptor | undefined): void {
    if (!chosen) return
    this._chosenObject = chosen.id
    this._nameObject()
    this.emit('object-brush-selected', chosen.id)
  }

  /** The chosen thing's name above the grid. */
  private _nameObject(): void {
    const name = this._objectBrushes.find(({ id }) => id === this._chosenObject)?.name
    this._object_name.set_label(name ?? _('Choose a thing'))
    if (name) this._object_name.remove_css_class('dim-label')
    else this._object_name.add_css_class('dim-label')
    this._object_name.set_visible(this._objectBrushes.length > 0)
  }

  /**
   * Mirror an externally-armed object brush (`null` clears) without
   * re-emitting. An armed object also brings the Things page forward —
   * the brush the user just armed has to be the one they can see.
   */
  selectObjectBrush(defId: string | null): void {
    const isThere = this._objectBrushes.some(({ id }) => id === defId)
    this._chosenObject = isThere ? defId : null
    this._nameObject()
    if (isThere && !this._shownBrushes.some(({ id }) => id === defId)) {
      this._objectSearch.set_text('')
      this._showObjects()
    } else this._markObject()
    if (isThere) this.mode = 'things'
  }

  /** The sheet from its left edge, as for a map not looked at yet; up and down the page around it scrolls. */
  scrollToStart(): void {
    this._sheet_scroller.get_hadjustment().set_value(0)
  }

  /**
   * Check the chip for the active layer's plane. Every chip stays
   * tappable: a plane the map has no layer on gets one when tapped, and
   * its tooltip says so.
   */
  setActivePlane(plane: LayerPlane, populated: readonly LayerPlane[]): void {
    this._planes = new Set(populated)
    for (const candidate of CHIP_PLANES) {
      const toggle = this.planeChips.get_toggle_by_name(candidate)
      if (!toggle) continue
      const has = this._planes.has(candidate)
      toggle.set_tooltip(has ? PLANE_CAPTIONS[candidate].long() : _('Adds a layer here'))
    }
    this._echo = true
    try {
      this.planeChips.set_active_name(plane)
    } finally {
      this._echo = false
    }
  }

  private _buildPlaneChips(): void {
    for (const plane of CHIP_PLANES) {
      const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2 })
      box.append(new DepthGlyph({ plane, size: GLYPH_SIZES.row }))
      // Ellipsizing is what lets the chips ADAPT: `can-shrink` on the
      // group is a no-op for custom children (gtkbutton.c), so without it
      // three rigid captions are the sheet's widest row — and the widest
      // row is the whole editor's minimum width (see brush-page.blp). At
      // the default text scale nothing is ever cut; at a larger one the
      // caption shortens before the window refuses to shrink.
      const caption = new Gtk.Label({ label: PLANE_CAPTIONS[plane].short(), ellipsize: Pango.EllipsizeMode.END })
      caption.add_css_class('caption')
      box.append(caption)
      this.planeChips.add(new Adw.Toggle({ name: plane, child: box, tooltip: PLANE_CAPTIONS[plane].long() }))
    }
  }
}

function tagsIn({ pictures }: TilesetChipDescriptor): ReadonlySet<string> {
  return new Set(pictures?.sprites.flatMap(({ tags = [] }) => tags))
}

/** The tiles of `tileset` that `word` finds. */
function cellsIn(tileset: TilesetChipDescriptor, word: Typed): ReadonlySet<number> {
  const sheet = searchedSheet(tileset)
  return sheet ? cellsFound(sheet, word, searchWords) : new Set()
}

/** Whether `word` asks for a house, and the sheet has only what one is made of. */
function isHouseInParts(pictures: PictureSetData, word: Typed): boolean {
  const tags = new Set(pictures.sprites.flatMap((sprite) => sprite.tags ?? []))
  return !tags.has('house') && ['wall', 'roof'].every((tag) => tags.has(tag) && hasWord(pictureWords(tag), word, true))
}

/** Whether `word` is one for something that stands in the way: then a floor of the same name comes after it. */
const meansWall = (word: Typed): boolean => WALL_TAGS.some((tag) => hasWord(pictureWords(tag), word, true))

const isSameBlock = (a: SheetSpan, b: SheetSpan): boolean =>
  a.col === b.col && a.row === b.row && a.columns === b.columns && a.rows === b.rows

/** A whole thing as the search of the ground brushes reads one. */
const asGround = (card: ReadyMadeCard) => ({ id: '', name: card.words, card })

const houseTip = () =>
  // Translators: "Things" is the page beside "Tiles", and "Door" a thing on it.
  _('You build a house: lay a wall, then a roof above it. Put a “Door” from “Things” on the wall.')

const searchedSheet = ({ id, name, pictures }: TilesetChipDescriptor) =>
  pictures ? { id, label: name, data: pictures } : null

/** Whether a tile or a ground brush of `tileset` is called like `word`. */
const hasCalled = (tileset: TilesetChipDescriptor, word: Typed): boolean =>
  cellsIn(tileset, word).size > 0 || groundsCalled(tileset.grounds ?? [], word, pictureWords).length > 0

/** What the tile in a cell is called, for a screen reader; `null` where nobody said. */
function wordOf(tileset: TilesetChipDescriptor | undefined, cell: number): string | null {
  const pictures = tileset?.pictures
  const sprite = pictures?.sprites.find(({ row, col }) => row * pictures.columns + col === cell)
  return sprite ? wordOfTile(sprite) : null
}

/** The body of one tileset chip. */
function tilesetChipChild(tileset: TilesetChipDescriptor, isSmall: boolean): Gtk.Widget {
  const size = isSmall ? SHEET_THUMB : CHIP_THUMB
  if (!tileset.sheet) {
    const icon = new Gtk.Image({ iconName: 'image-x-generic-symbolic' })
    icon.set_size_request(size.width, size.height)
    return chipChild(icon, tileset.name, isSmall)
  }
  const sheet = new SheetThumbnail(size)
  sheet.setSheet(tileset.sheet, tileset.cover)
  return chipChild(sheet, tileset.name, isSmall)
}

/** The body of one brush chip, with the 3×3 patch it paints. */
function terrainChipChild(terrain: TerrainChipDescriptor, isSmall: boolean): Gtk.Widget {
  const thumb = new TerrainThumbnail(isSmall ? { box: SHEET_THUMB.height } : {})
  thumb.setTiles(terrain.tiles, terrain.tilePx)
  return chipChild(thumb, terrain.name, isSmall)
}

/** A picture alone, with its name for whoever cannot see it. */
function named(picture: Gtk.Widget, name: string): Gtk.Widget {
  picture.update_property([Gtk.AccessibleProperty.LABEL], [name])
  return picture
}

/** A picture with its name below it, in two lines if it has to be, or `beside` it. */
function chipChild(picture: Gtk.Widget, name: string, beside: boolean): Gtk.Widget {
  const box = beside ? new Gtk.Box({ spacing: 6 }) : new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2 })
  box.append(picture)
  const isCut = [...name].length > CAPTION_CHARS
  const label = beside || isCut ? name : inTwoLines(name, LINE_CHARS)
  const caption = new Gtk.Label({ label, cssClasses: ['caption'], justify: Gtk.Justification.CENTER })
  if (isCut) {
    const chars = beside ? CAPTION_CHARS : LINE_CHARS
    caption.set_ellipsize(Pango.EllipsizeMode.END)
    // Nothing else holds a name open that may be cut: the row scrolls, and gives each chip the least it takes.
    caption.set_width_chars(chars)
    caption.set_max_width_chars(chars)
  }
  box.append(caption)
  return box
}

/** Every plane a map has at least one layer on, for {@link BrushPage.setActivePlane}. */
export function populatedPlanes(layers: ReadonlyArray<{ plane?: LayerPlane }>): LayerPlane[] {
  const seen = new Set(layers.map((layer) => layer.plane ?? 'ground'))
  return LAYER_PLANES.filter((plane) => seen.has(plane))
}

GObject.type_ensure(BrushPage.$gtype)
