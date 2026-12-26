import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import { gettext as _ } from 'gettext'
import Gtk from '@girs/gtk-4.0'
import type Gdk from '@girs/gdk-4.0'
import {
  type ActiveZone,
  basePlacementDefinition,
  boundsOf,
  type EditorTool,
  effectiveComponentRegistry,
  type EntityDefinition,
  type FlagValue,
  findFlagUsages,
  type FlagKind,
  type FlagScope,
  type LayerPlane,
  LOCAL_PLAYER_ID,
  isPieceStamp,
  type SaveSlotId,
  type SlotId,
  type MapData,
  type WayTap,
  placementOverridesFrom,
  namedOnMap,
  resolvePlacementDefinition,
  type SpriteDataSet,
  spriteSetCollisionRefs,
  type TerrainData,
  type SpriteSetData,
  type TileStamp,
  TERRAIN_PREVIEW_CENTRE,
  terrainPreviewSpriteIds,
  effectiveGameSystems,
  PlaceObjectCommand,
  type HistoryStep,
  type GameProjectResource,
  nameText,
  textLanguages,
  walksRound,
  zoneAt,
} from '@pixelrpg/engine'
import {
  type ActionMapQuestion,
  type ActionPlace,
  type MapAnswer,
  type CoachStore,
  CoachMarks,
  type ComponentRefOptions,
  type CollaboratorEntry,
  EditorPages,
  memoryPlayers,
  memorySaveSlots,
  memorySections,
  type Engine,
  GdkSpriteSetResource,
  type GdkSpriteSheet,
  type LayerDescriptor,
  planeOf,
  populatedPlanes,
  pushRecent,
  RECENT_TILES_MAX,
  type DoorFacing,
  readDoorTeleport,
  type RecentBrushDescriptor,
  RightInspector,
  type SampleScene,
  SceneEditor,
  type SelectedPlacementDescriptor,
  sheetGridOf,
  type SheetStampPick,
  type TerrainChipDescriptor,
  terrainLabel,
  type TileDescriptor,
  type TilesetChipDescriptor,
  type Tile,
  withDoorTarget,
  withDoorTargetComponents,
  withoutDoorTarget,
  loadPictureSheet,
  type BrushMode,
  colourTexture,
  promptName,
  presentZoneDialog,
  firstWord,
  forInput,
  sayIfGone,
  type ZoneDialog,
  zoneRows,
} from '@pixelrpg/gjs'
import { type BrushMemory, storedBrushMemory } from '../services/recent-brushes-store.ts'
import type { Renamed } from '../services/same-name.ts'
import {
  blockBrushKey,
  isPieceKey,
  terrainBrushKey,
  terrainIdOfBrushKey,
  tileBrushKey,
  tileIdOfBrushKey,
} from '../services/brush-keys.ts'
import { type AskOnMap, withEntityMapAnswer } from '../services/action-asker.ts'
import type { AskForLock } from './objects/lock-dialog.ts'
import type { DoorInfo } from '../services/arrival-flow.ts'
import { pieceName } from '../services/piece-words.ts'
import { withChosenItemPicture } from '../services/item-picture.ts'
import { loadStarterPacks } from '../services/starter-pack-catalog.ts'
import { RoundDrawing } from '../services/round-drawing.ts'
import type { LiveStateService } from '../services/live-state.service.ts'
import { FIRST_STEP_TASKS, isChest } from '../services/first-steps.model.ts'
import type { OpenStep } from '../services/first-steps.ts'
import { toLayerDescriptors } from '../services/layer-descriptors.ts'
import { planeTarget } from '../services/layer-draft.ts'
import { layerForThings, layerToOpen } from '../services/map-places-store.ts'
import { type SearchedSet, searchedPictures } from '../services/starter-names.ts'
import { loadTilesetPacks } from '../services/starter-pack-catalog.ts'
import { sheetsNotOnMap } from '../services/map-sheets.ts'
import { shelfModel } from '../services/starter-packs.ts'
import type { LoadedProject } from '../services/project-loader.ts'
import { ResponsiveEditorView, type ResponsiveEditorViewSignals } from './responsive-editor-view.ts'
import Template from './scene-editor-view.blp'
import { FIRST_STEPS_MARK, firstStepsHelp } from './scene-editor/first-steps-help.ts'
import { paintableFor } from './scene-editor/object-descriptors.ts'
import { type HeldPiece, HeldPieces } from './scene-editor/held-pieces.ts'
import { type ListedSheet, type PicturedRoom, ReadyMadeShelf } from './scene-editor/ready-made-shelf.ts'
import { SheetBlocks } from './scene-editor/sheet-blocks.ts'
import { mapAskOf } from './scene-editor/map-ask.model.ts'
import { wireBrushPage, wireLayersPage, wireSelectedPage } from './scene-editor/inspector-wiring.ts'
import {
  buildBrushOptions,
  doorSummaryFor,
  loadObjectSheets,
  type ObjectBrushOption,
  type ObjectSheets,
  roundSummaryFor,
  spriteSetIdsFor,
} from './scene-editor/object-descriptors.ts'
import {
  buildRefOptions,
  friendsOption,
  itemChoices,
  peopleNames,
  placementChoices,
} from '../services/project-store-entities.ts'
import { uniqueIdFrom } from '../services/project-store.ts'
import { spriteSetLabel } from '../services/figures.ts'

/**
 * The tool's verb, for the sentence beside the badge ("Paint · Ground").
 * The tool chooser owns the same words for its tooltips and its roomy
 * labels; this table is the maker's copy for the one place the label is
 * assembled with the layer name.
 */
const TOOL_LABELS: Record<EditorTool, string> = {
  select: _('Select'),
  pencil: _('Paint'),
  fill: _('Fill'),
  eraser: _('Erase'),
  eyedropper: _('Pick'),
  object: _('Thing'),
}

/** The tools that lay what is in the hand. */
const LAYING_TOOLS: ReadonlySet<EditorTool> = new Set(['pencil', 'fill'])

GObject.type_ensure(SceneEditor.$gtype)
GObject.type_ensure(RightInspector.$gtype)

/**
 * Typed view of the signals {@link SceneEditorView} registers, layered on the parent's
 * own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface SceneEditorViewSignals extends ResponsiveEditorViewSignals {
  'layer-deleted': (layerName: string) => void
  'zone-deleted': (zoneName: string) => void
  'thing-deleted': (name: string) => void
  /** A zone was given a mood of its own. */
  'zone-mood-chosen': (mood: string) => void
  'pick-cancelled': () => void
  'follow-stopped': () => void
  'door-target-requested': (placementId: string) => void
  'first-steps-help': () => void
  'first-steps-folded': (folded: boolean) => void
}

/**
 * Maker-app **Scene Editor** view.
 *
 * One `Adw.OverlaySplitView` with the {@link SceneEditor} content on the
 * left and the {@link RightInspector} on the right. No shell navigation:
 * the map editor is its own `root_stack` page, reached from a map card
 * and left through the back affordance (REDESIGN.md § 3.4).
 *
 * This view OWNS the three pages (Brush · Layers · Selected) as a single
 * {@link EditorPages} set and hosts them in whichever container the
 * layout calls for — the inspector when wide, the bottom sheet on phone
 * (REDESIGN.md § 5.2). Every populate call therefore has exactly one
 * target, whatever the window width.
 *
 * The active tile and layer live ONLY on the engine's session singleton
 * (`ActiveTileComponent` / `ActiveLayerComponent`); this view holds no
 * copy. It writes them through {@link _setActiveTile} /
 * {@link _setActiveLayer} and reads them back through
 * {@link _activeTileIndex} / {@link _activeLayerId} to re-render the two
 * surfaces that show them — the pages and the OSD chips.
 *
 * The engine indexes tiles as global ids (`spriteIndex + firstGid`); the
 * inspector deals in 0-based indices, and `_tilesetFirstGid` bridges the
 * two.
 */
export class SceneEditorView extends ResponsiveEditorView {
  declare _editor: SceneEditor
  declare _inspector: RightInspector

  /** The three pages, hosted by the inspector or the sheet — never both. */
  private _pages = new EditorPages()
  private _sceneName = ''
  /** Whether the inspector was out when the run started, so Stop can restore it. */
  private _inspectorBeforeRun = false
  /** The drawer and its focus as the person left them, kept while the phone layout has no drawer. */
  private _inspectorBeforePhone = false
  private _focusBeforePhone: Gtk.Widget | null = null
  private _engine: Engine | null = null
  private _layers: LayerDescriptor[] = []
  /** The project's player sprite, drawn in every depth glyph (`null` = silhouette). */
  private _heroPaintable: Gdk.Paintable | null = null
  private _tiles: TileDescriptor[] = []
  /** Placeable library objects — feeds the Brush-page grid + the context-chip popover. */
  private _objectBrushes: ObjectBrushOption[] = []
  /** The armed object brush (defId), mirrored from `win.set-object-brush`. */
  private _armedObjectId: string | null = null
  /** The active editor tool — decides what the badge shows (tile vs object). */
  private _activeTool: EditorTool = 'select'
  /** The page of the panel that a chosen thing took the place of. */
  private _pageBeforeThing: string | null = null
  /** The active layer's name, for the sentence beside the badge. */
  private _activeLayerName = ''
  /**
   * The layer a plane chip returns to. A person who moves Above → Below
   * → Above expects their roof layer back, not the plane's first one.
   */
  private _lastLayerByPlane = new Map<LayerPlane, string>()
  /**
   * The LRU behind the phone bar's strip, newest first, as the keys of
   * `brush-keys.ts` — tiles, terrains and pieces share no id space (§7.1). The
   * first one is the brush in hand; {@link brushMemory} keeps the list for the next time.
   */
  private _recentBrushKeys: string[] = []
  /** The pieces of a map among them. */
  private readonly _pieces = new HeldPieces()
  private readonly _readyMade = new ReadyMadeShelf()
  /** The blocks of the loaded tileset. */
  private _blocks: SheetBlocks | null = null
  /** Where the brushes of a tileset are kept between two visits. */
  brushMemory: BrushMemory = storedBrushMemory
  /** The project whose tileset is loaded, as {@link brushMemory} names it. */
  private _tilesetProjectPath: string | null = null
  /**
   * The LIVE `MapData` of the open map — the very object the engine
   * mutates in place and the host writes to disk, not a snapshot. The
   * Selected page is built from it on demand, so a placement the user
   * just duplicated, moved or edited is described correctly without a
   * re-populate. A snapshot is what used to clear the page after a Copy:
   * the copy's id wasn't in it yet.
   */
  private _mapData: MapData | null = null
  private _refProject: LoadedProject | null = null
  /** Makes a flag for the action pickers' "New…"; the window points it at the ProjectStore. */
  flagCreator: ((name: string, kind?: FlagKind, scope?: FlagScope) => string | null) | null = null
  /** The store's "New item…" for the item pickers; set by the window. */
  itemCreator: ((name: string) => string | null) | null = null
  /** The routine picker's "New routine…", wired by the window like `itemCreator`. */
  routineCreator: ((name: string) => string | null) | null = null
  /** Set by the window: where a teleport in a thing's list goes. */
  askOnMap: AskOnMap | null = null
  /** Set by the window: a thing on the open map got another name. */
  onRenamed: ((renamed: Renamed) => void) | null = null
  /** Set by the window: asks which item opens a door of the library. */
  askForLock: AskForLock | null = null
  /** What a new layer's id has to carry, so that it is not a friend's (`ProjectStore.idMark`). */
  idMark: () => string | undefined = () => undefined
  /** What the "Picture" row of a placed thing can do beyond the project's own pictures. */
  pictureOptions: Pick<ComponentRefOptions, 'importPicture' | 'mapPicture'> | null = null
  /** The sound bank and the preview / import hooks the sound pickers use. */
  soundOptions:
    | (() => Pick<ComponentRefOptions, 'sounds' | 'previewSound' | 'stopSound' | 'importSound' | 'recordSound'>)
    | null = null
  /** Writes one flag into the running game; the window points it at the engine. */
  flagWriter: ((flag: string, value: FlagValue, thing: string | null) => void) | null = null
  /** The language runs speak (`undefined` = the project default); item names follow it. The window points it at the player's options. */
  playLocale: (() => string | undefined) | null = null
  /** Writes a bag quantity, a purse or a slot into the running game; the window points them at the engine. */
  bagWriter: ((playerId: string, itemId: string, qty: number) => void) | null = null
  goldWriter: ((playerId: string, amount: number) => void) | null = null
  equipWriter: ((playerId: string, slot: SlotId, itemId: string | null) => void) | null = null
  /** Saves the running game into a slot, or goes on from one; the window points them at the engine. */
  saveWriter: ((slotId: SaveSlotId) => void) | null = null
  saveLoader: ((slotId: SaveSlotId) => void) | null = null
  /** Turns the frame-time measurement on or off; returns the file it writes to. */
  probeSwitch: ((on: boolean) => string | null) | null = null
  private _liveState: LiveStateService | null = null
  private _liveOff: (() => void) | null = null
  private _playing = false
  /** What an action or a door asks to be shown on the map right now. */
  private _question: ActionMapQuestion['kind'] | null = null
  private _moveBackFromWay: (() => void) | null = null
  private readonly _rounds = new RoundDrawing({
    canDraw: (placementId) => walksRound(this._definitionOf(placementId)?.components ?? []),
    arm: (placementId) => this._engine?.excalibur?.armRoundStops(placementId),
    setDrawing: (drawing) => {
      this._editor.setPicking(drawing ? 'round' : null)
      this._pushViewportInset()
    },
    uncover: (placementId) => {
      // Again: the note about crosses has made the bar taller since.
      this._pushViewportInset()
      return this._engine?.uncoverPlacement(placementId) ?? null
    },
    missedStops: (placementId) => this._engine?.excalibur?.missedStopCount(placementId) ?? 0,
    showMissed: (count) => this._editor.setMissedStops(count),
    refresh: (placementId) => this._syncSelectedObjectProps(placementId),
  })
  private _zoneDialog: (ZoneDialog & { zoneId: string }) | null = null
  /** The project's entity library, for resolving a placement to its definition. */
  private _entityLibrary: readonly EntityDefinition[] = []
  /** Sprite sheets behind the placement sprites, keyed by sprite-set id. */
  private _objectSheets: ObjectSheets = new Map()
  /**
   * Every map in the project by id → display name, so the Selected page's
   * "Goes to" row can name a door's destination. An id the project does
   * not have is what makes a door read as broken (REDESIGN § 6.2). Read anew
   * each time: a map may be made while this one is open.
   */
  private get _mapNames(): ReadonlyMap<string, string> {
    return new Map((this._refProject?.resource.data?.maps ?? []).map((m) => [m.id, m.name ?? m.id]))
  }
  /**
   * `firstGid` of the active sprite set. The engine indexes tiles as
   * global IDs (`spriteIndex + firstGid`); the inspector deals in
   * 0-based sprite indices, so this offset bridges the two.
   */
  private _tilesetFirstGid = 1
  private _tilesetRun = 0
  /** Sprite set the sheet currently shows, so a collision refresh can tell whether it is the one that changed. */
  private _tilesetSpriteSetId: string | null = null
  /** The sheet somebody took to paint with; a map that is still filling its pages leaves it in hand. */
  private _takenSheet: { readonly sceneId: string; readonly spriteSetId: string } | null = null
  /** That sheet as a run began: a door of the game fills the pages with another map. */
  private _sheetBeforeRun: typeof this._takenSheet = null
  /**
   * The loaded tileset's terrain brushes as the chips show them, keyed
   * by terrain id. Rebuilt per {@link loadTileset}: a terrain id is only
   * unique inside its sprite set, so a brush never outlives its sheet.
   */
  private _terrainChips = new Map<string, TerrainChipDescriptor>()

  static {
    GObject.registerClass(
      {
        GTypeName: 'SceneEditorView',
        Template,
        InternalChildren: ['editor', 'inspector'],
        Properties: {
          'scene-name': GObject.ParamSpec.string(
            'scene-name',
            'Scene Name',
            'Title of the scene currently shown in the editor',
            GObject.ParamFlags.READWRITE,
            '',
          ),
          // show-inspector + inspector-collapsed are inherited from
          // ResponsiveEditorView (both default false — the inspector
          // starts closed, opened on demand via the floating toggle
          // pill). `compact` is deliberately NOT set for this view: the
          // map editor carries no shell navigation, so there would be
          // nothing to move to a bottom bar.
          // Top-bar density (compact / show-back / show-history /
          // show-grid / show-chip-labels) is driven by an
          // `Adw.BreakpointBin` inside `scene-editor.blp` so it
          // tracks the canvas allocation rather than window width;
          // no passthrough properties needed here.
        },
        Signals: {
          // A layer was deleted from its row menu, carrying the name it
          // had. The host owns the toast surface and raises the "Undo"
          // that stands in for the confirmation dialog.
          'layer-deleted': { param_types: [GObject.TYPE_STRING] },
          // As for a layer: the toast's Undo stands in for a confirmation.
          'zone-deleted': { param_types: [GObject.TYPE_STRING] },
          'thing-deleted': { param_types: [GObject.TYPE_STRING] },
          'zone-mood-chosen': { param_types: [GObject.TYPE_STRING] },
          // The pick banner's Cancel, forwarded from the chrome. The
          // host owns the flow that armed the pick — and owes the
          // person the map they came from (REDESIGN § 6.2).
          'pick-cancelled': { param_types: [] },
          // The follow banner's Stop. Forwarded for the same reason:
          // the host owns who is being followed, not the chrome.
          'follow-stopped': { param_types: [] },
          // "Goes to…" was chosen for a placement, from the Selected
          // page's row or the canvas menu. The host runs the flow.
          'door-target-requested': { param_types: [GObject.TYPE_STRING] },
          // The first-steps card: the host knows which task it is about.
          'first-steps-help': { param_types: [] },
          'first-steps-folded': { param_types: [GObject.TYPE_BOOLEAN] },
        },
      },
      SceneEditorView,
    )
  }

  declare connect: GObject.SignalMethods<this, SceneEditorViewSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, SceneEditorViewSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, SceneEditorViewSignals>['emit']

  constructor() {
    super()
    // `inspector-collapsed` only notifies on a CHANGE, so the initial
    // layout has to be hosted by hand — otherwise the pages stay
    // unparented until the first breakpoint crossing.
    this._pages.host(this.inspectorCollapsed ? this._editor.pageSlots : this._inspector.pageSlots)
    // The same goes for the tier: the pages start in Full view.
    this._onFullViewChanged(this.fullView)
    this._wireInspectorSignals()
    this._wireEditorSignals()
  }

  /** The sheet the Brush page paints with, or `null` when there is none. */
  get sheetInHand(): string | null {
    return this._tilesetSpriteSetId
  }

  /**
   * The sheet in the hand was deleted. The page goes on to another one, and the
   * next tap would paint with a tile nobody picked. A piece brings its own tiles.
   */
  private _disarmPaintingTool(): void {
    if (this._pieceInHand !== null || (this._activeTool !== 'pencil' && this._activeTool !== 'fill')) return
    this.activate_action('win.set-tool', GLib.Variant.new_string('select'))
  }

  /**
   * A tile was picked: the next tap has to paint it. Pencil and fill both do,
   * so only another tool gives way, as `win.set-terrain-brush` does it.
   */
  private _armPaintingTool(): void {
    if (this._activeTool === 'pencil' || this._activeTool === 'fill') return
    this.activate_action('win.set-tool', GLib.Variant.new_string('pencil'))
  }

  /** The chrome's own picks, which exist in both layouts. */
  private _wireEditorSignals(): void {
    this._editor.recentTiles.connect('brush-selected', (_r: unknown, key: string) => {
      const terrainId = terrainIdOfBrushKey(key)
      if (terrainId != null) {
        // The action owns the tool switch for a terrain: unlike a tile,
        // the fill tool paints one too and must not be taken away.
        this.activate_action('win.set-terrain-brush', GLib.Variant.new_string(terrainId))
        return
      }
      this._armPaintingTool()
      if (isPieceKey(key)) {
        this._armPiece(key)
        return
      }
      if (this._armBlock(key)) return
      const tileId = tileIdOfBrushKey(key)
      if (tileId != null) this._setActiveTile(tileId)
    })
    // The sheet at Half covers the bottom of the map, so anything the
    // camera is asked to centre has to be centred in what is LEFT of it.
    // The inset is host state, not an op — it must never reach a peer's
    // camera, whose sheet is at its own detent.
    this._editor.connect('detent-changed', () => {
      this._pushViewportInset()
      const isOpen = this._editor.sheetOpen
      if (isOpen && !this._wasSheetOpen) this._pages.brush.showFirstFound()
      this._wasSheetOpen = isOpen
      // The tips point at things the sheet lies over.
      this._holdTips()
    })
    // A round is this view's own. Any other pick was armed by the host's
    // flow controller, which is the only thing that knows where the
    // person came from and what they were about to answer.
    this._editor.connect('pick-cancelled', () => this.endPick())
    this._editor.connect('follow-stopped', () => this.emit('follow-stopped'))
    this._editor.firstSteps.connect('help-requested', () => this.emit('first-steps-help'))
    this._editor.firstSteps.connect('folded-changed', (_c, folded: boolean) => this.emit('first-steps-folded', folded))
    this._editor.connect('covered-areas-changed', () => {
      this._pushCoveredAreas()
      this._pushViewportInset()
    })
    this._editor.connect('sheet-page-changed', () => {
      if (this.inspectorCollapsed) this._leaveZonesFor(this._editor.sheetPage)
    })
    this._inspector.connect('notify::visible-page', () => {
      if (!this.inspectorCollapsed) this._leaveZonesFor(this._inspector.visiblePage)
    })
  }

  /**
   * Layers and Selected are about tiles and things, so going there ends zone
   * editing, and a search for tiles. A run swaps the pages by itself and gives them back: not that.
   */
  private _leaveZonesFor(page: string): void {
    if (this._playing || (page !== 'layers' && page !== 'selected')) return
    this._engine?.setActiveZone(null)
    this._pages.brush.closeFind()
  }

  /** The zone the tools draw, read off the engine: Pick, a delete and an armed tile change it too. */
  private get _activeZone(): ActiveZone | null {
    return this._engine?.getActiveZone() ?? null
  }

  /** Show the zones and the armed one as the engine and the map have them now. */
  refreshZones(): void {
    const zone = this._activeZone
    const brush = this._pages.brush
    if (zone) brush.mode = 'zones'
    else if (brush.mode === 'zones') brush.mode = 'tiles'
    brush.setZones(zoneRows(this._mapData?.zones ?? [], zone?.zoneId ?? null))
    this.syncZoneDialog()
    this._syncContextChip()
  }

  /** The Zones page with `zoneId` to draw, or with none chosen (`win.edit-zones`). */
  editZones(zoneId: string | null): void {
    // A named zone is there to be painted; without one only the Thing tool is in the way.
    if (zoneId || this._activeTool === 'object') {
      this.activate_action('win.set-tool', GLib.Variant.new_string('pencil'))
    }
    this._engine?.setActiveZone({ zoneId })
  }

  /** Bring the Zones page up with the keyboard on it (`Z`): no Tab leads there from the canvas. */
  openZones(): void {
    if (this._playing) return
    this.showSheetPage('brush')
    this.editZones(this._activeZone?.zoneId ?? null)
    this._pages.brush.focusZones()
  }

  /** Bring up the search for tiles (`win.find-tiles`). */
  openFind(): void {
    if (this._playing) return
    this.showSheetPage('brush')
    this._pages.brush.openFind()
  }

  private _selectBrushMode(mode: BrushMode): void {
    if (mode === 'zones') this.editZones(null)
    else this._engine?.setActiveZone(null)
  }

  private _chooseZone(zoneId: string): void {
    this.editZones(zoneId)
    // On a phone the sheet covers the map that is about to be painted.
    this._editor.collapseSheet()
  }

  private async _createZone(): Promise<void> {
    const name = await promptName(this, {
      heading: _('New zone'),
      body: _('What is this area called?'),
      placeholder: _('Forest'),
    })
    const zoneId = name ? this._engine?.addZone(name) : null
    if (zoneId) this._chooseZone(zoneId)
  }

  private _openZoneSettings(zoneId: string): void {
    const zone = this._mapData?.zones?.find((z) => z.id === zoneId)
    const project = this._refProject?.resource.data
    if (!zone || !project || this._zoneDialog) return
    const options = () => this.soundOptions?.() ?? {}
    const handle = presentZoneDialog(this, {
      name: zone.name,
      soundId: zone.music?.soundId ?? '',
      mood: zone.mood ?? '',
      moodMap: () => {
        const resource = this._refProject?.resource
        return resource && this._mapData ? { resource, mapId: this._mapData.id } : null
      },
      refOptions: {
        get sounds() {
          return options().sounds
        },
        previewSound: (id) => options().previewSound?.(id),
        stopSound: () => options().stopSound?.(),
        importSound: async (kind, path) => (await options().importSound?.(kind, path)) ?? null,
        recordSound: async (kind, anchor) => (await options().recordSound?.(kind, anchor)) ?? null,
      },
      soundOn: effectiveGameSystems(project).some((system) => system.id === 'audio'),
      onRename: (name) => this._engine?.editZone(zoneId, { name }),
      onMusic: (soundId) => {
        const volume = this._mapData?.zones?.find((z) => z.id === zoneId)?.music?.volume
        const music = soundId ? { soundId, ...(volume === undefined ? {} : { volume }) } : null
        this._engine?.editZone(zoneId, { music })
      },
      onMood: (mood) => {
        this._engine?.editZone(zoneId, { mood })
        if (mood) this.emit('zone-mood-chosen', mood)
      },
      onDelete: () => {
        const name = this._mapData?.zones?.find((z) => z.id === zoneId)?.name ?? zone.name
        if (this._engine?.removeZone(zoneId)) this.emit('zone-deleted', name)
      },
    })
    this._zoneDialog = { zoneId, ...handle }
    handle.dialog.connect('closed', () => {
      this._zoneDialog = null
    })
  }

  /** Run `then` once no zone dialog is open: a toast behind it cannot be tapped, and is gone before the dialog is. */
  afterZoneDialog(then: () => void): void {
    if (this._zoneDialog) this._zoneDialog.dialog.connect('closed', then)
    else then()
  }

  /** The open zone dialog follows its zone, the map's mood and the game systems, and goes with the zone. */
  syncZoneDialog(): void {
    const open = this._zoneDialog
    if (!open) return
    const zone = this._mapData?.zones?.find((z) => z.id === open.zoneId)
    if (zone) open.update({ name: zone.name, soundId: zone.music?.soundId ?? '', mood: zone.mood ?? '' })
    else open.gone()
  }

  /** After an undo or redo by hand: fix up the inspector and say what happened. `kept`: why nothing did. */
  showHistoryStep(direction: 'undo' | 'redo', step: HistoryStep, kept?: string): void {
    this.refreshSelectedPlacement()
    if (kept) this.sayKept(kept)
    else this._editor.showHistoryStep(direction, step)
  }

  /** Say why an undo or redo left something as it is. */
  sayKept(sentence: string): void {
    this._editor.sayKept(sentence)
  }

  /** The maps the name beside "‹" lists, in the order to show them. */
  setMaps(maps: readonly { id: string; name: string }[], currentId: string, resource: GameProjectResource): void {
    this._editor.setMaps(maps, currentId, resource)
  }

  /** The name of the open map's music, empty for none. */
  setMusicName(name: string): void {
    this._editor.setMusicName(name)
  }

  setMoodName(name: string): void {
    this._editor.setMoodName(name)
  }

  /** Show the current zoom in the transient bottom-centre readout. */
  setZoom(zoom: number): void {
    this._editor.setZoom(zoom)
  }

  /** What the sheet and the bar at the top hide of the map, for the camera. */
  private _pushViewportInset(): void {
    this._engine?.setViewportInset({ bottom: this._editor.bottomInset, top: this._editor.topInset })
  }

  /**
   * Inject a host-owned engine widget (typically the `Engine` from
   * `@pixelrpg/gjs`) into the scratchpad slot. Passing `null` clears
   * the slot.
   *
   * Also remembers the engine so inspector selections (tile, layer,
   * tool) can be forwarded into `Engine.setEditorState()`.
   *
   * The slot fires synchronously the moment the engine widget is
   * constructed — before its async Excalibur initialisation finishes.
   * Don't try to push session-state writes (`setActiveTile`,
   * `setActiveLayer`) from here: the gjs widget's forwarders no-op
   * while `_excalibur` is null, so the writes silently disappear.
   * The host orchestrator (`_hydrateSceneEditor`) is responsible for
   * ordering `ensureForMap` before `populateFromProject` so the
   * inspector's `_setActiveTile/_setActiveLayer` writes land on a
   * live engine.
   */
  setEngineWidget(widget: Gtk.Widget | null, engine?: Engine | null): void {
    this._editor.setEngine(widget)
    this._engine = engine ?? null
    this._editor.setMapCursor({
      mapCursor: (ask) => {
        const at = this._engine?.excalibur?.mapCursor(ask) ?? null
        if (at) this._editor.setCursorTile(at.x, at.y)
        return at
      },
      words: (at) => this._wordsAt(at),
    })
    this._pushCoveredAreas()
    this._pushViewportInset()
    this.refreshZones()
  }

  /** What a run shows keeps off the pills the editor draws over the canvas. */
  private _pushCoveredAreas(): void {
    this._engine?.setCoveredAreas(this._editor.coveredAreas)
  }

  /**
   * Reflect the `win.play` action's runtime state on the whole chrome,
   * not just the FAB: on phone the bar and the FAB give way to the run
   * and the context pill becomes Stop · Restart, because during a Live
   * Run the finger is the joystick rather than a brush. On wide the
   * editing pill goes with them and the canvas takes an accent frame —
   * the run is a Test run by the engine's markers (REDESIGN § 4.6,
   * `runtime-modes.md`).
   *
   * The inspector is this view's half of that, because the drawer
   * belongs to the shell and not to `SceneEditor`: it is hidden for the
   * run and put back exactly as the person left it. Remembered rather
   * than reopened unconditionally — `inner_split` is `pin-sidebar`, so
   * nothing else would ever reopen it, and nothing else would ever
   * close it either.
   */
  setPlaying(playing: boolean): void {
    this._editor.setPlaying(playing)
    if (playing) this._rounds.finish()
    // A restart re-enters with `playing` already true: keep what the
    // person had open before the FIRST run, not what the run left.
    if (playing === this._playing) return
    this._playing = playing
    this._dropFirstStepsMark()
    // The tips are about making the map.
    this._holdTips()
    this._inspector.memoryMode = playing
    this._editor.memoryMode = playing
    if (playing) {
      this._sheetBeforeRun = this._takenSheet
      this._inspectorBeforeRun = this.inspectorCollapsed ? this._inspectorBeforePhone : this.showInspector
      this._inspectorBeforePhone = false
      this.showInspector = false
      return
    }
    this._takenSheet = this._sheetBeforeRun
    this._pages.memory.clear()
    if (this.inspectorCollapsed) {
      this._inspectorBeforePhone = this._inspectorBeforeRun
      this.collapseSheet()
    } else {
      this.showInspector = this._inspectorBeforeRun
    }
    this._inspectorBeforeRun = false
  }

  /**
   * Hand the view the shared live-state service. The Game memory page is
   * redrawn from its snapshot every time it changes — the service fires
   * on flag events only, so there is no timer here and nothing is
   * subscribed outside a run.
   */
  setLiveState(service: LiveStateService): void {
    this._liveOff?.()
    this._liveState = service
    this._pages.memory.onWrite = (flag, value, thing) => this.flagWriter?.(flag, value, thing)
    this._pages.memory.onBag = (p, item, qty) => this.bagWriter?.(p, item, qty)
    this._pages.memory.onGold = (p, amount) => this.goldWriter?.(p, amount)
    this._pages.memory.onEquip = (p, slot, item) => this.equipWriter?.(p, slot, item)
    this._pages.memory.onSave = (slotId) => this.saveWriter?.(slotId)
    this._pages.memory.onLoad = (slotId) => this.saveLoader?.(slotId)
    this._pages.memory.onProbe = (on) => {
      this._pages.memory.setProbe(on, this.probeSwitch?.(on) ?? null)
    }
    this._liveOff = service.onChanged((live) => {
      this._pages.selected.setRuntimeStates(live?.placementStates ?? null)
      this._renderMemory()
    })
  }

  /** Everybody's name, by definition id, from all maps: whom the hero talked to may be on another one. */
  private _peopleNames(): Map<string, string> {
    const maps = [...(this._refProject?.resource.maps.values() ?? [])]
    const inline = maps.flatMap(({ mapData }) => mapData?.objectPlacements ?? []).flatMap(({ inline }) => inline ?? [])
    return new Map([...inline, ...this._entityLibrary].map(({ id, name }) => [id, name]))
  }

  private _renderMemory(): void {
    const live = this._liveState?.snapshot
    if (!live) return
    const project = this._refProject?.resource.data
    const mapData = this._mapData
    const placements = (mapData?.objectPlacements ?? []).map((p) => ({
      id: p.id,
      defId: p.defId,
      name: resolvePlacementDefinition(p, this._entityLibrary)?.name ?? _('Thing'),
      tileX: p.tileX,
      tileY: p.tileY,
    }))
    const usages = project && mapData ? findFlagUsages(project, [mapData]) : new Map()
    this._pages.memory.setSections(memorySections(project?.flags ?? [], placements, usages, live))
    this._pages.memory.setSaves(live.saves ? memorySaveSlots(live.saves) : null)
    const language = project?.languages?.default ?? 'en'
    this._pages.memory.setPlayers(
      memoryPlayers(
        project?.items ?? [],
        {
          players: live.players ?? {},
          bags: live.bags ?? {},
          gold: live.gold ?? {},
          localPlayerId: live.localPlayerId ?? LOCAL_PLAYER_ID,
        },
        this.playLocale?.() ?? language,
        language,
        this._peopleNames(),
      ),
    )
  }

  /**
   * Mirror an engine-side layer-flag change (the `LAYER_FLAG_CHANGED`
   * event — fired for local toggles, undo/redo AND inbound peer ops)
   * into this view's `_layers` cache + the Layers page's eye/padlock
   * row state. The tab write is re-emit-free, so a mirrored change
   * never dispatches a second command. This is the single owner of
   * the cache update — the toggle handlers themselves don't write it
   * (anti-parallel-state: one mutating path).
   */
  setLayerFlag(layerId: string, flag: 'visible' | 'locked', value: boolean): void {
    const idx = this._layers.findIndex((l) => l.id === layerId)
    if (idx >= 0) this._layers[idx] = { ...this._layers[idx], [flag]: value }
    this._pages.layers.setLayerState(layerId, flag, value)
  }

  /** Push the live participant roster (AI + peers) to the context pill's chip. */
  setCollaborators(participants: CollaboratorEntry[]): void {
    this._editor.rosterChip.setParticipants(participants)
  }

  /** Reflect the user pause state on the roster chip's AI control. */
  setAssistantPaused(paused: boolean): void {
    this._editor.rosterChip.paused = paused
  }

  /** The chip is the context pill's, not a header child — always present. */
  hasRosterChip(): boolean {
    return true
  }

  /**
   * `inspector-collapsed` is set only <768sp — the tablet breakpoint
   * collapses just the library — so it is the phone signal. The editor's
   * whole chrome switch hangs off it.
   */
  protected _onInspectorCollapsedChanged(collapsed: boolean): void {
    // Read before the pages move: re-parenting a focused widget drops the focus.
    if (collapsed) {
      const focus = this.get_root()?.get_focus() ?? null
      this._focusBeforePhone = focus?.is_ancestor(this._inspector) ? focus : null
      this._inspectorBeforePhone = this.showInspector
    }
    this._editor.setLayout(collapsed ? 'phone' : 'wide')
    // Re-parent, don't rebuild: `EditorPages` is the single set of page
    // widgets, so the layer list, the palette and the selection survive
    // the crossing with their state intact.
    this._pages.host(collapsed ? this._editor.pageSlots : this._inspector.pageSlots)
    // Shrinking a window with the drawer open leaves the property true
    // on a width that has no drawer, and the next reveal would then be a
    // no-op set. Shut it on the way in, not at the reveal.
    if (collapsed) {
      this.showInspector = false
      return
    }
    this.showInspector = this._inspectorBeforePhone
    const focus = this._focusBeforePhone
    this._focusBeforePhone = null
    if (!focus) return
    // The drawer's children are not mapped yet, and an unmapped widget refuses the focus.
    const mapped = focus.connect('map', () => {
      focus.disconnect(mapped)
      focus.grab_focus()
    })
  }

  /** Give the keyboard to the side panel (the sheet on a phone), opening it. */
  focusSidePanel(): void {
    this.showInspector = true
    // Once it is up: a panel that is still hidden cannot take the focus.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      if (this.inspectorCollapsed) this._editor.focusSheet()
      else this._inspector.child_focus(Gtk.DirectionType.TAB_FORWARD)
      return GLib.SOURCE_REMOVE
    })
  }

  /**
   * On phone the editor has no inspector drawer — the three pages live
   * in the bottom sheet (`_onInspectorCollapsedChanged` hosts them
   * there), so the drawer would slide out empty. Every "reveal the
   * inspector" caller — `win.toggle-inspector`, `win.select-placement`,
   * `win.focus-placement` — therefore lands on the sheet instead, and
   * the property snaps back to `false` so the window's bidirectional
   * binding and the pill's toggle stay honest about a drawer that is
   * not open.
   */
  protected _onShowInspectorChanged(showInspector: boolean): void {
    if (!showInspector || !this.inspectorCollapsed) return
    this.showInspector = false
    this._editor.openSheet()
  }

  /**
   * Reveal the inspector BECAUSE something was selected on the canvas —
   * which on phone means not revealing it at all. REDESIGN § 5.4 is
   * explicit that a tap on a placement keeps the map visible and answers
   * in the bottom bar's second row (the name plus Edit · Copy · Move ·
   * Delete); a sheet sliding up over the thing just tapped would hide
   * the one piece of context the move verbs need. "Edit" is the opt-in,
   * and it goes through {@link showSheetPage} like every other page
   * request.
   *
   * On wide layouts the drawer still auto-opens, per the project-wide
   * policy in `docs/concepts/responsive-chrome.md`. At every width the
   * page is the thing's, so no drawer shows the brush beside it.
   */
  revealForSelection(): void {
    if (this._shownPage !== 'selected') {
      this._pageBeforeThing = this._shownPage
      this._setPage('selected')
    }
    if (!this.inspectorCollapsed) this.showInspector = true
  }

  /** The person goes on to paint: back to the page the chosen thing took the place of. */
  private _leaveThingPage(): void {
    const before = this._pageBeforeThing
    this._pageBeforeThing = null
    if (before && this._shownPage === 'selected') this._setPage(before)
  }

  private get _shownPage(): string {
    return this.inspectorCollapsed ? this._editor.sheetPage : this._inspector.visiblePage
  }

  private _setPage(name: string): void {
    this._inspector.visiblePage = name
    this._editor.sheetPage = name
  }

  /** Push the tier down so the caption, the Play menu and "⋯" follow it. */
  protected _onFullViewChanged(fullView: boolean): void {
    this._editor.fullView = fullView
    // The Selected page's component editor hides its advanced specs in
    // Simple view, so the tier has to reach it too.
    this._pages.selected.fullView = fullView
    // The Layers page moves its "Add a layer" rows with the tier: per
    // section in Full view, once at the bottom in Simple view.
    this._pages.layers.fullView = fullView
  }

  /**
   * Forward the active editor tool to the tool chooser so its toggle
   * checks, and to the badge. The host calls this from the `win.set-tool`
   * action's change-state handler, which stays the only writer of engine
   * state — the chooser never checks itself on a click.
   *
   * The badge is tool-dependent in two ways: its corner disc carries the
   * tool's own icon, and its picture shows what that tool consumes — the
   * armed object under the Object tool, the active tile otherwise, a
   * checkerboard under Erase (which lays nothing) and a ghosted tile
   * under Select (which lays nothing either).
   */
  setActiveTool(tool: EditorTool): void {
    this._editor.toolGroup.setActiveTool(tool)
    if (this._activeTool === tool) return
    this._activeTool = tool
    this._followTool()
    if (tool !== 'select') this._leaveThingPage()
    this._syncContextChip()
    // The panel shows what the tool takes from it. Zones have a page of their own, for any tool but this one.
    const brush = this._pages.brush
    if (tool === 'object') brush.mode = 'things'
    else if (brush.mode === 'things' && (tool === 'pencil' || tool === 'fill')) brush.mode = 'tiles'
  }

  /** The Thing tool is taken and no thing is chosen: a tap can place nothing. */
  get lacksThing(): boolean {
    return !this._playing && this._activeTool === 'object' && this._armedObjectId === null
  }

  /** Bring up the things to choose from. */
  offerThings(): void {
    this._pages.brush.mode = 'things'
    this.showSheetPage('brush')
  }

  /**
   * Mirror the armed object brush (from `win.set-object-brush`) into
   * the Brush page's Things grid + the context chip (when the Object
   * tool is active). `null` clears.
   *
   * On a phone the sheet goes down for a thing that is about to be placed,
   * or it lies on the map to tap; also for the thing that was armed already,
   * since "Place on map" comes back to a sheet left as high as it was.
   * Answers whether that is so, for the host to say what to do next.
   */
  setArmedObjectBrush(defId: string | null): boolean {
    const placing = defId !== null && this.inspectorCollapsed && !this._playing
    if (placing) this._editor.collapseSheet()
    this._armObjectBrush(defId)
    return placing
  }

  private _armObjectBrush(defId: string | null): void {
    if (this._armedObjectId === defId) return
    this._armedObjectId = defId
    this._pages.brush.selectObjectBrush(defId)
    if (this._activeTool === 'object') this._syncContextChip()
    else this._syncMapAsk()
  }

  /**
   * Arm the terrain brush `terrainId` of the loaded tileset (from
   * `win.set-terrain-brush`), or disarm on `null`.
   *
   * An id the loaded sheet has no terrain for is ignored rather than
   * treated as "clear": a driver that names a brush of another tileset
   * has made a mistake, and silently emptying the brush would hide it.
   * Returns whether the brush was armed.
   */
  selectTerrainBrush(terrainId: string | null): boolean {
    return this._setActiveTerrain(terrainId)
  }

  /**
   * Sync the Selected page with a canvas-driven selection
   * (`PLACEMENT_SELECTED` event from the engine's select tool). Passing
   * `null` empties the page — matches what happens when the user clicks
   * empty tile space with the select tool active. The canvas-side
   * selection ring lives on the session-singleton's
   * `SelectedPlacementsComponent`, mutated inside
   * `TileEditorSystem.applySelect`, so it doesn't need to be re-applied
   * here.
   */
  highlightPlacement(placementId: string | null): void {
    if (placementId === null && this._activeTool !== 'select') this._leaveThingPage()
    this._syncSelectedObjectProps(placementId)
  }

  /**
   * Open the placement context menu at a canvas position (widget-local
   * pixels) — the long-press half of the selection above, which has
   * already run by the time this is called.
   */
  showPlacementMenu(screenX: number, screenY: number): void {
    this._editor.showPlacementMenu(screenX, screenY)
  }

  /** Confirm a pick at the brush badge — see `BrushBadge.pop`. */
  popBrushBadge(): void {
    this._editor.brushBadge.pop()
  }

  /**
   * Duplicate the selected placement onto a neighbouring tile and move
   * the selection to the copy — the "Copy" entry of the long-press
   * placement menu (REDESIGN § 9 step 1.4).
   *
   * Selecting the copy rather than leaving the original selected is what
   * makes a repeated Copy lay down a row: the next one duplicates the
   * one just made.
   */
  copySelectedPlacement(): void {
    const placementId = this._selectedPlacementId()
    if (placementId) this._duplicatePlacement(placementId)
  }

  /** Remove the selected placement — the menu's "Delete" entry and the key. `false` when nothing went. */
  deleteSelectedPlacement(): boolean {
    const placementId = this._selectedPlacementId()
    return placementId !== null && this._removePlacement(placementId)
  }

  /**
   * Ask where the selected door leads — `win.door-target` and the
   * canvas menu's "Goes to…".
   *
   * It emits the same signal the Selected page's row does instead of
   * calling the host directly, so all three affordances arrive at the
   * flow by one road. Silent with nothing (or more than one thing)
   * selected, like the other four placement verbs.
   */
  requestDoorTargetForSelection(): void {
    const placementId = this._selectedPlacementId()
    if (placementId) this.emit('door-target-requested', placementId)
  }

  /** Draw the round of the selected person or enemy — `win.draw-round`. */
  drawRoundForSelection(): void {
    const placementId = this._selectedPlacementId()
    if (placementId) this._drawRound(placementId)
  }

  private _drawRound(placementId: string): void {
    // One question at a time: the tap already belongs to a door.
    if (!this._editor.picking) this._rounds.start(placementId)
  }

  /** A tap set a stop of a round or took one away. */
  roundStopTapped(placementId: string): void {
    this._rounds.stopTapped(placementId)
  }

  /** Whether the next tap on the map answers a question instead of using the tool. */
  get isPicking(): boolean {
    return this._editor.picking
  }

  /** What the pick banner's button does: a drawing is done, a question is withdrawn. */
  endPick(): void {
    if (this._rounds.isDrawing) this._rounds.finish()
    else this.emit('pick-cancelled')
  }

  /** Leaving the map ends the drawing; the stops are on the map already. */
  finishRound(): void {
    this._rounds.finish()
  }

  /**
   * The single selected placement, or `null` when nothing (or more than
   * one thing) is selected — the menu entries act on one object, and
   * acting on "the first of several" would be a guess.
   */
  private _selectedPlacementId(): string | null {
    const selected = this._engine?.excalibur?.getSelectedPlacements() ?? []
    return selected.length === 1 ? selected[0] : null
  }

  /** What lies on a place of the map, as a screen reader says it: tile and thing, and the zone while zones are drawn. */
  private _wordsAt({ x, y }: { x: number; y: number }): string {
    const { tile, thing } = this._engine?.excalibur?.whatLiesAt(x, y) ?? {}
    const set = tile && this._refProject?.resource.spriteSets.get(tile.spriteSetId)
    const tags = set?.data && searchedPictures(set).sprites.find(({ id }) => id === tile?.spriteId)?.tags
    const zone = this._pages.brush.mode === 'zones' && this._mapData ? zoneAt(this._mapData, x, y) : null
    const words = [tile && (firstWord(tags) ?? _('Tile')), thing && this.placementName(thing.id), zone?.name]
    return words.filter(Boolean).join(', ') || _('Empty')
  }

  /** What a thing on the open map is called; `null` when it is gone. */
  placementName(placementId: string): string | null {
    return this._definitionOf(placementId)?.name ?? null
  }

  /** Delete one thing of the open map, with the way back. */
  deletePlacement(placementId: string): void {
    this._removePlacement(placementId)
  }

  private _removePlacement(placementId: string): boolean {
    const name = this.placementName(placementId) ?? ''
    if (!this._engine?.excalibur?.removeObject(placementId)) return false
    this.emit('thing-deleted', name)
    return true
  }

  /** Push the selected placement into the Selected page (`null` shows its empty state). */
  private _syncSelectedObjectProps(placementId: string | null): void {
    const desc = placementId ? this._placementDescriptor(placementId) : null
    this._pages.selected.setPlacement(desc)
    // The phone bar's second row names the selection and offers its
    // verbs; with nothing selected it goes back to the recent tiles.
    // A door also gets the canvas menu's "Goes to…" entry, which is the
    // same test the Selected page's row uses — a teleport component.
    this._editor.setPlacementSelected(desc?.definition.name ?? null, desc?.doorTarget != null)
    this._rounds.selectionShown(desc ? placementId : null)
  }

  /** What a placement of the open map is, its own overrides included. */
  private _definitionOf(placementId: string): EntityDefinition | null {
    const placement = this._mapData?.objectPlacements?.find((p) => p.id === placementId)
    return placement ? resolvePlacementDefinition(placement, this._entityLibrary) : null
  }

  private _roundSummary(placementId: string, definition: EntityDefinition): string | null {
    return roundSummaryFor(definition, () => this._engine?.excalibur?.missedStopCount(placementId) ?? 0)
  }

  /**
   * Describe one placement for the Selected page, reading the LIVE map
   * data — so a placement created, moved or edited a moment ago reads
   * correctly without a re-populate. `null` when the id is unknown or
   * its definition doesn't resolve (a `defId` pointing at a deleted
   * library entry): there is nothing honest to show.
   */
  private _placementDescriptor(placementId: string): SelectedPlacementDescriptor | null {
    const placement = this._mapData?.objectPlacements?.find((p) => p.id === placementId)
    if (!placement) return null
    const definition = resolvePlacementDefinition(placement, this._entityLibrary)
    const base = basePlacementDefinition(placement, this._entityLibrary)
    if (!definition || !base) return null
    return {
      placementId,
      defId: placement.defId ?? null,
      // What kind of thing this is: the library entry it instantiates,
      // or — for a placement carrying its own definition — a word for
      // "this one is not in the library".
      kind: placement.defId ? base.name : _('Thing only on this map'),
      tileX: placement.tileX,
      tileY: placement.tileY,
      layerName: this._layers.find((l) => l.id === placement.layerId)?.name ?? placement.layerId,
      paintable: paintableFor(definition, this._objectSheets),
      definition,
      baseComponentTypes: base.components.map((c) => c.type),
      // Read from the RESOLVED definition, not the base: a door's target
      // is the one field a placement almost always overrides.
      doorTarget: doorSummaryFor(definition, this._mapNames),
      round: this._roundSummary(placementId, definition),
    }
  }

  /**
   * An edit from the Selected page: diff the definition the user now
   * sees against the base it instantiates, and keep only the
   * differences as this placement's overrides. An edit set back to the
   * library's value therefore stops overriding at all, instead of
   * leaving a copy of the library in the map file.
   *
   * `placementId` comes from the page so a late emit from a placement
   * that is no longer selected cannot write onto the current one.
   *
   * Returns whether the edit landed, which the Selected page ignores —
   * but {@link pointDoorAt} reports, because a door the person was
   * asked two questions about must not fail silently.
   */
  private _applyPlacementEdit(placementId: string, entityJson: string, fromPage = false): boolean {
    const placement = this._mapData?.objectPlacements?.find((p) => p.id === placementId)
    if (!placement) return false
    const base = basePlacementDefinition(placement, this._entityLibrary)
    if (!base) return false
    let sent: EntityDefinition
    try {
      sent = JSON.parse(entityJson) as EntityDefinition
    } catch {
      return false
    }
    const project = this._refProject?.resource.data
    const before = resolvePlacementDefinition(placement, this._entityLibrary)
    const packs = loadStarterPacks().map(({ pack }) => pack)
    const edited = before && project ? withChosenItemPicture(before, sent, { project, packs }) : sent
    const names = before && { before, base, own: placement.overrides }
    const overrides = placementOverridesFrom(base, names ? namedOnMap(edited, names, textLanguages(project)) : edited)
    const own = placement.inline ?? placement.overrides
    const ownName = own?.name ? nameText(own, textLanguages(project)) : null
    if (!this._engine?.excalibur?.setPlacementOverrides(placementId, overrides)) return false
    // The page shows the name and the kind; a committed rename has to
    // reach them, and the engine has already mutated the live map data.
    // An edit typed into the page must not rebuild the page: the rows
    // that produced it would lose focus after every keystroke.
    // Unless it changed the picture too, which the page does not know yet.
    if (fromPage && edited === sent) {
      const desc = this._placementDescriptor(placementId)
      this._editor.setPlacementSelected(desc?.definition.name ?? null, desc?.doorTarget != null)
      this._pages.selected.setPaintable(desc?.paintable ?? null)
      this._pages.selected.setRound(desc?.round ?? null)
      this._rounds.thingsChanged()
    } else {
      this._syncSelectedObjectProps(placementId)
    }
    const mapId = this._mapData?.id
    if (before && mapId && edited.name !== before.name) {
      this.onRenamed?.({ holder: { kind: 'placement', mapId, id: placementId }, own: ownName, before: before.name })
    }
    return true
  }

  /**
   * What the door-target flow needs to know about the door behind
   * `placementId`, or `null` when that placement is not a door.
   *
   * Read off the LIVE map data and handed over as a plain object: the
   * flow's trip through the target map replaces `this._mapData`, so a
   * flow that held the id instead of the facts would come back and read
   * a different map's placements.
   */
  doorAt(placementId: string): DoorInfo | null {
    const placement = this._mapData?.objectPlacements?.find((p) => p.id === placementId)
    if (!placement) return null
    const definition = resolvePlacementDefinition(placement, this._entityLibrary)
    if (!definition) return null
    const teleport = readDoorTeleport(definition.components)
    if (!teleport) return null
    const tile = { x: placement.tileX, y: placement.tileY }
    return { tile, definition, teleport, libraryId: placement.defId ?? null }
  }

  /** The ready-made room for a door of the open map; `null` where the ready-made houses are not offered. */
  roomFor({ tile, definition }: DoorInfo): PicturedRoom | null {
    const map = this._mapData && this._refProject?.resource.maps.get(this._mapData.id)
    return map ? this._readyMade.roomFor(map, tile, definition) : null
  }

  /**
   * Point a door at `tile` on `targetMapId` — the write that ends the
   * "Goes to" flow (REDESIGN § 6.2).
   *
   * It goes through the same overrides diff as a hand edit of the
   * Selected page's definition sheet, so re-pointing a door back at
   * what the library says stops overriding instead of leaving a copy of
   * the library in the map file.
   */
  pointDoorAt(placementId: string, targetMapId: string, tile: Tile, facing?: DoorFacing): boolean {
    const door = this.doorAt(placementId)
    if (!door) return false
    const edited: EntityDefinition = {
      ...door.definition,
      components: withDoorTargetComponents(
        door.definition.components,
        withDoorTarget({ ...door.teleport, facing: door.teleport.facing ?? facing }, targetMapId, tile),
      ) as EntityDefinition['components'],
    }
    return this._applyPlacementEdit(placementId, JSON.stringify(edited))
  }

  /**
   * Store what was shown on a map in the action at `place` of a thing's list:
   * the same overrides diff as a hand edit of that list, and one undo step.
   */
  answerAction(placementId: string, place: ActionPlace, answer: MapAnswer): boolean {
    const definition = this._definitionOf(placementId)
    const edited = definition && withEntityMapAnswer(definition, place, answer)
    return !!edited && this._applyPlacementEdit(placementId, JSON.stringify(edited))
  }

  /** The sheet of the phone as it was before a question on the map covered it up. */
  reopenSheet(): void {
    this._editor.reopenSheet()
  }

  /** Bring the *Selected* page up with the action at `place` of the thing it shows open. */
  revealAction(place: ActionPlace, then: () => void): void {
    this.showSheetPage('selected')
    this.reopenSheet()
    this._pages.selected.revealAction(place, then)
  }

  /**
   * Take a door's destination away — the atlas popover's *Remove*
   * (REDESIGN § 6.2).
   *
   * Same overrides diff as {@link pointDoorAt}, so a door whose target
   * only ever came from the entity library stops overriding instead of
   * gaining an override that says "no target". What stays is a door
   * that goes nowhere: the placement, its sprite and its collider are
   * untouched, which is the state the atlas draws as a red stub.
   */
  clearDoorTargetAt(placementId: string): boolean {
    const door = this.doorAt(placementId)
    if (!door) return false
    const edited: EntityDefinition = {
      ...door.definition,
      components: withDoorTargetComponents(
        door.definition.components,
        withoutDoorTarget(door.teleport),
      ) as EntityDefinition['components'],
    }
    return this._applyPlacementEdit(placementId, JSON.stringify(edited))
  }

  /**
   * Stamp a placement carrying its own definition on `tile` of the
   * active map — the optional door back.
   *
   * No layer is named, so it lands on the active one, exactly where a
   * hand-placed Thing would. A locked active layer therefore refuses
   * it, which the flow reports rather than works around. Returns the
   * command that placed it, or `null`.
   */
  placeInlineObject(definition: EntityDefinition, tile: Tile): PlaceObjectCommand | null {
    const engine = this._engine?.excalibur
    const step = engine?.placeInlineObjectAt(definition, null, tile.x, tile.y) ? engine.nextStep('undo') : null
    return step instanceof PlaceObjectCommand ? step : null
  }

  /**
   * Take the editing chrome away down to the pick banner, or put it
   * back — the map is being shown for one question only (§ 6.2).
   */
  setPicking(question: ActionMapQuestion['kind'] | null): void {
    this._rounds.finish()
    this._editor.setPicking(question)
    this._question = question
    this._syncMapAsk()
    this._pushViewportInset()
    this._moveBackFromWay?.()
    this._moveBackFromWay = null
    const walker = question === 'way' ? this._engine?.excalibur?.getPendingWalker() : null
    if (walker) this._moveBackFromWay = this._engine?.uncoverPlacement(walker) ?? null
  }

  /** Say in the banner what the next tap does to the way that is being drawn. */
  showWay(who: string | null, did: WayTap | null): void {
    this._editor.setWay({
      who,
      needsStart: !this._engine?.excalibur?.hasWayStart(),
      problem: did === 'no-way' || did === 'too-far' ? did : null,
    })
  }

  /**
   * Name whose camera this is, or `null` for the person's own — the
   * banner over the canvas while Follow is on (REDESIGN § 4.7).
   */
  setFollowing(name: string | null): void {
    this._editor.setFollowing(name)
  }

  /**
   * Duplicate the selected placement from the Selected page's
   * Duplicate row — same path as the long-press menu's "Copy", so both
   * leave the copy selected and the page showing it.
   */
  private _duplicatePlacement(placementId: string): void {
    const copyId = this._engine?.excalibur?.duplicatePlacement(placementId)
    if (!copyId) return
    this._engine?.setSelectedPlacements([copyId])
    this._syncSelectedObjectProps(copyId)
  }

  /**
   * Arm the one-shot tap-to-move: the next tap with the select tool
   * moves this placement to the tapped tile instead of selecting what
   * is there. The engine holds the armed state (a session component) and
   * the system only ASKS for the move — `engine-controller` answers with
   * `Engine.movePlacement`, so the layer guard runs in one place.
   */
  armPlacementMove(): void {
    const placementId = this._selectedPlacementId()
    if (placementId) this._engine?.excalibur?.armPlacementMove(placementId)
  }

  /**
   * A placement the engine moved (the tap that consumed the arming, or
   * an undo/redo of one). Refresh the page's position row.
   */
  placementMoved(placementId: string): void {
    this._syncSelectedObjectProps(placementId)
  }

  /** The selection emptied without this view asking: empty the Selected page and the phone bar too. */
  dropEmptiedSelection(): void {
    // Something else may have been selected since the engine said so.
    if (this.hasSelection()) return
    const shown = this._pages.selected.placement
    if (shown && !this._mapData?.objectPlacements?.some(({ id }) => id === shown.placementId)) {
      sayIfGone(this._pages.selected, this._pages.selected.nameNow, this._touchedByPeer === shown.placementId)
    }
    this._syncSelectedObjectProps(null)
  }

  /** The thing somebody else changed last, if nobody here changed one since. */
  private _touchedByPeer: string | null = null

  thingTouched(placementId: string, byPeer: boolean): void {
    this._touchedByPeer = byPeer ? placementId : null
  }

  /** Somebody else moved or changed a thing: the Selected page follows. */
  followPeerEdit(placementId: string): void {
    if (this._selectedPlacementId() === placementId) this._syncSelectedObjectProps(placementId)
  }

  /** Show the selected placement as an undo or redo left it. */
  refreshSelectedPlacement(): void {
    const id = this._engine?.excalibur?.getSelectedPlacements()[0]
    if (id) this._syncSelectedObjectProps(id)
  }

  /** Whether the phone sheet is expanded over the canvas — back step 2. */
  get sheetOpen(): boolean {
    return this._editor.sheetOpen
  }

  /** Collapse the phone sheet to its peek bar; `false` if it was already there. */
  collapseSheet(): boolean {
    return this._editor.collapseSheet()
  }

  /**
   * Whether anything is selected on the map — back step 3. Unlike
   * {@link _selectedPlacementId} this counts a multi-selection too: back
   * clears whatever is highlighted, however much of it there is.
   */
  hasSelection(): boolean {
    return (this._engine?.excalibur?.getSelectedPlacements() ?? []).length > 0
  }

  /**
   * Drop the selection and take the highlight out of every surface that
   * shows it. Selection is awareness state (`SelectedPlacementsComponent`
   * over `SessionState`), not map data, so there is nothing to undo and
   * no `Command` to register.
   */
  clearSelection(): boolean {
    if (!this.hasSelection()) return false
    this._engine?.setSelectedPlacements([])
    this._syncSelectedObjectProps(null)
    return true
  }

  /**
   * Make the open map ready to paint at once: the Paint tool armed and a
   * brush tile that stands out from the floor. A hook for first-run coach
   * marks to attach to.
   */
  armPaint(brushTileId: number): void {
    this.activate_action('win.set-tool', GLib.Variant.new_string('pencil'))
    if (this._tiles.some((tile) => tile.id === brushTileId)) this._setActiveTile(brushTileId)
  }

  private _coachMarks: CoachMarks | null = null

  /**
   * Show the first-run tips for a game that has just opened: tap the map,
   * pick a brush, press Play. One at a time, never blocking input; see
   * {@link CoachMarks}.
   */
  startCoachMarks(store: CoachStore): void {
    this._marks(store).start()
  }

  private _underDialog = false

  /** A dialog lies over the map: a tip would lie on top of it. What "Show me" pointed at is asked for again. */
  setUnderDialog(under: boolean): void {
    this._underDialog = under
    if (under) this._dropFirstStepsMark()
    this._holdTips()
  }

  private _holdTips(): void {
    this._coachMarks?.hold(this._editor.sheetOpen || this._underDialog || this._playing)
  }

  /** One set of marks for the tips and for "Show me", so there is never more than one up. */
  private _marks(store: CoachStore): CoachMarks {
    const editor = this._editor
    this._coachMarks ??= new CoachMarks(
      this._editor,
      [
        {
          id: 'paint',
          get text() {
            return forInput(editor, { mouse: _('Click the map to paint'), finger: _('Tap the map to paint') })
          },
          target: () => this._editor.canvasHolder,
          position: () => Gtk.PositionType.TOP,
          centre: true,
        },
        {
          id: 'brush',
          text: _('Pick your brush here'),
          target: () => this._editor.brushBadge,
          // On a phone above the bar: beside the badge are the tools.
          position: () => (this._editor.layout === 'phone' ? Gtk.PositionType.TOP : Gtk.PositionType.BOTTOM),
          makeRoom: (bubblePx) => this._editor.liftPlay(bubblePx),
        },
        {
          id: 'play',
          text: _('Press Play to try your game'),
          target: () => this._editor.floatingPlay,
          // On a phone Undo is beside Play.
          position: () => (this._editor.layout === 'phone' ? Gtk.PositionType.TOP : Gtk.PositionType.LEFT),
        },
      ],
      store,
      () => this._editor.floatingPlay,
    )
    this._holdTips()
    return this._coachMarks
  }

  /** The first-steps card as it should be now; `null` when there is nothing to do here. */
  setFirstStep(step: OpenStep | null): void {
    const task = step && { ...step, task: _(FIRST_STEP_TASKS[step.id]) }
    if (this._editor.firstSteps.task?.number !== step?.number) this._dropFirstStepsMark()
    this._editor.setFirstStepsTask(task)
  }

  /** `win.first-steps`: the keyboard on the card. */
  focusFirstSteps(): void {
    this._editor.collapseSheet()
    this._editor.firstSteps.focusButton()
  }

  /** "Show me": point at the next thing to press for `step`; pressed again, put it away. */
  helpWithStep(step: OpenStep, about: { signId: string | null; emptyChestId: string | null }, store: CoachStore): void {
    if (this.coachMarkId === FIRST_STEPS_MARK) {
      this._dropFirstStepsMark()
      return
    }
    const chests = new Set(this._entityLibrary.filter(isChest).map(({ id }) => id))
    const help = firstStepsHelp(step.id, {
      editor: this._editor,
      inspector: this._inspector,
      tool: this._activeTool,
      selectedId: this._selectedPlacementId(),
      signId: about.signId,
      emptyChestId: about.emptyChestId,
      holdsChest: this._activeTool === 'object' && chests.has(this._armedObjectId ?? ''),
      hasChest: chests.size > 0,
    })
    if (!help) return
    if (help.lookAt) this._engine?.goToPlacement(help.lookAt)
    this._marks(store).point(help.mark)
  }

  private _dropFirstStepsMark(): void {
    if (this.coachMarkId === FIRST_STEPS_MARK) this._coachMarks?.stop()
  }

  /** Id of the tip on screen, or `null` (Control status). */
  get coachMarkId(): string | null {
    return this._coachMarks?.visibleId ?? null
  }

  /** Dismiss the tip on screen and show the next (`win.dismiss-coach-mark`). */
  dismissCoachMark(): void {
    this._coachMarks?.dismiss()
  }

  /** Centre the camera on the open map and fit it to the view. */
  frameMap(): void {
    this._engine?.frameMap()
  }

  /**
   * Lead somebody to a thing of the open map: it is chosen like after a tap on
   * it, its page is the one shown, and it is marked. On a phone the page stays
   * down, or it would lie over the thing (REDESIGN § 5.4).
   */
  arriveAt(placementId: string): void {
    // Before the page changes: the focus would go from a tile to the name of the thing.
    this._engine?.grab_focus()
    this._engine?.setSelectedPlacements([placementId])
    this._syncSelectedObjectProps(placementId)
    // It may be scrolled down from the thing before.
    this._pages.selected.showTop()
    this.revealForSelection()
    this._engine?.goToPlacement(placementId)
  }

  /**
   * Show one of the three pages (`brush` / `layers` / `selected`) and
   * bring its container up: the bottom sheet on phone, the inspector
   * drawer when wide. Backs `win.sheet-page`, so tooling (the MCP
   * bridge) can reach the Things palette or the layer list, which are
   * otherwise click-only.
   *
   * Both stacks get the page, not just the visible one: the pages move
   * between the two containers on every breakpoint crossing, and a
   * stack left on its old page would show the wrong one after the move.
   *
   * Revealing is one statement at both widths: on phone
   * `_onShowInspectorChanged` turns it into the sheet.
   */
  showSheetPage(name: string): void {
    this._setPage(name)
    this.showInspector = true
  }

  /** Header title + the floating chips. */
  setScene(scene: SampleScene): void {
    this.sceneName = scene.name
    this._editor.mapName = scene.name
    this._editor.setZoom(1)
    // The caption stays empty until the first pointer-move arrives over
    // the canvas — see `setCursorTile`. Writing `0, 0` here would stick
    // a misleading readout on it before the user has moved the mouse.
    this._editor.setCursorTile(null, null)
  }

  /**
   * Rename the room the chrome claims to be showing, without touching
   * the view state around it.
   *
   * {@link setScene} is the wrong call for a mid-run teleport: it
   * resets the zoom readout to 100%, and a teleport carries the run's
   * own zoom across, so the OSD would start describing a zoom nobody is
   * looking at.
   */
  followScene(scene: SampleScene): void {
    this.sceneName = scene.name
    this._editor.mapName = scene.name
    this._editor.setCursorTile(null, null)
  }

  /**
   * Push the tile under the pointer to the floating-zoom OSD's coord
   * label. Pass `null, null` to clear the readout (pointer left the
   * canvas / map switched). The OSD widget itself dedupes consecutive
   * identical values — this is just the forwarder.
   */
  setCursorTile(tileX: number | null, tileY: number | null): void {
    this._editor.setCursorTile(tileX, tileY)
  }

  private _wasSheetOpen = false

  /** The map whose lists the pages show. */
  private _shownSceneId: string | null = null

  /**
   * The pages keep their scroll offset, which is right for the same map and
   * wrong for another: it would open somewhere in the middle of its lists.
   */
  private _startPagesAtTop(sceneId: string): void {
    if (sceneId === this._shownSceneId) return
    this._shownSceneId = sceneId
    this._pages.brush.closeFind()
    this._pages.brush.scrollToStart()
    this._editor.scrollSheetToTop()
    this._inspector.scrollToTop()
  }

  /**
   * Populate the three editor pages from a real loaded project. Reads
   * the active map's layers + first sprite-set from
   * `LoadedProject.resource` and feeds them into the brush / layers /
   * selected pages.
   */
  async populateFromProject(project: LoadedProject, sceneId: string, layerId?: string | null): Promise<void> {
    const map = await project.resource.getMap(sceneId).catch(() => null)
    const mapData = map ?? project.resource.maps.get(sceneId)?.mapData
    if (!mapData) return

    const layers = toLayerDescriptors(mapData)
    this._layers = layers
    this._pages.layers.setLayers(layers)
    const open = layerToOpen(layers, layerId)
    // The layer it would open on anyway is no choice: older versions remembered it for every map.
    this._isLayerChosen = open !== null && open === layerId && open !== layerToOpen(layers, null)
    if (open) this._setActiveLayer(open)
    this._followTool()

    await this._populateObjects(project, mapData)

    // Pick the first sprite set with a picture referenced by *this map* — that's the
    // one whose `firstGid` we need to offset against. Fall back to the
    // project-level list if the map doesn't pin a set.
    const loaded = await this._populateTilesets(project, mapData)
    this._startPagesAtTop(sceneId)
    if (!loaded) return
    this._refreshStarterShelf(project, mapData)
    const mapSpriteSetRef =
      this._takenSheetRef(sceneId, mapData, loaded) ?? mapData.spriteSets?.find(({ id }) => loaded.has(id))
    const firstSet = mapSpriteSetRef ?? project.resource.data?.spriteSets?.find(({ id }) => loaded.has(id))
    if (firstSet) {
      await this.loadTileset(project, firstSet.id, mapSpriteSetRef?.firstGid ?? 1, true)
    } else {
      this._pages.brush.setSheet(null, null)
      const piece = this._pieceInHand
      if (piece !== null) this._armPiece(piece)
    }
  }

  /**
   * Show the tilesets the map has now: it got one with a piece that needed it,
   * somebody put one on it or took one off, or one has finished loading. The
   * brush in hand stays, unless its tileset is gone.
   */
  async refreshTilesets(project: LoadedProject, sceneId: string): Promise<void> {
    const mapData = project.resource.maps.get(sceneId)?.mapData
    if (!mapData) return
    if (this._tilesetSpriteSetId && !project.resource.spriteSets.has(this._tilesetSpriteSetId))
      this._disarmPaintingTool()
    const loaded = await this._populateTilesets(project, mapData)
    if (!loaded) return
    this._refreshStarterShelf(project, mapData)
    const refs = mapData.spriteSets ?? project.resource.data?.spriteSets ?? []
    const shown = refs.find(({ id }) => id === this._tilesetSpriteSetId && loaded.has(id))
    const first = this._takenSheetRef(sceneId, mapData, loaded) ?? refs.find(({ id }) => loaded.has(id))
    if (shown) {
      this._tilesetFirstGid = shown.firstGid ?? 1
      this._pages.brush.selectTileset(shown.id)
    } else if (first) await this.loadTileset(project, first.id, first.firstGid ?? 1, true)
    else {
      this._tilesetSpriteSetId = null
      this._pages.brush.setSheet(null, null)
    }
    // Its tiles have ids on this map only now, which Fill asks for.
    const piece = this._pieceInHand
    if (piece !== null) this._armPiece(piece)
  }

  /**
   * Re-read the map's tileset chips and the starter-pack shelf after a
   * pack was put on it, then paint with `spriteSetId`.
   */
  async showAddedTileset(project: LoadedProject, sceneId: string, spriteSetId: string): Promise<void> {
    const mapData = project.resource.maps.get(sceneId)?.mapData
    if (!mapData) return
    this._takenSheet = { sceneId, spriteSetId }
    await this._populateTilesets(project, mapData)
    this._refreshStarterShelf(project, mapData)
    await this.loadTileset(
      project,
      spriteSetId,
      mapData.spriteSets?.find(({ id }) => id === spriteSetId)?.firstGid ?? 1,
    )
    // It was tapped to paint with: the next touch of the map does that.
    this._armPaintingTool()
  }

  /** Where the map has the sheet somebody took for it. Forgets it when the map has it no more. */
  private _takenSheetRef(sceneId: string, mapData: MapData, loaded: ReadonlySet<string>) {
    const taken = this._takenSheet?.sceneId === sceneId ? this._takenSheet.spriteSetId : null
    const ref = mapData.spriteSets?.find(({ id }) => id === taken && loaded.has(id))
    if (!ref) this._takenSheet = null
    return ref
  }

  /** The Selected page's ref options from the project as it is now — also after the flag list changed. */
  private _pushRefOptions(): void {
    const project = this._refProject
    if (!project) return
    const data = project.resource.data
    this._pages.selected.setRefOptions({
      ...buildRefOptions(
        data?.maps,
        project.resource.spriteSets,
        textLanguages(data),
        data?.flags,
        itemChoices(data),
        data?.routines,
        placementChoices(
          [...project.resource.maps.values()].flatMap(({ mapData }) => (mapData ? [mapData] : [])),
          data?.entityLibrary ?? [],
          data?.routines,
        ),
      ),
      ...friendsOption(data),
      ...this._currentMapOption(),
      // Read live: the inspector keeps this function while the labels stay the same.
      pictureSheet: (id) => loadPictureSheet(this._refProject?.resource.spriteSets.get(id)),
      searchedPictures,
      peopleNames: () => peopleNames(this._refProject?.resource.data),
      ...(this.pictureOptions ?? {}),
      createFlag: (name, kind, scope) => this.flagCreator?.(name, kind, scope) ?? null,
      createItem: (name) => this.itemCreator?.(name) ?? null,
      createRoutine: (name) => this.routineCreator?.(name) ?? null,
      askOnMap: (ask) => {
        const placementId = this._selectedPlacementId()
        const mapId = this._mapData?.id
        if (placementId && mapId) this.askOnMap?.({ kind: 'placement', mapId, placementId }, ask)
      },
      askForLock: (onChosen, remembers) => {
        const placementId = this._selectedPlacementId()
        const doorId = this._mapData?.objectPlacements?.find(({ id }) => id === placementId)?.defId
        if (doorId) this.askForLock?.(doorId, onChosen, remembers)
      },
      ...(this.soundOptions?.() ?? {}),
    })
  }

  /** The map the Selected page's lists are on, where one is open. */
  private _currentMapOption(): Pick<ComponentRefOptions, 'currentMap'> {
    const map = this._mapData
    return map ? { currentMap: { id: map.id, ...boundsOf(map) } } : {}
  }

  /** The project has other things to choose from: the lists of the Selected page follow. */
  refreshRefOptions(): void {
    this._pushRefOptions()
    const placementId = this._selectedPlacementId()
    const defId = this._mapData?.objectPlacements?.find(({ id }) => id === placementId)?.defId
    const kind = this._refProject?.resource.data?.entityLibrary?.find(({ id }) => id === defId)
    if (kind) this._pages.selected.kind = kind.name
  }

  /** A thing was placed, renamed or removed, here or by a peer. */
  refreshRounds(): void {
    this._rounds.thingsChanged()
  }

  /** Spinner on a starter-pack card while the window copies the pack. */
  setStarterPackBusy(packId: string | null): void {
    this._pages.brush.setStarterPackBusy(packId)
  }

  /**
   * Feed the Brush page's shelves: each pack's card says whether this
   * project and this map already hold it.
   */
  private _refreshStarterShelf(project: LoadedProject, mapData: MapData): void {
    const entries = loadTilesetPacks()
    const cards = shelfModel(
      entries.map((e) => e.pack),
      new Set((project.resource.data?.spriteSets ?? []).map((r) => r.id)),
      new Set((mapData.spriteSets ?? []).map((r) => r.id)),
    )
    this._pages.brush.setStarterPacks(
      cards.map((card, i) => ({ ...card, name: _(card.name), preview: entries[i].preview })),
    )
    const packIds = new Set(entries.map(({ pack }) => pack.id))
    this._pages.brush.setHasOtherSheets(sheetsNotOnMap(project.resource, mapData, packIds).length > 0)
  }

  /**
   * List the map's tilesets as chips above the sheet. Tapping one is the
   * only way to change the painting tileset, so every set the map
   * references has to appear here even when its sheet fails to load —
   * except that a chip without a sheet has nothing to show, so an
   * unloadable set is dropped rather than offered as a dead end.
   * Answers the ids of the sets that do have a sheet, or `null` when the
   * chips were filled anew meanwhile, and what was read here is old.
   */
  private async _populateTilesets(project: LoadedProject, mapData: MapData): Promise<ReadonlySet<string> | null> {
    const run = ++this._tilesetRun
    const refs = mapData.spriteSets ?? project.resource.data?.spriteSets ?? []
    const chips: TilesetChipDescriptor[] = []
    const sheets: ListedSheet[] = []
    for (const ref of refs) {
      const engineSet = await project.resource.getSpriteSet(ref.id).catch(() => null)
      if (!engineSet) continue
      const gdkSet = await GdkSpriteSetResource.fromEngineResource(engineSet).catch(() => null)
      if (!gdkSet) continue
      sheets.push({ id: ref.id, set: gdkSet })
      chips.push({
        id: ref.id,
        name: spriteSetLabel(ref.id, engineSet.data),
        sheet: gdkSet.imageTexture?.texture ?? null,
        pictures: searchedPictures(gdkSet),
        tile: (cell) => gdkSet.spriteSheet?.sprites[cell]?.createPaintable() ?? null,
        grounds: gdkSet.data.terrains?.map(({ id, name }) => ({ id, name: terrainLabel(name ?? id) })),
      })
    }
    if (run !== this._tilesetRun) return null
    this._pages.brush.setTilesets(chips, null)
    this._pages.brush.setReadyMade(this._readyMade.fill(sheets, project.resource))
    return new Set(chips.map(({ id }) => id))
  }

  /**
   * Fill the Brush page's Things grid and the per-placement lookup the
   * Selected page reads.
   *
   * Each placement resolves through the canonical resolver (inline, or
   * entity-library lookup by `defId`, with per-instance overrides merged);
   * falling back to the placement id keeps a placement named even when the
   * library lookup misses.
   */
  private async _populateObjects(project: LoadedProject, mapData: MapData): Promise<void> {
    const library = project.resource.data?.entityLibrary ?? []
    const resolved = (mapData.objectPlacements ?? []).map((placement) => ({
      placement,
      def: resolvePlacementDefinition(placement, library),
    }))
    // The brush palette lists every library entity except the player
    // actor — it spawns at the player spawn-point, not via the brush.
    const playerId = project.resource.data?.playerActorId
    const brushDefs = library.filter((e) => e.id !== playerId)
    const playerDef = library.find((e) => e.id === playerId) ?? null
    const sheets = await loadObjectSheets(
      project.resource,
      spriteSetIdsFor([...resolved.map((r) => r.def), ...brushDefs, playerDef]),
    )
    // The depth glyphs draw the project's own hero, so "above the hero"
    // is above THIS hero; a project without a player gets the silhouette.
    this._heroPaintable = paintableFor(playerDef, sheets)
    this._pages.layers.heroPaintable = this._heroPaintable
    this._pages.brush.heroPaintable = this._heroPaintable

    // What the Selected page needs to describe any placement on demand:
    // the live map data, the library to resolve against and the sheets
    // the sprites come from. No per-placement snapshot — see `_mapData`.
    this._mapData = mapData
    this._entityLibrary = library
    this._objectSheets = sheets
    this._pages.selected.setComponentRegistry(effectiveComponentRegistry(project.resource.data))
    this._refProject = project
    this._pushRefOptions()

    const brushOptions = buildBrushOptions(brushDefs, sheets)
    this._objectBrushes = brushOptions
    this._pages.brush.setObjectBrushes(brushOptions)
    if (this._armedObjectId && !brushOptions.some((b) => b.id === this._armedObjectId)) this._armedObjectId = null
    this._pages.brush.selectObjectBrush(this._armedObjectId)
    this._syncMapAsk()
    // A re-populate (a removed object, a reloaded map) must not leave
    // the Selected page describing the placement list it replaced.
    this._syncSelectedObjectProps(this._selectedPlacementId())
    this.refreshZones()
  }

  /**
   * Load `spriteSetId` into the Brush page as the sheet being painted
   * from, offsetting tile ids by `firstGid`. Extracted from
   * {@link populateFromProject} so a tileset chip can re-point the sheet
   * at another of the map's tilesets (`win.select-tileset` resolves the
   * set + firstGid from the map's `spriteSets`).
   *
   * `keepPiece`: another map was opened, and a piece in the hand is there to
   * be laid on it. A tileset that was tapped is what somebody wants to paint with.
   */
  async loadTileset(project: LoadedProject, spriteSetId: string, firstGid: number, keepPiece = false): Promise<void> {
    try {
      const engineSet = await project.resource.getSpriteSet(spriteSetId)
      if (!engineSet) return
      const gdkSet = await GdkSpriteSetResource.fromEngineResource(engineSet)
      const texture = gdkSet.imageTexture?.texture ?? null
      const layout = gdkSet.data
      if (!gdkSet.spriteSheet || !texture || !layout) return
      if (this._takenSheet && this._takenSheet.spriteSetId !== spriteSetId) {
        // The map only fills its pages: what somebody took meanwhile goes first.
        if (keepPiece) return
        this._takenSheet = null
      }
      this._tilesetFirstGid = firstGid
      this._tilesetSpriteSetId = spriteSetId
      this._tilesetProjectPath = project.projectPath
      const tiles = this._sheetToTiles(gdkSet.spriteSheet)
      this._tiles = tiles
      const grid = sheetGridOf(layout, texture.get_width(), texture.get_height())
      this._blocks = new SheetBlocks(grid, tiles)
      this._pages.brush.setSheet(texture, grid, spriteSetCollisionRefs(layout.sprites))
      this._pages.brush.selectTileset(spriteSetId)
      this._loadTerrains(layout.terrains ?? [], layout.spriteWidth)
      this._takeUpBrushes(project.projectPath, spriteSetId, keepPiece)
    } catch (error) {
      console.warn('[SceneEditorView] Failed to load sprite set for Brush page:', error)
    }
  }

  /**
   * Take up the brushes last used with this sheet, the newest in hand. Ids are
   * sheet-local, so every sheet has a list of its own; a sheet nobody painted
   * with yet starts with its first tiles. The pieces of a map stay in the
   * list, because they carry their own sheets.
   */
  private _takeUpBrushes(projectPath: string, spriteSetId: string, keepPiece: boolean): void {
    const pieces = this._recentBrushKeys.filter((key) => isPieceKey(key) && this._hasBrush(key))
    const inHand = keepPiece && this._pieceInHand !== null
    const kept = this.brushMemory.load(projectPath, spriteSetId).filter((key) => this._hasBrush(key))
    const own = kept.length > 0 ? kept : this._tiles.slice(0, RECENT_TILES_MAX).map((tile) => tileBrushKey(tile.id))
    const before = inHand ? 0 : 1
    this._recentBrushKeys = [...own.slice(0, before), ...pieces, ...own.slice(before)].slice(0, RECENT_TILES_MAX)
    this._refreshRecentTiles()
    const [newest] = this._recentBrushKeys
    if (newest === undefined) return
    if (isPieceKey(newest)) {
      this._armPiece(newest)
      return
    }
    const terrainId = terrainIdOfBrushKey(newest)
    if (terrainId != null) this._setActiveTerrain(terrainId)
    else if (!this._armBlock(newest)) this._setActiveTile(tileIdOfBrushKey(newest) ?? 0)
  }

  /** The key of the piece last taken up, if nothing else was since. */
  private get _pieceInHand(): string | null {
    const [newest] = this._recentBrushKeys
    return newest !== undefined && isPieceKey(newest) && this._hasBrush(newest) ? newest : null
  }

  /** Whether the loaded sheet still has the brush behind `key`. */
  private _hasBrush(key: string): boolean {
    const terrainId = terrainIdOfBrushKey(key)
    if (terrainId != null) return this._terrainChips.has(terrainId)
    if (isPieceKey(key)) return this._pieces.get(key) !== undefined
    if (this._blocks?.spanOf(key)) return true
    const tileId = tileIdOfBrushKey(key)
    return tileId != null && this._tiles.some((tile) => tile.id === tileId)
  }

  /** Put the brush just taken in front, `instead` of another one, and keep the list for the next visit. */
  private _pushRecentBrush(key: string, instead?: string): void {
    const [newest] = this._recentBrushKeys
    this._recentBrushKeys = pushRecent(
      this._recentBrushKeys.filter((kept) => kept !== instead),
      key,
    )
    if (key === newest || !this._tilesetProjectPath || !this._tilesetSpriteSetId) return
    this.brushMemory.save(
      this._tilesetProjectPath,
      this._tilesetSpriteSetId,
      this._recentBrushKeys.filter((kept) => !isPieceKey(kept)),
    )
  }

  /**
   * Re-derive the Brush sheet's wall hatch from `sprites` after a tile's
   * collision was edited (here, in the Library, or by a peer).
   *
   * Ignored unless `spriteSetId` is the set the sheet is showing — the
   * hatch must never describe a different tileset than the picture
   * under it.
   */
  refreshTileCollision(spriteSetId: string, sprites: readonly SpriteDataSet[] | undefined): void {
    if (spriteSetId !== this._tilesetSpriteSetId) return
    this._pages.brush.setCollision(spriteSetCollisionRefs(sprites))
    this._syncBrushLabel()
  }

  /** What the tiles of a sheet are called was changed; the search goes by it at once. */
  refreshTileWords(spriteSetId: string, sheet: SearchedSet): void {
    this._pages.brush.setPictures(spriteSetId, searchedPictures(sheet))
  }

  /**
   * Rebuild the Ground row after the sheet's terrains were defined,
   * edited or removed (in the Library, or by a peer) — same guard as
   * {@link refreshTileCollision}: ignored unless it is the sheet on
   * screen.
   *
   * An armed brush that survived the edit stays armed, so fixing one
   * frame of the terrain you are painting with does not put the pencil
   * down; one that was removed disarms, because there is no longer a
   * chip to ring.
   */
  refreshTerrains(spriteSetId: string, terrains: readonly TerrainData[] | undefined, tilePx: number): void {
    if (spriteSetId !== this._tilesetSpriteSetId) return
    const armed = this._activeTerrainId
    this._loadTerrains(terrains ?? [], tilePx)
    if (armed != null && !this._terrainChips.has(armed)) this._setActiveTerrain(null)
  }

  private _sheetToTiles(sheet: GdkSpriteSheet): TileDescriptor[] {
    const name = _('Tile %d')
    return sheet.sprites.map((sprite, idx) => ({
      id: idx,
      name: name.replace('%d', String(idx)),
      paintable: sprite.createPaintable(),
    }))
  }

  /**
   * Build the chip row for the sheet just loaded, and drop whatever the
   * previous sheet's brushes were.
   *
   * The chips draw the 3×3 the engine would resolve for a lone blob of
   * each terrain (`terrainPreviewSpriteIds`), so the picture on the chip
   * is literally what the brush paints — resolved here rather than in
   * the widget, which must stay a pure view with no terrain table.
   */
  private _loadTerrains(terrains: readonly TerrainData[], tilePx: number): void {
    const byId = new Map(this._tiles.map((tile) => [tile.id, tile]))
    this._terrainChips = new Map(
      terrains.map((terrain) => [
        terrain.id,
        {
          id: terrain.id,
          name: terrainLabel(terrain.name ?? terrain.id),
          tiles: terrainPreviewSpriteIds(terrain).map((id) => (id == null ? null : (byId.get(id)?.paintable ?? null))),
          tilePx,
        } satisfies TerrainChipDescriptor,
      ]),
    )
    this._pages.brush.setTerrains([...this._terrainChips.values()], this._activeTerrainId)
  }

  /**
   * Arm the terrain brush `terrainId` of the loaded tileset, or disarm
   * whatever is armed on `null`.
   *
   * Mirrors {@link _setActiveTile} exactly, including that there is no
   * short-circuit on the current value: the engine's component is
   * per-scene and a map switch has to be replayed into it. The engine's
   * setter is what enforces the mutual exclusion with the active tile,
   * so this only has to mirror the result into the surfaces — the chip
   * row, the badge and the recent strip.
   */
  private _setActiveTerrain(terrainId: string | null): boolean {
    const spriteSetId = this._tilesetSpriteSetId
    const chip = terrainId == null ? null : this._terrainChips.get(terrainId)
    if (terrainId != null && (!chip || !spriteSetId)) return false
    this._engine?.setActiveTerrain(chip && spriteSetId ? { spriteSetId, terrainId: chip.id } : null)
    this._pages.brush.selectTerrain(chip?.id ?? null)
    // The tile the engine just unset must stop looking armed, or the
    // sheet claims a tile the next stroke will not paint.
    if (chip) this._pages.brush.selectTile(null)
    if (chip) this._pushRecentBrush(terrainBrushKey(chip.id))
    this._syncContextChip()
    this._refreshRecentTiles()
    return true
  }

  /** The armed terrain of the LOADED sheet, or `null` — read off the engine. */
  private get _activeTerrainId(): string | null {
    const address = this._engine?.excalibur?.getActiveTerrain() ?? null
    if (!address || address.spriteSetId !== this._tilesetSpriteSetId) return null
    return address.terrainId
  }

  /**
   * `tileId` here is the 0-based **sprite index** within the active
   * sheet (what the palette emits). The engine consumes **global**
   * tile IDs, so we convert via `tileId + firstGid`.
   *
   * Always re-syncs both surfaces (inspector palette + context chip)
   * so the user can change selection from either entry point and see
   * it reflected in the other. Also pushes the tile's paintable into
   * the chip so the swatch is a live preview instead of a static icon.
   */
  private _setActiveTile(tileId: number): void {
    // Engine write first: the chip below reads the value back, and this is
    // the only place it is stored.
    //
    // Never short-circuit on the current value. `ActiveTileComponent` is
    // per-scene, so on a map switch (or re-entry after
    // `EngineController.dispose`) the new scene's session state starts
    // empty and the replay has to reach it, or the engine has no active
    // tile until the user picks a swatch by hand.
    this._engine?.setActiveTile(tileId + this._tilesetFirstGid)
    // The badge mirrors what the current tool consumes — under the Object
    // tool it keeps showing the armed object; tile state still updates.
    this._syncContextChip()
    // Mirror selection back into every surface that shows it, wherever
    // the change came from: the inspector palette, the brush page, and
    // the phone bar's recent strip.
    this._pages.brush.selectTile(tileId)
    // The engine's setter just disarmed any terrain brush (§6.2); the
    // chip row has to say so, or a checked chip claims a stroke it no
    // longer gets.
    this._pages.brush.selectTerrain(null)
    this._pushRecentBrush(tileBrushKey(tileId))
    this._refreshRecentTiles()
  }

  /**
   * Widen the brush from the tile {@link _setActiveTile} just armed to the
   * whole block the user dragged on the sheet.
   *
   * Runs right after it, never instead of it: the strip then holds the
   * whole block in the place of its first tile, also where that was used alone.
   */
  private _setActiveStamp({ span, indices }: SheetStampPick): void {
    this._armBlock(blockBrushKey(span), tileBrushKey(indices[0]))
  }

  /** Take the block of `key` in the hand; `false` when it is none of the loaded sheet. */
  private _armBlock(key: string, instead?: string): boolean {
    const span = this._blocks?.spanOf(key)
    const stamp = this._blocks?.stampOf(key, this._tilesetFirstGid)
    if (!span || !stamp) return false
    this._engine?.setActiveStamp(stamp)
    this._pages.brush.selectStamp(span)
    this._pages.brush.selectTerrain(null)
    this._pushRecentBrush(key, instead)
    this._syncContextChip()
    this._refreshRecentTiles()
    return true
  }

  /** The armed block of the loaded sheet as the strip knows it, or `null`. */
  private get _armedBlockKey(): string | null {
    const stamp = this._engine?.excalibur?.getActiveStamp()
    if (!stamp || isPieceStamp(stamp)) return null
    const ids = stamp.spriteIds.join()
    const isArmed = (key: string) => {
      const held = this._blocks?.stampOf(key, this._tilesetFirstGid)
      return held?.columns === stamp.columns && held.spriteIds.join() === ids
    }
    return this._recentBrushKeys.find(isArmed) ?? null
  }

  /** Make a piece somebody drew a frame around the brush, as {@link selectTileByGlobalId} does with one tile. */
  adoptPiece(stamp: TileStamp, { instead, name }: { instead?: TileStamp; name?: string } = {}): void {
    const old = this._pieces.keyOf(instead)
    if (old) this._recentBrushKeys = this._recentBrushKeys.filter((key) => key !== old)
    const key = this._pieces.keyOf(stamp) ?? this._pieces.add(stamp, name)
    this._armPiece(key)
    this._pieces.keep(this._recentBrushKeys)
    const resource = this._refProject?.resource
    if (!resource) return
    void this._pieces.draw(key, resource).then((drawn) => {
      if (!drawn) return
      this._refreshRecentTiles()
      this._syncContextChip()
    })
  }

  /** Take a ready-made house into the hand; `doorOf` says which thing is its door. Answers whether there is one called so. */
  takeReadyMade(id: string, doorOf: (sheet: SpriteSetData) => string | null): boolean {
    const taken = this._readyMade.take(id, doorOf)
    if (!taken) return false
    this.adoptPiece(taken.stamp, { name: _(taken.name) })
    return true
  }

  private _armPiece(key: string): void {
    const held = this._pieces.get(key)
    if (!held) return
    this._engine?.setActiveStamp(held.stamp)
    // It is no block of the sheet on the page.
    this._pages.brush.selectStamp(null)
    this._pages.brush.selectTerrain(null)
    this._pushRecentBrush(key)
    this._syncContextChip()
    this._refreshRecentTiles()
  }

  /** The armed piece as the strip knows it, or `null`. */
  private get _armedPieceKey(): string | null {
    return this._pieces.keyOf(this._engine?.excalibur?.getActiveStamp())
  }

  /** The piece the next stroke lays, `null` with a tool that lays one tile. */
  private get _pieceToLay(): HeldPiece | null {
    const key = this._activeTool === 'pencil' ? this._armedPieceKey : null
    return key === null ? null : (this._pieces.get(key) ?? null)
  }

  /**
   * Re-render the phone bar's recency strip from the current key list.
   *
   * A key the loaded sheet cannot resolve is dropped rather than drawn
   * blank: the list survives a tileset switch only as far as the new
   * sheet can honour it.
   */
  private _refreshRecentTiles(): void {
    const byId = new Map(this._tiles.map((tile) => [tile.id, tile]))
    const brushes: RecentBrushDescriptor[] = []
    for (const key of this._recentBrushKeys) {
      const terrainId = terrainIdOfBrushKey(key)
      if (terrainId != null) {
        const chip = this._terrainChips.get(terrainId)
        if (chip) brushes.push({ kind: 'terrain', key, name: chip.name, tiles: chip.tiles, tilePx: chip.tilePx })
        continue
      }
      const piece = this._pieces.get(key)
      if (piece) {
        brushes.push({ kind: 'tile', key, tile: { id: 0, name: piece.name, paintable: piece.picture } })
        continue
      }
      const span = this._blocks?.spanOf(key)
      if (span) {
        const paintable = this._blocks?.pictureOf(key)
        brushes.push({ kind: 'tile', key, tile: { id: 0, name: pieceName(span), paintable } })
        continue
      }
      const tileId = tileIdOfBrushKey(key)
      const tile = tileId == null ? undefined : byId.get(tileId)
      if (tile) brushes.push({ kind: 'tile', key, tile })
    }
    this._editor.recentTiles.setBrushes(brushes)
    this._editor.recentTiles.setActive(this._activeBrushKey)
  }

  /** What the strip rings: the armed piece or terrain if there is one, else the active tile. */
  private get _activeBrushKey(): string | null {
    if (this._activeZone) return null
    const piece = this._armedPieceKey
    if (piece !== null) return piece
    const block = this._armedBlockKey
    if (block !== null) return block
    const terrainId = this._activeTerrainId
    if (terrainId != null) return terrainBrushKey(terrainId)
    const index = this._activeTileIndex
    return index == null ? null : tileBrushKey(index)
  }

  /**
   * The active tile as a **local** sheet index, resolved from the engine's
   * per-scene `ActiveTileComponent` (which stores the global id). `null`
   * when no engine is up or the scene has no active tile — the same
   * condition under which {@link _setActiveTile}'s write is dropped, so
   * the two never disagree.
   */
  private get _activeTileIndex(): number | null {
    const globalTileId = this._engine?.excalibur?.getActiveTile()
    return globalTileId == null ? null : globalTileId - this._tilesetFirstGid
  }

  /** The active layer id, read straight off `ActiveLayerComponent`. */
  private get _activeLayerId(): string | null {
    return this._engine?.excalibur?.getActiveLayer() ?? null
  }

  get armedObjectBrush(): string | null {
    return this._armedObjectId
  }

  /** The active layer id, for hosts that create relative to it (a new layer lands in its plane). */
  get activeLayerId(): string | null {
    return this._activeLayerId
  }

  /** Go to the tiles of a sheet, on the layer where the first lies. */
  showTilesOf(spriteSetId: string): void {
    const layerId = this._engine?.showTilesOf(spriteSetId)
    if (layerId) this.selectLayer(layerId)
  }

  /** Make `layerId` the active layer — engine, top-bar chip and Layers page together. */
  selectLayer(layerId: string): void {
    this._isLayerChosen = true
    this._setActiveLayer(layerId)
  }

  /** The active layer if it is the person's choice, to be found again when the map opens next time. */
  get chosenLayerId(): string | null {
    return this._isLayerChosen ? this._activeLayerId : null
  }

  /** Until the person chooses a layer, each tool works where it is of use: things beside the hero, tiles below. */
  private _isLayerChosen = false

  private _followTool(): void {
    if (this._isLayerChosen) return
    const forThings = this._activeTool === 'object' ? layerForThings(this._layers) : null
    const layerId = forThings ?? layerToOpen(this._layers, null)
    if (layerId && layerId !== this._activeLayerId) this._setActiveLayer(layerId)
  }

  /**
   * Re-read the map's layer list into the Layers page + popover after a
   * `LAYER_LIST_CHANGED` (add / reorder / change of plane on ANY path —
   * local drop, undo, redo, a peer's op). Keeps the active layer; the
   * caller passes the live `mapData`, which is the single owner of the
   * order, so the tab never holds an order of its own.
   */
  refreshLayers(mapData: MapData): void {
    this._layers = toLayerDescriptors(mapData)
    this._pages.layers.setLayers(this._layers)
    const activeId = this._activeLayerId
    if (activeId) {
      this._pages.layers.selectLayer(activeId)
      const layer = this._layers.find((l) => l.id === activeId)
      if (layer) this._applyActiveLayer(layer.id, layer)
    }
  }

  /**
   * Push a tile id given in **global** form (the engine's
   * `ActiveTileComponent.spriteId` shape — `firstGid` already added)
   * into the editor's active-tile state, syncing palette + context
   * chip in the process.
   *
   * Used by the eyedropper: the engine emits `TILE_PICKED` carrying
   * the global id, and the host funnels it back through the
   * existing local-id flow (`_setActiveTile`) so there is exactly
   * one place that drives the palette highlight + chip preview +
   * engine write.
   *
   * Returns `true` when the global id mapped to a tile in the
   * currently-loaded sheet; `false` otherwise (cross-sheet picking
   * would need a sheet-switch step first — out of scope for the
   * first iteration).
   */
  selectTileByGlobalId(globalTileId: number): boolean {
    const localId = globalTileId - this._tilesetFirstGid
    const tile = this._tiles.find((t) => t.id === localId)
    if (!tile) return false
    this._setActiveTile(localId)
    return true
  }

  private _setActiveLayer(layerId: string): void {
    // No short-circuit on the current value — same reasoning as
    // `_setActiveTile`: `ActiveLayerComponent` resets on every map load,
    // so the populate-from-project replay must always reach the engine.
    this._engine?.setActiveLayer(layerId)
    const layer = this._layers.find((l) => l.id === layerId)
    this._applyActiveLayer(layerId, layer)
    // Mirror selection back to the inspector layers tab.
    this._pages.layers.selectLayer(layerId)
  }

  /**
   * Push the active layer into every surface that shows it: the badge's
   * ring colour, the sentence beside it, the brush page's caption and
   * its plane chips. One writer, so the ring and the caption can never
   * disagree about which plane the next stroke lands on.
   */
  private _applyActiveLayer(layerId: string, layer: LayerDescriptor | undefined): void {
    const plane = layer ? planeOf(layer) : 'ground'
    this._activeLayerName = layer?.name ?? layerId
    this._editor.brushBadge.plane = plane
    this._pages.brush.layerName = this._activeLayerName
    this._pages.brush.setActivePlane(plane, populatedPlanes(this._layers))
    this._lastLayerByPlane.set(plane, layerId)
    this._syncBrushLabel()
  }

  /** "Paint · Ground" — what, and where it lands. */
  private _syncBrushLabel(): void {
    this._editor.brushLabel = `${TOOL_LABELS[this._activeTool] ?? this._activeTool} · ${this._brushTarget}`
    const lays = !this._activeZone && LAYING_TOOLS.has(this._activeTool)
    this._pages.brush.setBrushStops(lays ? (this._engine?.excalibur?.getBrushStops() ?? null) : null)
  }

  /**
   * The layer the next stroke lands on, or the zone. Erase takes a tile out of
   * every zone. A piece says its size, because it lands on layers of its own.
   */
  private get _brushTarget(): string {
    const zone = this._activeZone
    if (!zone) return this._pieceToLay?.name ?? this._activeLayerName
    const name = this._activeTool === 'eraser' ? undefined : this._zone(zone.zoneId)?.name
    return name ? _('Zone: %s').replace('%s', name) : _('Zones')
  }

  private _zone(zoneId: string | null) {
    return this._mapData?.zones?.find((zone) => zone.id === zoneId)
  }

  /**
   * A plane chip was tapped: activate that plane's last-used layer, or
   * its topmost one when this session has not been there yet. A plane
   * with no layer gets one (a single undo step) — a new game starts
   * with the ground only, and the author must still reach every height.
   */
  private _selectPlane(plane: LayerPlane): void {
    const target = planeTarget(this._layers, plane, this._lastLayerByPlane.get(plane))
    if (target.kind === 'existing') this.selectLayer(target.id)
    else this.activate_action('win.new-layer', GLib.Variant.new_string(plane))
  }

  /**
   * A row dropped in the Layers page: same plane → a reorder, another
   * plane → a change of plane (which carries the position too). Both
   * are registered commands, so undo and peers follow; the resulting
   * `LAYER_LIST_CHANGED` re-reads the list into the tab.
   */
  private _moveLayer(layerId: string, plane: LayerPlane, index: number): void {
    const layer = this._layers.find((l) => l.id === layerId)
    if (!layer) return
    if (planeOf(layer) === plane) this._engine?.reorderLayer(layerId, index)
    else this._engine?.setLayerPlane(layerId, plane, index)
  }

  /**
   * An inline rename committed in the Layers page. The page has already
   * dropped an empty or unchanged name, so anything arriving here is a
   * real `RenameLayerCommand`; `LAYER_LIST_CHANGED` puts the new name
   * back in the row and in the brush caption.
   */
  private _renameLayer(layerId: string, name: string): void {
    this._engine?.renameLayer(layerId, name)
  }

  /**
   * Copy a layer with its tiles and placements. The copy needs an id
   * and a name nobody holds yet, and the engine deliberately does not
   * mint ids — that vocabulary is the maker's — so they are chosen here.
   */
  private _duplicateLayer(layerId: string): void {
    const layer = this._layers.find((l) => l.id === layerId)
    if (!layer) return
    const name = _('%s copy').replace('%s', layer.name)
    if (!this._engine) return
    const id = uniqueIdFrom(name, this._engine.usedLayerIds(), 'layer', this.idMark())
    this._engine.duplicateLayer(layerId, { id, name })
  }

  /**
   * Delete a layer without asking: REDESIGN § 6.3 answers with a toast
   * carrying Undo rather than a dialog, and the command is invertible,
   * so the host gets the name the row HAD — by the time the toast is up
   * the layer is out of the cache.
   *
   * Deleting the active layer would otherwise leave the engine pointing
   * at a layer that no longer exists, so the topmost survivor takes
   * over; the engine refuses to remove the last one, so there is always
   * one left.
   */
  private _deleteLayer(layerId: string): void {
    const layer = this._layers.find((l) => l.id === layerId)
    if (!layer) return
    const wasActive = this._activeLayerId === layerId
    if (!this._engine?.removeLayer(layerId)) return
    if (wasActive) {
      const next = this._layers[this._layers.length - 1]
      if (next) this._setActiveLayer(next.id)
    }
    this.emit('layer-deleted', layer.name)
  }

  /** Tell the empty Selected page what a click on the map does now. */
  private _syncMapAsk(): void {
    const armed = this._objectBrushes.find(({ id }) => id === this._armedObjectId)
    this._pages.selected.setMapAsk(
      mapAskOf({ tool: this._activeTool, armedThing: armed?.name ?? null, question: this._question }),
    )
  }

  /**
   * Sync the brush badge with what the current tool consumes: the armed
   * object brush under the Object tool, the active tile otherwise.
   *
   * The badge draws the tool itself (corner disc) and the plane (ring),
   * so this only supplies the picture; `_applyActiveLayer` supplies the
   * ring and `setActiveTool` the disc. The three chips this replaced —
   * a tool chip, a tile chip and a layer chip — are now one square.
   */
  private _syncContextChip(): void {
    this._syncMapAsk()
    this._editor.brushBadge.tool = this._activeTool
    this._syncBrushLabel()
    const zone = this._activeZone
    if (zone) {
      // The badge's picture is the armed zone's colour; no brush of the strip is in use.
      const zones = this._mapData?.zones ?? []
      const colour = zoneRows(zones, zone.zoneId).find((row) => row.armed)?.colour
      this._editor.brushBadge.tilePaintable = colour ? colourTexture(colour) : null
      this._editor.recentTiles.setActive(null)
      return
    }
    if (this._activeTool === 'object') {
      const armed = this._objectBrushes.find((b) => b.id === this._armedObjectId) ?? null
      this._editor.brushBadge.tilePaintable = armed?.paintable ?? null
      return
    }
    const piece = this._pieceToLay
    if (piece) {
      this._editor.brushBadge.tilePaintable = piece.picture
      this._editor.recentTiles.setActive(this._activeBrushKey)
      return
    }
    // A terrain brush shows its centre piece — the tile a stroke lays
    // where it is surrounded by itself, which is the one a person
    // recognises as "the grass".
    const terrainId = this._activeTerrainId
    const chip = terrainId == null ? null : this._terrainChips.get(terrainId)
    if (chip) {
      this._editor.brushBadge.tilePaintable = chip.tiles[TERRAIN_PREVIEW_CENTRE] ?? null
      this._editor.recentTiles.setActive(this._activeBrushKey)
      return
    }
    const block = this._armedBlockKey
    if (block !== null) {
      this._editor.brushBadge.tilePaintable = this._blocks?.pictureOf(block) ?? null
      this._editor.recentTiles.setActive(block)
      return
    }
    const index = this._activeTileIndex
    const tile = index != null ? this._tiles.find((t) => t.id === index) : null
    this._editor.brushBadge.tilePaintable = tile?.paintable ?? null
    this._editor.recentTiles.setActive(this._activeBrushKey)
  }

  private _wireInspectorSignals(): void {
    wireBrushPage(this._pages.brush, {
      selectMode: (mode) => this._selectBrushMode(mode),
      chooseZone: (zoneId) => this._chooseZone(zoneId),
      createZone: () => void this._createZone(),
      openZoneSettings: (zoneId) => this._openZoneSettings(zoneId),
      armPaintingTool: () => this._armPaintingTool(),
      setActiveTile: (tileId) => this._setActiveTile(tileId),
      setActiveStamp: (pick) => this._setActiveStamp(pick),
      armObjectBrush: (defId) => this.activate_action('win.set-object-brush', GLib.Variant.new_string(defId)),
      selectTileset: (id) => this.activate_action('win.select-tileset', GLib.Variant.new_string(id)),
      addStarterPack: (id) => this.activate_action('win.add-starter-pack', GLib.Variant.new_string(id)),
      takeReadyMade: (id) => this.activate_action('win.take-ready-made', GLib.Variant.new_string(id)),
      setActiveTerrain: (terrainId) =>
        this.activate_action('win.set-terrain-brush', GLib.Variant.new_string(terrainId)),
      selectPlane: (plane) => this._selectPlane(plane),
      openLayersPage: () => this.showSheetPage('layers'),
      collapseSheet: () => this._editor.collapseSheet(),
      // Field and hits stay above a phone's keyboard, which covers the lower half.
      fillWithSheet: () => this._editor.fillWithSheet(),
    })
    wireLayersPage(this._pages.layers, {
      setActiveLayer: (layerId) => this.selectLayer(layerId),
      setLayerVisible: (layerId, visible) => this._engine?.setLayerVisible(layerId, visible),
      setLayerLocked: (layerId, locked) => this._engine?.setLayerLocked(layerId, locked),
      moveLayer: (layerId, plane, index) => this._moveLayer(layerId, plane, index),
      renameLayer: (layerId, name) => this._renameLayer(layerId, name),
      duplicateLayer: (layerId) => this._duplicateLayer(layerId),
      deleteLayer: (layerId) => this._deleteLayer(layerId),
    })
    wireSelectedPage(this._pages.selected, {
      openObjectDefinition: (defId) => this.activate_action('win.open-object', GLib.Variant.new_string(defId)),
      removePlacement: (placementId) => this._removePlacement(placementId),
      duplicatePlacement: (placementId) => this._duplicatePlacement(placementId),
      applyPlacementEdit: (placementId, entityJson) => {
        this._applyPlacementEdit(placementId, entityJson, true)
      },
      requestDoorTarget: (placementId) => this.emit('door-target-requested', placementId),
      drawRound: (placementId) => this._drawRound(placementId),
      previewWalk: (ownerId, walksJson) =>
        this._engine?.excalibur?.previewWalk(ownerId && walksJson ? { ownerId, ...JSON.parse(walksJson) } : null),
    })
  }

  get sceneName(): string {
    return this._sceneName ?? ''
  }

  set sceneName(value: string) {
    if (this._sceneName === value) return
    this._sceneName = value
    this.notify('scene-name')
  }
}

GObject.type_ensure(SceneEditorView.$gtype)
