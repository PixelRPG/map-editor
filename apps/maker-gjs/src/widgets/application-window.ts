import Adw from '@girs/adw-1'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import {
  type FriendsWork,
  type HistoryStep,
  type AgentMapData,
  ASSISTANT_PEER_ID,
  chosenLocale,
  type AwarenessPlace,
  boundsOf,
  buildAgentMapData,
  BUILT_IN_GAME_SYSTEMS,
  createMapEditorDataOp,
  drawnSteps,
  effectiveGameSystems,
  gameSystemUses,
  type EntityDefinition,
  type EditorTool,
  isCharacterEntity,
  isLayerPlane,
  type LayerData,
  type LayerPlane,
  isMapMood,
  type MapMood,
  isPieceStamp,
  type MapResource,
  playersOf,
  type ObjectPlacement,
  resolvePlacementDefinition,
  resolvePlayerCharacter,
  unreadEntriesOf,
  unreadMapEntriesOf,
  type RuntimeSnapshot,
  type SaveSlotId,
  type SpriteSetData,
  tilePropertiesAt,
  type TileStamp,
  boundsAfter,
  type SideChange,
  type SoundKind,
  RemoveObjectCommand,
} from '@pixelrpg/engine'
import {
  AddAnimationDialog,
  animationTitle,
  type ActionMapAsk,
  type ActionMapQuestion,
  type ActionPlace,
  type AskingPlace,
  type CollaboratorEntry,
  Engine,
  GdkSpriteSetResource,
  type MapAnswer,
  mapCaption,
  MapPreview,
  mapSelectionFacts,
  type MoodPickerOptions,
  moodName,
  presentMoodPicker,
  presentMusicPicker,
  projectFieldAt,
  isWritingOver,
  keepOutOfFields,
  promptRename,
  readDoorTeleport,
  returnTo,
  SEARCHABLE_FROM,
  severalCanPlay,
  SignalScope,
  disposeLastFocus,
  rememberLastFocus,
  soundDisplayName,
  type Tile,
  type FollowedAway,
  forInput,
  swipePastFields,
  watchInput,
  finishTyping,
  wayOutOfDoor,
  withoutSizeButtons,
  chooseSoundFile,
  openNamed,
  revealNamed,
  revealWords,
  START_BUTTON_NAME,
  FIRST_LINE_NAME,
  PRESENCE_ROW_NAME,
  stateRowName,
  TileSheet,
} from '@pixelrpg/gjs'
import { BrowserDoor, readPage, RunDoor } from '@pixelrpg/home-line'
import { gettext as _, ngettext } from 'gettext'
import { installWindowAccels } from '../actions/accels.ts'
import { installBackActions } from '../actions/back-actions.ts'
import { installCastActions } from '../actions/cast-actions.ts'
import { installConnectionActions } from '../actions/connection-actions.ts'
import { installEditingActions } from '../actions/editing-actions.ts'
import { installInspectorActions } from '../actions/inspector-actions.ts'
import { installMapActions } from '../actions/map-actions.ts'
import { installObjectActions } from '../actions/object-actions.ts'
import { installPlaytestActions } from '../actions/playtest-actions.ts'
import { installProjectActions } from '../actions/project-actions.ts'
import { installSessionActions } from '../actions/session-actions.ts'
import { booleanState, type StatefulWindowActions, stringState } from '../actions/stateful-actions.ts'
import { installTileActions } from '../actions/tile-actions.ts'
import { installViewActions } from '../actions/view-actions.ts'
import { presentShortcutsDialog } from './shortcuts-dialog.ts'
import { installZoomActions } from '../actions/zoom-actions.ts'
import { type ActionDescriptor, describeActions, requireActionGroup } from '../services/action-inspector.ts'
import { AssistantStateService } from '../services/assistant-state.service.ts'
import { pushedPageFor } from '../services/back-order.ts'
import { flagOfSwitch } from '../services/openers.ts'
import {
  askBeforeLeaving,
  chooseSkinFile,
  explainSkinFile,
  saveSkinTemplate,
  type WayOut,
} from '../services/project-dialogs.ts'
import { speakInDialogs } from './dialog-messages.ts'
import { quitOverDialogs } from './quit-key.ts'
import type { SkinFileProblem } from '../services/skin-import.ts'
import { CastController } from '../services/cast-controller.ts'
import { CollabPresenceController } from '../services/collab-presence-controller.ts'
import { type ActionHome, actionAsker } from '../services/action-asker.ts'
import { type ArrivalAsker, ArrivalFlow, type DoorInfo, type MapChoice } from '../services/arrival-flow.ts'
import { keepFocusOutOfToasts } from '../services/toast-focus.ts'
import { mapsToShowOn, ownerOn } from '../services/walk-places.ts'
import type { PlacedThing } from '../services/placed-things.ts'
import { ownOnMaps } from '../services/own-on-maps.ts'
import { colourForPeer } from '../services/collab-peer-colour.ts'
import { cannotComeWords, theyWaitWords, waitsWords } from '../services/waiting-words.ts'
import { doorLeftBehind, doorRoom, doorTo, standingRoom, wayBackOf } from '../services/door-sides.ts'
import { freeArrival } from '../services/free-arrival.ts'
import type { PlayerOptionsService } from '../services/player-options.service.ts'
import type { CollabIdentityService } from '../services/collab-identity.service.ts'
import type { CoachMarksService } from '../services/coach-marks.service.ts'
import type { EditorDefaultsService } from '../services/editor-defaults.service.ts'
import { FirstSteps, type OpenStep } from '../services/first-steps.ts'
import { loadFirstSteps, saveFirstSteps } from '../services/first-steps-store.ts'
import { copiedName, copyEntity } from '../services/entity-copy.ts'
import { EngineController } from '../services/engine-controller.ts'
import {
  type AnimationChange,
  type AnimationChangeHost,
  type EntityDeleteHost,
  type EntityDeletion,
  type EntityUses,
  stepWithDeletion,
} from '../services/entity-deletion.ts'
import type { FightingChange, FightingHost } from '../services/hero-kit.ts'
import type { ManyChangedHost } from '../services/many-at-once.ts'
import { backWords, deletedWords } from './deleted-words.ts'
import { GateKeyReminder } from '../services/gate-key-reminder.ts'
import type { GateKey, NewThingHost } from '../services/objects-controller.ts'
import { GameController } from '../services/game-controller.ts'
import { isChipInTier, type LibraryChip, openingChip } from '../services/library-chip.ts'
import { asChosen, type ListMemory } from '../services/list-order.ts'
import { storedListMemory } from '../services/list-order-store.ts'
import { loadLibraryPage, saveLibraryPage } from '../services/library-page-store.ts'
import { LiveRefresh } from '../services/live-refresh.ts'
import { LiveStateService } from '../services/live-state.service.ts'
import { type AskedGround, wireEngineEvents } from '../services/engine-event-bridge.ts'
import { type KnownThing, laidWords, takenWords, withoutThings } from '../services/piece-words.ts'
import { doorForHouse } from '../services/ready-made.ts'
import { keptSentence } from '../services/kept-sentence.ts'
import {
  itemMissingToastText,
  oldBridgeToastText,
  targetMissingToastText,
  wordsMissingToastText,
} from '../services/run-toast-texts.ts'
import { mendOldBridges } from '../services/old-bridges.ts'
import { starterOf } from '../services/starter-names.ts'
import { syncEngineState } from '../services/engine-state-sync.ts'
import { buildVariant } from '../services/gvariant.ts'
import type { DiscoveredService } from '../services/lan-discovery-parse.ts'
import { nextLayerDraft } from '../services/layer-draft.ts'
import { MissingPictures } from '../services/missing-pictures.ts'
import { MapPersistenceController } from '../services/map-persistence-controller.ts'
import { ObjectsController } from '../services/objects-controller.ts'
import { buildPlaceMarkers, describePlace, markersAt, type PlaceMarkers } from '../services/peer-places.ts'
import { countAllGames, loadAllGames } from '../services/all-games.ts'
import { GameShelf } from '../services/game-shelf.ts'
import { ProjectLifecycle } from '../services/project-lifecycle.ts'
import { buildAtlasWorld, type LoadedProject, gameName, savedAtlasPlace } from '../services/project-loader.ts'
import { ProjectStore, type ProjectStoreEvents, type ProjectStoreNotice } from '../services/project-store.ts'
import { loadStarterPacks, loadTilesetPacks } from '../services/starter-pack-catalog.ts'
import type { UiTierService } from '../services/ui-tier.service.ts'
import { loadRecentProjects } from '../services/recent-projects.ts'
import { MapPlaces } from '../services/map-places.ts'
import type { PartRemovalHost } from '../services/part-removal.ts'
import { placeOnMap, type PlaceOnMapContext } from '../services/place-on-map.ts'
import { chooseMapMood, turnMoodsOn } from '../services/mood-edit.ts'
import { PlayFromStart } from '../services/play-from-start.ts'
import { roomMap } from '../services/room-behind.ts'
import { RoomsMade } from '../services/rooms-made.ts'
import { RunReturn } from '../services/run-return.ts'
import { FindController, type FindOrigin, placeOf } from '../services/find-controller.ts'
import type { CheckupLink } from '../services/game-checkup.model.ts'
import { holderOf, listedRowName, stepOf } from '../services/link-row.ts'
import { marksOf } from '../services/tell-apart.ts'
import type { GameSection } from '../services/game-section.ts'
import { SceneNavigator } from '../services/scene-navigator.ts'
import { captureWidgetPng } from '../services/screenshot.ts'
import type { ConnectionIndicator } from '../services/connection-indicator.ts'
import { SessionCoordinator } from '../services/session-coordinator.ts'
import { type SessionSnapshot, toSessionSnapshot } from '../services/session-snapshot.ts'
import { APP_FILES, APPLICATION_ID } from '../constants.ts'
import { NEW_GAME_BRUSH_TILE } from '../services/templates.ts'
import { GameNameQuestion } from '../services/game-name-question.ts'
import { NameAsker } from '../services/name-asker.ts'
import { askWayBack, notConnected } from './way-back-dialog.ts'
import { homeDoor } from '../services/home-door.ts'
import { LanSessionBackend } from '../services/lan-session-backend.ts'
import { gameForBrowsers, sourceOf } from '../services/open-game.ts'
import { doorShutSentence } from '../services/session-sentences.ts'
import { PlayedGames } from '../services/played-games.ts'
import { KeptPlaceFile } from '../services/kept-place.ts'
import { PlayOn } from '../services/play-on.ts'
import { gameAt, newRunId, RunFilesOnDisk, RunNamesOnBus } from '../services/run-files.ts'
import { RunKeeper } from '../services/run-keeper.ts'
import { askToPlayOn } from './play-on-question.ts'
import { placeEnds, RunGuest, type RunTarget } from '../services/run-guest.ts'
import { StayAwake } from '../services/stay-awake.ts'
import { TestRun } from '../services/test-run.ts'
import { type PieceEdit, TilesController, type WallKind } from '../services/tiles-controller.ts'
import type { ViewName } from '../services/view-mode-map.ts'
import type { UnseenKind } from '../services/thing-pictures.ts'
import { isWorthTaking, othersCalled, type Renamed, type RenameHost, takeAlong } from '../services/same-name.ts'
import { stillCalled } from './same-name-words.ts'
import { UndoLife, type UndoOffer } from '../services/undo-toasts.ts'
import { WindowToasts } from './window-toasts.ts'
import { BridgeNotice } from '../services/bridge-notice.ts'
import { BroughtSystems } from '../services/brought-systems.ts'
import { wholePicture } from '../services/whole-picture.ts'
import { ViewRouter } from '../services/view-router.ts'
import { textsWithOldName } from '../services/old-name-in-words.ts'
import { type GroundOnWater, GroundOnWaterHint } from '../services/ground-on-water.ts'
import { SWIMMING, WaterHint } from '../services/water-hint.ts'
import Template from './application-window.blp'
import type { AtlasView } from './atlas-view.ts'
import { presentMapDialog } from './game/game-dialogs.ts'
import { GameView } from './game-view.ts'
import { LibraryView } from './library-view.ts'
import { RecentProjectsDialog } from './recent-projects-dialog.ts'
import type { ResponsiveEditorView } from './responsive-editor-view.ts'
import type { GuestView } from './guest-view.ts'
import './guest-view.ts'
import type { SceneEditorView } from './scene-editor-view.ts'
import { DeletedParts } from '../services/deleted-parts.ts'
import { deletedPartsDisk } from '../services/deleted-parts.disk.ts'
import { EarlierDays, keepingDays } from '../services/earlier-days.ts'
import { DEFAULT_PROJECT_STORE_IO } from '../services/project-store-persistence.ts'
import { dateOf, offerEarlierDays, presentEarlierDays } from './earlier-days-dialog.ts'
import { presentDeleted } from './deleted-parts-dialog.ts'
import { DeletedPages } from './deleted-pages.ts'
import { readGameFacts } from '../services/own-game-files.ts'
import type { WelcomeView } from './welcome-view.ts'
import { NewDoorQuestion } from '../services/new-door-question.ts'
import { NewThingInHand } from '../services/new-thing-in-hand.ts'
import { isBlankMap, toolForNewMap } from '../services/new-map-hand.ts'
import { cutCheck } from '../services/map-size.ts'
import { FriendsMaps, type MapDeed } from '../services/friends-maps.ts'
import { thingsCalled } from '../services/things-called.ts'
import { Matter } from '../services/matters.ts'
import { keepKeyboardPlace } from './keyboard-place.ts'
import { keepTypingPlace } from './typing-place.ts'
import { installWindowShortcuts } from './window-shortcuts.ts'
import {
  type DoorRoomOption,
  type DoorTargetMapOption,
  presentDoorTargetDialog,
} from './scene-editor/door-target-dialog.ts'
import {
  confirmMapDelete,
  confirmUsedThingDelete,
  type NewMapRequest,
  presentMapDidNotOpen,
  presentNewMapDialog,
  sizeText,
} from './world/map-dialogs.ts'
import { choiceOfSheet, choicesOfPacks, type TilesetChoice } from './world/tileset-choice.ts'
import { type MapSizeAnswer, presentMapSizeDialog } from './world/map-size-dialog.ts'
import { presentMoreTilesDialog } from './tiles/more-tiles-dialog.ts'
import { playSamples } from '../services/own-voice.ts'
import { MOST_NOISE_SECONDS, MOST_SOUND_MB, type SoundFileProblem } from '../services/sound-file-check.ts'
import { SoundMaker } from '../services/sound-maker.ts'
import { presentRecordSound } from './record-sound-dialog.ts'
import { presentSpriteSetImport } from './tiles/tiles-dialogs.ts'
import { canDrawOn, drawOn } from '../services/draw-on-picture.ts'
import { drawOnGround } from '../services/draw-on-ground.ts'
import { drawToPaint } from '../services/draw-to-paint.ts'
import type { PicturePlace, PiecePlace } from '../services/picture-edits.ts'
import { pictureOptions } from '../services/picture-options.ts'
import { pictureSizes } from '../services/picture-sizes.ts'
import { doForFigure, type FigureDeed, type FigureOutcome } from '../services/figure-door.ts'
import { type KeptStep, stepNow, takeFromFigure } from '../services/figure-pictures.ts'
import { spriteSetLabel } from '../services/figures.ts'
import { whenCalm } from '../services/when-calm.ts'

// Force registration so the `$PixelRpgLibraryView` / `$PixelRpgGameView`
// references in the blueprint resolve at parse time.
GObject.type_ensure(LibraryView.$gtype)
GObject.type_ensure(GameView.$gtype)

/** How long closing the app waits for the other person's app to hear of it, and to fetch what was just brought in. */
const GOODBYE_LIMIT_MS = 4_000
/** How often it is looked whether something that is kept for a day is older than that. */
const TIDY_MS = 60 * 60 * 1000

/**
 * Read-only snapshot of the editor's live state, surfaced to external
 * tooling via the `org.pixelrpg.maker.Control` D-Bus interface (and the
 * MCP bridge on top of it). Plain JSON-serialisable shape.
 */
export interface DebugStatus {
  view: string | null
  projectName: string | null
  projectPath: string | null
  currentSceneId: string | null
  sceneIds: string[]
  scenes: Array<{ id: string; name: string }>
  enginePresent: boolean
  /** True once Excalibur has actually initialised (needs a realised window). */
  engineReady: boolean
  /** Id of the first-run tip on screen, `null` while none shows. */
  coachMark: string | null
  /** Whether the window is currently mapped (visible). */
  mapped: boolean
  /**
   * Whether `SceneEditorView` still sits where it was built: parented by
   * `root_stack` and rooted in this window.
   *
   * It is the one widget in the tree that must NEVER be reparented. The
   * gjs `Engine` tears its Excalibur instance down in `vfunc_unroot`, and
   * nothing rebuilds it — so a single unroot kills the map editor's loop
   * for the rest of the process (REDESIGN.md § 10, risk 4). Switching
   * `root_stack` between the project shell and the map leaves the view
   * mapped/unmapped, never unrooted; this flag is how the smoke driver
   * proves that across a round trip instead of trusting the claim.
   */
  sceneEditorRooted: boolean
  activeTool: EditorTool | null
  activeTile: number | null
  /**
   * The armed terrain brush, or `null` when a tile is armed instead —
   * the two are mutually exclusive (TERRAIN.md § 6.2), so a driver that
   * only reads `activeTile` would be told "tile 0" while a Ground chip
   * is lit. Qualified by sprite set, because a terrain id is unique
   * only inside its own sheet.
   */
  activeTerrain: { spriteSetId: string; terrainId: string } | null
  /** How many tiles the brush covers, and whether they were taken from a map. */
  activeStamp: { columns: number; rows: number; piece: boolean } | null
  activeLayer: string | null
  zoom: number | null
  canUndo: boolean
  canRedo: boolean
  isPlaying: boolean
  /** Flags and player tile of the running game; `null` without a map scene. */
  runtime: RuntimeSnapshot | null
  selectedPlacements: string[]
  /** The map editor's inspector sidebar is asked for. */
  inspectorShown: boolean
  /** The map editor's phone sheet is up. */
  sheetOpen: boolean
  /** Whether the AI assistant collaborator is currently present. */
  assistantPresent: boolean
  /**
   * Whether the user has paused the assistant. While `true`, the engine
   * rejects the assistant's cursor + canvas edits AND the Control plane
   * rejects every MUTATING method with a typed `assistant-paused` error;
   * read-only methods (GetStatus, Screenshot, List*) keep working. Only
   * the user can resume — `win.toggle-assistant-paused` is human-only
   * (the control plane rejects it with `human-only-action`). See
   * docs/concepts/ai-collaborator.md § "Pause contract".
   */
  assistantPaused: boolean
  /**
   * How many of the four shell destinations resolved a roster chip.
   *
   * Must always equal 4 (World, Library, Game, Map — REDESIGN.md § 3.3).
   * An empty roster hides the chip, so a solo session cannot show the
   * difference between "nobody else is here" and "this view's template
   * has no chip" — which is how three of four views lost it. The static
   * guard (`check:mode-routes` check 12) proves the declarations exist;
   * this counts what the widget tree actually built.
   */
  rosterChipViews: number
  /** Live session participants (AI assistant + networked peers). */
  participants: CollaboratorEntry[]
  /** peerId of the participant the camera is following, or null. */
  followedPeerId: string | null
}

// The action projection behind Control lives in `services/action-inspector.ts`;
// re-exported so existing import sites keep working.
export type { ActionDescriptor }

/**
 * The slice of `Application` this window reads a `pixelrpg://join/…`
 * link from.
 *
 * Structural rather than an import of `Application`: the application
 * module imports this one, and the window only needs two methods. Every
 * call site duck-types before using it, so a window hosted by a plain
 * `Adw.Application` (Storybook, the action specs) simply has no links.
 */
interface JoinIntentSource {
  consumePendingIntent(): { kind: string; roomId: string } | null
  connect(signal: 'pixelrpg-intent', handler: (source: unknown, kind: string, roomId: string) => void): number
}

/** `app.*` and `win.*` actions surfaced together. */
export interface ActionList {
  app: ActionDescriptor[]
  win: ActionDescriptor[]
}

type ActionScope = 'app' | 'win'

// The session-state JSON projection lives in `services/session-snapshot.ts`
// (pure + unit-tested); re-exported so existing import sites keep working.
export type { SessionSnapshot }

/** How much of a friend's text a message repeats: the field itself shows the rest. */
const SHOWN_WORDS = 40

/** The names of the pages, at the top or on a phone at the bottom, whichever is shown. */
function shownSwitcher(root: Gtk.Widget): Adw.ViewSwitcher | null {
  if (!root.get_mapped()) return null
  if (root instanceof Adw.ViewSwitcher) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = shownSwitcher(child)
    if (found) return found
  }
  return null
}

function startOf(words: string): string {
  return words.length > SHOWN_WORDS ? `${words.slice(0, SHOWN_WORDS).trimEnd()}…` : words
}

/**
 * Top-level window.
 *
 * Hosts two nested stacks (REDESIGN.md § 3.2): a `Gtk.Stack` carrying
 * welcome / project shell / map editor, and inside the shell an
 * `Adw.ViewStack` carrying the three switcher destinations World, Library
 * and Game. Around them it composes the collaborators that do the actual
 * work:
 *
 * - {@link ViewRouter} — page switching across both stacks
 * - {@link SceneNavigator} — which scene is open, engine + inspector hydration
 * - {@link ProjectLifecycle} — open / create / close a project
 * - {@link SessionCoordinator} — pair-editing, the Share dialog, awareness relay
 * - {@link ProjectStore} — the single owner of project-level writes
 * - the `installXActions` modules under `src/actions/` — the `win.*` action group
 *
 * The window itself only owns what none of them can: the composite
 * template, the toast surface, the shared sidebar properties, and the
 * public surface the `org.pixelrpg.maker.Control` D-Bus interface drives.
 */
export class ApplicationWindow
  extends Adw.ApplicationWindow
  implements
    EntityDeleteHost,
    ManyChangedHost,
    AnimationChangeHost,
    NewThingHost,
    FightingHost,
    RenameHost,
    PartRemovalHost
{
  declare _welcome_view: WelcomeView
  declare _atlas_view: AtlasView
  declare _library_view: LibraryView
  declare _scene_editor_view: SceneEditorView
  declare _guest_view: GuestView
  declare _game_view: GameView
  declare _root_stack: Gtk.Stack
  declare _view_switcher_bar: Adw.ViewSwitcherBar
  declare _shell_stack: Adw.ViewStack
  declare _toast_overlay: Adw.ToastOverlay
  declare _kept_overlay: Adw.ToastOverlay
  declare _top_overlay: Adw.ToastOverlay
  declare _narrow: Adw.Breakpoint
  declare _connection_chip: Gtk.Box
  declare _way_back_line: Gtk.Revealer
  declare _way_back_label: Gtk.Label
  declare _way_back_button: Gtk.Button
  declare _connection_label: Gtk.Label

  private signals = new SignalScope()
  private readonly _toasts = new WindowToasts(this, {
    overlays: () => ({ toast: this._toast_overlay, kept: this._kept_overlay, top: this._top_overlay }),
    map: {
      isOnMap: () => this._router.currentView === 'map',
      canvas: () => this._engineCtl.engine,
      mapId: () => this._engineCtl.engine?.currentMapId ?? null,
      sheet: () => this._scene_editor_view.sheetDetent,
    },
    page: () => this._openPage(),
    thing: () =>
      JSON.stringify([this._openPage(), this._library_view.activeItemId, this._scene_editor_view.selectedPlacementId]),
    // On a phone the three destinations are tabs at the bottom, and World has the bar of the picked map above them.
    barsBelow: () => {
      const tabs = this._view_switcher_bar.reveal && this._root_stack.visibleChildName === 'shell'
      const mapBar = tabs && this._shell_stack.visibleChildName === 'world' && this._atlas_view.mapBar.revealed
      const isLibrary = this._shell_stack.visibleChildName === 'library'
      const isDetail = isLibrary && this._library_view.hasPushedPage()
      const isGame = this._shell_stack.visibleChildName === 'game'
      const isChoosing = this._library_view.choosingBars.some(({ isOn }) => isOn)
      return { tabs, mapBar, pageEndsThere: tabs && (isDetail || isGame), chosenBar: isLibrary && isChoosing }
    },
    isTextBoxOpen: () => this._engineCtl.engine?.getRuntimeSnapshot()?.dialogueOpen === true,
    peerName: () => this._session.connectedCollab()?.peerName ?? this._touchedBy,
    thingsCalled: (name) => thingsCalled(name, this._projectStore.data, this._projectStore.mapDatas()),
  })
  /**
   * The `win` action group, kept for the Control D-Bus interface to
   * enumerate + drive. `Adw.ApplicationWindow` (unlike
   * `Gtk.ApplicationWindow`) has no GActionMap that GtkApplication would
   * export over `org.gtk.Actions`, so external tooling reaches them
   * through Control.
   */
  private _winActions: Gio.SimpleActionGroup | null = null
  /**
   * The stateful actions whose state outlives the engine — re-pushed into
   * every freshly recreated engine by {@link _syncEngineUiState}. Without
   * that re-push the view flags silently reset (and a paused assistant
   * resumed) after any scene-editor exit + re-entry.
   */
  private _actions: StatefulWindowActions | null = null
  /**
   * The in-flight `maps-changed` reaction — loading an added map's file
   * and re-deriving the atlas world. `_createMap` chains its "and now
   * open it" onto this instead of the store event carrying a "this one
   * was mine" flag: the store broadcasts one vocabulary to every peer,
   * and only the peer that asked for the map wants to land on it.
   */
  private _mapsRefresh: Promise<void> = Promise.resolve()
  /**
   * The single owner of the active project + every project-level write
   * (entity library, sprite-sets, metadata) including persistence +
   * collab broadcast + inbound peer-op application. Controllers are
   * lenses over it; this window only handles the store events that need
   * window-owned resources (the live engine, map-file IO, dialogs).
   */
  private readonly _earlierDays = new EarlierDays()
  /** Everything that is written into the open game goes through here. */
  private readonly _gameFiles = keepingDays(DEFAULT_PROJECT_STORE_IO, this._earlierDays)
  private readonly _projectStore = new ProjectStore(this._gameFiles, new DeletedParts(deletedPartsDisk()))
  private readonly _sounds: SoundMaker<Gtk.Widget> = new SoundMaker<Gtk.Widget>({
    // Only somebody who wants a sound needs GStreamer's encoders.
    tools: () => import('../services/sound-files.gst.ts'),
    present: (request) => presentRecordSound(request, (samples, onEnd) => this._playRecording(samples, onEnd)),
    chooseFile: chooseSoundFile,
    nextName: (kind) => this._nextSoundName(kind),
    add: (kind, fileName, bytes, own) => this._projectStore.addSound(kind, fileName, bytes, own),
    report: (problem, fileName) => void this._toasts.showNotice(this._soundFileText(problem, fileName)),
  })
  /** While the app and not a person picks the page of the Library. */
  private _isLibraryOpening = false

  private get _loadedProject(): LoadedProject | null {
    return this._projectStore.project
  }
  /**
   * Single source of truth for the local AI assistant's presence,
   * identity and the user's pause switch. The engine only carries
   * push-down caches of these (it is disposed/recreated per scene);
   * networked human peers come from the live CollabSession awareness.
   */
  private readonly _assistantState = new AssistantStateService(
    // Translators: the name of the AI that helps to build the game.
    () => _('AI Assistant'),
  )
  /** What the running game remembers; the Game memory page reads it, only during a run. */
  private readonly _liveState = new LiveStateService(() => {
    const snap = this._engineCtl.engine?.getRuntimeSnapshot()
    return snap
      ? {
          flags: snap.flags,
          thingFlags: snap.thingFlags,
          placementStates: snap.placementStates,
          players: snap.players,
          bags: snap.bags,
          gold: snap.gold,
          equipped: snap.equipped,
          localPlayerId: snap.localPlayerId,
          saves: snap.saves,
        }
      : null
  })
  private _engineCtl = new EngineController(
    (engine) => {
      if (engine) this._scene_editor_view.setEngineWidget(engine, engine)
      else this._scene_editor_view.setEngineWidget(null)
    },
    () => {
      const engine = this._newEngine()
      // Who a test run saves as. Fixed for the window's lifetime, so
      // unlike the options it never has to be re-applied later.
      engine.setLocalPlayerId(this._playerId)
      engine.setCanQuit(true)
      return engine
    },
    () => this._loadedProject?.resource.data,
    (mapId) => this._loadedProject?.resource.maps.get(mapId)?.mapData,
    () => this._loadedProject?.editHistories,
  )
  private _newEngine(): Engine {
    const engine = new Engine()
    engine.setPlayerOptions(this._playerOptions)
    // Where the engine package's `assets/sounds` live, for `builtin:` sounds.
    engine.setSoundAssetRoot(APP_FILES.engine)
    return engine
  }
  /** The language runs speak; `undefined` = the project's default. */
  private _playLocale(): string | undefined {
    return chosenLocale(this._playerOptions, this._loadedProject?.resource.data?.languages)
  }
  // Map-file persistence (serialise MapData → source JSON, atlas
  // editor-data writes). Injected accessors read this window's live state;
  // the op plumbing for editor-data changes stays here (collab is the
  // window's concern).
  private _mapPersistCtl = new MapPersistenceController(
    {
      getMapResource: (mapId) => this._loadedProject?.resource.maps.get(mapId) ?? null,
      projectPath: () => this._loadedProject?.resource.path ?? '',
      collectPaintedTiles: (mapId) => this._collectPaintedTiles(mapId),
      isStroking: () => this._engineCtl.engine?.excalibur?.isStroking() ?? false,
      showSaveFailed: (part, mapId) =>
        part === 'edits'
          ? this._toasts.showNotice(this._mapNotSaved(mapId))
          : this._toasts.showToast(_('Could not save map position')),
      sendMapEditorDataChange: (mapId, editorData) =>
        this._session
          .connectedCollab()
          ?.sendProjectOp(({ peerId, seq }) => createMapEditorDataOp({ peerId, seq, mapId, editorData })),
    },
    this._gameFiles,
  )
  // AI-assistant presence + collaborators-bar roster + camera-follow +
  // the live-session awareness subscriptions. The window keeps thin
  // delegations for the Control plane's public API.
  private _collabPresenceCtl = new CollabPresenceController({
    getEngine: () => this._engineCtl.engine?.excalibur ?? null,
    getActiveCollab: () => this._session.connectedCollab(),
    assistantState: this._assistantState,
    setCollaboratorsOnView: (participants, followedPeerId) => {
      for (const view of this._rosterViews()) view.setCollaborators(participants)
      // The banner names a person, not a peer id, and the roster is
      // where names live — so it is resolved here, on the same pass,
      // and a rename reaches the banner without its own channel.
      this._scene_editor_view.setFollowing(
        participants.find((p) => p.peerId === followedPeerId)?.name ?? null,
        this._followedAway(followedPeerId),
      )
      // Same funnel, same inputs: the dots are the roster grouped by
      // where each person is, so whatever rebuilds one rebuilds both.
      this._pushPeerMarkers()
      // The single funnel every roster change already goes through.
      // Together shows the same people plus where they are, and
      // presence changes are not session-state changes — without this
      // the open dialog would keep a peer's old map on screen.
      this._session.refreshTogether()
    },
    showToast: (message) => this._toasts.showToast(message),
    // Follow travels between MAPS only. A peer who steps out to rename
    // a character is still followed and still says so in Together, but
    // dragging the whole shell to the Library behind the person's back
    // takes away the view they were working in to show them a list.
    // Maps are where the camera means anything anyway.
    goToPlace: (place) => {
      if (place.view !== 'map' || !place.id) return true
      // Nobody is taken out of their own run, and a new map can take longer than the word of who is on it.
      if (this._isTestRunOn() || !this._scenes.getScene(place.id)) return false
      // The map that was open last is still the current one on every other page.
      if (place.id === this._scenes.currentSceneId && this._router.currentView === 'map') return true
      this._scenes.open(place.id)
      return true
    },
  })
  private readonly _router = new ViewRouter({
    getRootStack: () => this._root_stack,
    getShellStack: () => this._shell_stack,
    getMode: () => (this._actions ? stringState(this._actions.mode) : null),
    // set_state (not change_state) so the change-state handler doesn't
    // re-enter: the view is already being set explicitly.
    setModeState: (mode) => this._actions?.mode.set_state(GLib.Variant.new_string(mode)),
    onLeaveSceneEditor: () => {
      // Leaving the map editor ends any pick in flight. The engine's half
      // of the arming dies with the scene, but the chrome's does not — so
      // without this, the next map opened would come up wearing the pick
      // banner and nothing would be listening for the tap.
      this._arrivals.abandon()
      // Each of these is about the map that was left.
      this._toasts.settle(Matter.EmptyMap, Matter.ThingInHand, Matter.PieceInHand, Matter.NotErased)
      this._newDoor.drop()
      this._playFromStart.leftMap()
      this._disposeEngine()
      if (this._atlasStale) this._rebuildAtlasWorld()
      // The engine is gone; a re-entry starts a fresh MapScene in editor
      // mode, so leaving "playing" set would cost an extra click.
      this._stopRun()
    },
  })
  private readonly _playFromStart: PlayFromStart = new PlayFromStart({
    view: () => this._router.currentView,
    playing: () => this._isTestRunOn(),
    mapIsUp: () => this._engineCtl.engine?.currentMapId != null,
    setView: (view) => this._router.setView(view),
    currentMapId: () => this._scenes.currentSceneId,
    project: () => {
      const data = this._projectStore.data
      return data ? { startMapId: this._projectStore.startMapId(), hasHero: !!resolvePlayerCharacter(data) } : null
    },
    openMap: (mapId, ready) => this._scenes.open(mapId, ready),
    hasMap: (mapId) => !!this._scenes.getScene(mapId),
    reportNoStartMap: () => this._toasts.showToast(_('Choose a start map first')),
    reportNoHero: () => this._toasts.showToast(_('Choose a hero first')),
  })
  private readonly _places: MapPlaces = new MapPlaces({
    engine: () => this._engineCtl.engine,
    projectPath: () => this._loadedProject?.projectPath ?? null,
    activeLayerId: () => this._scene_editor_view.chosenLayerId,
    following: () => this._collabPresenceCtl.followedPeerId != null,
  })
  /** How this person likes the long lists; nobody else sees it. */
  private readonly _listMemory: ListMemory = storedListMemory(() => this._loadedProject?.projectPath ?? null)
  private readonly _scenes: SceneNavigator = new SceneNavigator({
    getProject: () => this._loadedProject,
    reportMapMissing: (mapId) => {
      const missing = this._loadedProject?.resource.missingMaps().find((map) => map.mapId === mapId)
      if (missing) presentMapDidNotOpen(this, missing)
      else this._toasts.showToast(_('Map not found'))
    },
    leaveUnopenedMap: (scene) => {
      this._places.ask(scene.id, null)
      // Lets go of the engine too: the next map gets a new one.
      this._router.setView('world')
      this._atlas_view.focusScene(scene.id)
      presentMapDidNotOpen(this, { name: scene.name }, () => this._scenes.open(scene.id))
    },
    showSceneEditorPage: () => this._router.setView('map'),
    // Both scene hooks announce the move: opening a map and being
    // walked through a door by the engine are the same relocation to a
    // peer, and the router only sees the first of the two.
    setScene: (scene) => {
      this._newDoor.drop()
      this._scene_editor_view.setScene(scene)
      this._listMemory.use('maps', scene.id)
      this._broadcastPlace()
    },
    sceneRenamed: (scene) => this._scene_editor_view.nameScene(scene),
    followScene: (scene) => {
      this._scene_editor_view.followScene(scene)
      this._broadcastPlace()
      this._refreshMapList()
    },
    ensureEngineForMap: (projectPath, sceneId) => {
      this.saveEdits()
      return this._engineCtl.ensureForMap(projectPath, sceneId)
    },
    onEngineReady: () => {
      this._syncEngineUiState()
      const sceneId = this._scenes.currentSceneId
      if (sceneId && this._loadedProject) this._places.show(this._loadedProject, sceneId)
      this._collabPresenceCtl.engineUp()
      const map = sceneId ? this._loadedProject?.resource.maps.get(sceneId)?.mapData : undefined
      this._missingPictures.mapOpened((map?.spriteSets ?? []).map(({ id }) => id))
    },
    populateInspector: async (project, sceneId) => {
      const layerId = this._places.remembered(sceneId)?.layerId
      await this._scene_editor_view.populateFromProject(project, sceneId, layerId)
      this._places.arrive(sceneId, !this._playFromStart.isOnTheWay)
      this._beginMap(sceneId)
      this._refreshMapList()
      this._refreshFirstSteps()
    },
    refreshAtlasWorld: (project) =>
      this._atlas_view.setWorld(project.scenes, project.teleports, project.resource, project.projectPath),
  })
  /**
   * REDESIGN § 6.2's "Goes to" flow: the picker, the trip to the target
   * map in pick mode, the optional door back, the trip home and the
   * write. The flow is a service so none of that sequencing
   * lives in this window; what stays here is what only the
   * window has — the dialog, the navigator, the live map data and the
   * toast surface.
   */
  private readonly _arrivals = new ArrivalFlow({
    standingRoom: (mapId, tile) => this._roomOn(mapId, (map, library) => standingRoom(map, library, tile)),
    doorRoom: (mapId, tile, definition, without) =>
      this._roomOn(mapId, (map, library) => doorRoom(map, library, tile, definition, without)),
    freeArrival: (mapId, tile, without) =>
      this._roomOn(mapId, (map, library) => freeArrival(map, library, tile, without)) ?? tile,
    wayBackOf: (mapId, door) => this._loadedDoorBack(mapId, door),
    doorTo: (targetMapId, mapId, without) => this._doorTo(targetMapId, mapId, without),
    takeOff: (thing) => this._projectStore.takeOffMap(thing),
    askForMap: ({ mapId, question, door, home }, onChoose) => {
      const project = this._loadedProject
      if (!project) return
      if (question.kind !== 'arrival') return this._askWhichMap(home, question, onChoose)
      presentDoorTargetDialog(
        this,
        {
          maps: this._doorTargetOptions().map((map) => {
            if (!door || mapId === null || map.id === mapId) return map
            const old = this._loadedDoorBack(mapId, door)
            const there = this._doorTo(mapId, map.id, old?.mapId === map.id ? old.placement.id : undefined)
            return { ...map, wayBack: there?.name ?? null }
          }),
          projectResource: project.resource,
          currentTargetMapId: question.targetMapId,
          doorBack: !door ? 'none' : mapId !== null && this._wayOut(mapId, door) ? 'offered' : 'no-room',
          room: door && mapId !== null ? this._roomOption(mapId, door, onChoose) : null,
        },
        onChoose,
        (choose) => void this._presentNewMapAsync(choose),
      )
    },
    // `open` and not the engine's `map-loaded`: that event fires before
    // the inspector is populated, so a flow resuming on it would read
    // the map it just left.
    openMap: (mapId, onReady) => this._scenes.open(mapId, onReady),
    armPick: (request) => this._engineCtl.engine?.excalibur?.armArrivalPick(request),
    armWay: (way) =>
      this._engineCtl.engine?.excalibur?.armWay(
        way && {
          askId: way.askId,
          preview: { ownerId: way.ownerId, walks: way.question.walks, flags: way.question.flags },
          start: null,
          before: [],
        },
      ),
    drawnSteps: () => {
      const draft = this._engineCtl.engine?.excalibur?.getPendingWay()
      return draft ? drawnSteps(draft) : []
    },
    undoWay: () => void this._engineCtl.engine?.excalibur?.undoWay(),
    showWay: ({ who }, did) => {
      this._scene_editor_view.showWay(who, did)
      this._refreshHistory()
    },
    setPicking: (question) => {
      this._scene_editor_view.setPicking(question)
      this._refreshHistory()
    },
    placeInline: (definition, tile) => this._scene_editor_view.placeInlineObject(definition, tile),
    joinNewestStep: (mapId, command) => this._engineCtl.engine?.excalibur?.joinNewestStep(mapId, command),
    reportMade: (mapId, isSet) => {
      const step = isSet ? this._engineCtl.engine?.excalibur?.nextStep('undo') : null
      if (!step) {
        this._projectStore.removeMap(mapId)
        this._toasts.showToast(_('Could not set where this door leads'))
        return
      }
      this._roomsMade.made(step, mapId)
      this._toasts.offer(_('There is a room behind this door now.'), _('Open the room'), () => this._scenes.open(mapId))
    },
    reportDoorBackFailed: (hasRoom) =>
      this._toasts.showToast(
        hasRoom
          ? _('No door back: every layer there is locked or hidden')
          : _('No room for a door back — place it by hand'),
      ),
  })

  /** Undo and redo belong to the map, and undo to the way of a walk while one is drawn. */
  private _refreshHistory(): void {
    const engine = this._engineCtl.engine?.excalibur
    const drawing = engine?.getPendingWay() != null
    this._actions?.undo.set_enabled(drawing ? !!engine?.canUndoWay() : engine?.nextStep('undo') != null)
    this._actions?.redo.set_enabled(!drawing && engine?.nextStep('redo') != null)
  }

  /** The map a walk or a place is shown on: the one it is on, or the one somebody picks of several. */
  private _askWhichMap(
    home: ActionHome | undefined,
    question: Exclude<ActionMapQuestion, { kind: 'arrival' }>,
    onChoose: (choice: MapChoice) => void,
  ): void {
    const project = this._loadedProject
    if (!project || !home) return
    const maps = [...project.resource.maps.values()].flatMap(({ mapData }) => (mapData ? [mapData] : []))
    const choose = (targetMapId: string): void =>
      onChoose({
        targetMapId,
        addDoorBack: false,
        ownerId: ownerOn(
          home,
          maps.find(({ id }) => id === targetMapId),
        ),
      })
    const known = mapsToShowOn(home, question, maps)
    const offered = this._doorTargetOptions().filter(({ id }) => known.length === 0 || known.includes(id))
    if (offered.length === 1) {
      choose(offered[0].id)
      return
    }
    presentDoorTargetDialog(
      this,
      {
        maps: offered,
        projectResource: project.resource,
        currentTargetMapId: null,
        doorBack: 'none',
        title: _('On which map?'),
      },
      ({ targetMapId }) => choose(targetMapId),
      null,
    )
  }

  private _roomOn<T>(mapId: string, look: (map: MapResource, library: EntityDefinition[]) => T): T | null {
    const resource = this._loadedProject?.resource
    const map = resource?.maps.get(mapId)
    return map?.mapData ? look(map, resource?.data?.entityLibrary ?? []) : null
  }

  private _loadedDoorBack(mapId: string, door: DoorInfo): PlacedThing | null {
    return wayBackOf({ mapId, ...door }, this._loadedProject?.resource.maps.get(door.teleport.targetMapId ?? ''))
  }

  private _doorTo(targetMapId: string, mapId: string, without?: string): ReturnType<typeof doorTo> {
    return this._roomOn(mapId, (map, library) => doorTo(targetMapId, map, library, without))
  }

  private _wayOut(mapId: string, { tile, teleport }: DoorInfo): ReturnType<typeof wayOutOfDoor> {
    const room = this._roomOn(mapId, (map, library) => standingRoom(map, library, tile))
    return room && wayOutOfDoor(room, teleport.facing)
  }

  private _collectPaintedTiles(mapId: string): boolean | undefined {
    return this._engineCtl.engine?.excalibur?.gameProjectResource?.getMapResource(mapId)?.syncShadowToMapData()
  }

  private _roomFor(mapId: string, door: DoorInfo): ReturnType<SceneEditorView['roomFor']> {
    // The walls around the door say which room it is, and they can be painted a moment ago.
    this._collectPaintedTiles(mapId)
    return this._scene_editor_view.roomFor(door)
  }

  /** "Make a room inside" for a door of the open map; `null` where the hero could not come back out. */
  private _roomOption(mapId: string, door: DoorInfo, onChoose: (choice: MapChoice) => void): DoorRoomOption | null {
    const out = this._wayOut(mapId, door)
    const offer = out && this._roomFor(mapId, door)
    if (!offer) return null
    const { room, paintable, belongs } = offer
    const make = (): void => {
      const made = this._projectStore.addMap(_(room.name), (id, name, slot) =>
        roomMap(offer, { definition: door.definition, mapId, out }, { id, name, slot, layerName: _('Ground') }),
      )
      if (!made) return
      void this._mapsRefresh.then(() =>
        onChoose({ targetMapId: made, addDoorBack: false, arrival: { tile: room.arrival, facing: 'up' } }),
      )
    }
    return { about: _(room.about), picture: paintable, isFirst: belongs, make }
  }

  private readonly _roomsMade = new RoomsMade(this._projectStore, (name) =>
    this._toasts.showToast(
      // Translators: said after an undo; %s is the name of a map.
      _('“%s” is still there, because something was changed in it.').replace('%s', () => name),
    ),
  )

  /** One step back or forward, with the room that came with it, or the thing that was deleted in the Library. */
  private _step<T>(which: 'undo' | 'redo', go: () => T, origin?: string): T {
    const next = (way: typeof which) => this._engineCtl.engine?.excalibur?.nextStep(way) ?? null
    // A stroke that is still being drawn is a step of its own and goes first. The assistant leaves it alone.
    if (origin === undefined) this._engineCtl.engine?.excalibur?.finishStroke()
    const step = next(which)
    if (which === 'redo') this._roomsMade.beforeRedo(step)
    const done = stepWithDeletion(this._projectStore, which, step, go)
    if (step && next('redo') === step) this._roomsMade.undone(step)
    return done
  }

  /** Ask where a door on the open map leads; silent for anything that is no door. */
  private _askWhereDoorGoes(placementId: string): void {
    const asker = this._doorAsker(placementId)
    if (asker) this._arrivals.start(asker)
  }

  /** A room for this door alone, without the dialog: the message about it said already what there is to choose. */
  private _makeOwnRoom(placementId: string): void {
    const asker = this._doorAsker(placementId)
    if (!asker) return
    const option = this._roomOption(asker.mapId, asker.door, (choice) => this._arrivals.choose(asker, choice))
    if (option) option.make()
    else this._arrivals.start(asker)
  }

  private _doorAsker(placementId: string): (ArrivalAsker & { mapId: string; door: DoorInfo }) | null {
    const mapId = this._scenes.currentSceneId
    const door = this._scene_editor_view.doorAt(placementId)
    if (!mapId || !door) return null
    return {
      mapId,
      question: { kind: 'arrival', targetMapId: door.teleport.targetMapId ?? null },
      door,
      leave: () => {},
      answer: (answer) =>
        answer.kind === 'arrival' &&
        this._scene_editor_view.pointDoorAt(placementId, answer.mapId, answer.tile, answer.facing),
      comeBack: (then) => {
        this._selectPlacement(placementId)
        this._scene_editor_view.reopenSheet()
        then()
      },
      reportCancelled: () => this._toasts.showToast(_('Left the door as it was')),
      reportSet: (answer, moved, back) => {
        if (answer.kind !== 'arrival') return
        const text = moved
          ? _('Nobody can stand there. The door leads to the nearest free place.')
          : _('This door now leads to “%s”').replace('%s', () => this._mapNameOf(answer.mapId))
        if (!back) return this._toasts.showToast(text)
        const more = back.isNew ? _('A new door there leads back.') : _('A door there leads back already.')
        this._toasts.offer(`${text.replace(/\.$/, '')}. ${more}`, _('Show me'), () =>
          this._focusPlacement(back.mapId, back.placementId),
        )
      },
      reportFailed: () => this._toasts.showToast(_('Could not set where this door leads')),
    }
  }

  /** Asks about a door as soon as it stands on the map, also about one that came with a piece. */
  private readonly _newDoor = new NewDoorQuestion({
    library: () => this._projectStore.data?.entityLibrary ?? [],
    placementNow: (placementId) => this._scene_editor_view.placementNow(placementId),
    maps: () => [...(this._loadedProject?.resource.maps.values() ?? [])].flatMap(({ mapData }) => mapData ?? []),
    hasRoomToOffer: (placementId) => {
      const mapId = this._scenes.currentSceneId
      const door = mapId && this._scene_editor_view.doorAt(placementId)
      return !!door && this._wayOut(mapId, door) !== null && !!this._roomFor(mapId, door)?.belongs
    },
    show: (placementId, question) =>
      question === 'leads-nowhere'
        ? this._toasts.offer(
            _('Where does this door lead?'),
            _('Choose…'),
            () => this._askWhereDoorGoes(placementId),
            0,
          )
        : this._toasts.offer(
            // Translators: said after a copy of a house was put down; “the first” is the house it was copied from.
            _('This door leads into the same room as the first.'),
            _('Make its own room'),
            () => this._makeOwnRoom(placementId),
            0,
          ),
    // Not now: the stroke that put it down is still being drawn.
    emptyTheHand: () =>
      this._afterFrame(() => {
        // It lies there now: too late to leave anything out of it.
        this._toasts.settle(Matter.PieceInHand)
        this._putToolAway()
      }),
  })

  private _putToolAway(): void {
    this._actions?.tool.change_state(GLib.Variant.new_string('select'))
  }

  private _afterFrame(then: () => void): void {
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      then()
      return GLib.SOURCE_REMOVE
    })
  }

  private _knownThing(placement: ObjectPlacement): KnownThing {
    const definition = resolvePlacementDefinition(placement, this._projectStore.data?.entityLibrary ?? [])
    const mapId = readDoorTeleport(definition?.components)?.targetMapId
    return { name: definition?.name ?? _('Thing'), leadsTo: mapId ? this._mapNameOf(mapId) : null }
  }

  private _selectPlacement(placementId: string): void {
    this._engineCtl.engine?.setSelectedPlacements([placementId])
    this._scene_editor_view.highlightPlacement(placementId)
  }

  /** Ask on a map what an action wants to know, wherever its list is. */
  private _askOnMap(home: ActionHome, ask: ActionMapAsk): void {
    const store = this._projectStore
    this._arrivals.start(
      actionAsker(home, ask, {
        entity: (id) => store.findEntity(id),
        storeEntity: (entity, from) => void store.upsertEntity(entity, 'game', from),
        routine: (id) => store.routines().find((routine) => routine.id === id) ?? null,
        storeRoutine: (routine, from) => void store.upsertRoutine(routine, from),
        answerPlacement: (placementId, place, answer) =>
          this._scene_editor_view.answerAction(placementId, place, answer),
        itemActions: () => this._game_view.itemActions(),
        setItemActions: (actions) => this._game_view.setItemActions(actions),
        show: (at, place, then) => this._showAction(at, place, then),
        keepItemForm: (form, place) => this._game_view.keepItemForm(form, place),
        reportCancelled: () => void this._toasts.showToast(_('Left it as it was')),
        reportSet: (answer, offer, moved) => {
          const message = moved
            ? _('Nobody can stand there. It leads to the nearest free place.')
            : this._wordsForAnswer(answer)
          if (offer) this._toasts.showUndoToast(message, offer)
          else this._offerStepBack(message)
        },
        reportFailed: () => void this._toasts.showToast(_('That did not work: it is not there any more.')),
      }),
    )
  }

  private _wordsForAnswer(answer: MapAnswer): string {
    switch (answer.kind) {
      case 'arrival':
        return _('It now leads to “%s”').replace('%s', () => this._mapNameOf(answer.mapId))
      case 'look':
        return _('The camera looks there now')
      case 'way':
        return _('The new way is set')
    }
  }

  /** Go to the page or dialog `home` names and open what asked at `place` there. */
  private _showAction(home: ActionHome, place: AskingPlace, then: () => void): void {
    switch (home.kind) {
      case 'placement':
        this._selectPlacement(home.placementId)
        this._scene_editor_view.revealAction(place, then)
        return
      case 'entity': {
        const { castView, objectsView } = this._library_view
        const entity = this._projectStore.findEntity(home.id)
        const isCharacter = !!entity && isCharacterEntity(entity)
        this._showLibrary(isCharacter ? 'characters' : 'things')
        if (isCharacter) castView.focusCharacter(home.id)
        else objectsView.focusObject(home.id)
        ;(isCharacter ? castView : objectsView).revealAction(place, then)
        return
      }
      case 'routine':
        this._router.setView('game')
        if (place) this._game_view.showRoutineAction(home.id, place, then)
        return
      case 'item':
        this._router.setView('game')
        if (place) this._game_view.showItemAction(home, place, then)
    }
  }

  private readonly _session = new SessionCoordinator({
    // The gjs Engine widget wraps the same core `@pixelrpg/engine` Engine
    // the CollabSession expects, so this is an unwrap, not a cast.
    getEngine: () => (this._engineCtl.phase === 'up' ? (this._engineCtl.engine?.excalibur ?? null) : null),
    isEngineComing: () => this._engineCtl.phase === 'coming',
    getProject: () => this._projectStore.resource,
    showToast: (message) => {
      const toast = this._toasts.showToast(message)
      return () => this._toasts.takeAway(toast)
    },
    showNotice: (message, button) => this._toasts.showSessionNotice(message, button),
    showGameNotice: (message, button) => void this._toasts.showFriendsDeed(message, button),
    getProjectName: () => (this._loadedProject ? gameName(this._loadedProject) : null),
    getProjectPath: () => this._loadedProject?.projectPath ?? null,
    getParentWindow: () => this,
    getDisplay: () => this.get_display(),
    addDiscoveredService: (service) => this._welcome_view.addDiscoveredService(service),
    removeDiscoveredService: (name) => this._welcome_view.removeDiscoveredService(name),
    leaveGame: (join) => this._projects.leave('other-game', join),
    playAlong: (target) => this._playAlong(target),
    saveOpenGame: () => this.saveOrTell() === null,
    storeEdits: () => {
      this._mapPersistCtl.flush()
      return !this._projectStore.unsaved && this._mapPersistCtl.unsaved === null
    },
    openSharedCopy: (path) => this._projects.loadSandbox(path),
    getMapInView: () => (this._router.currentView === 'map' ? this._scenes.currentSceneId : null),
    showMap: (mapId) => {
      const isThere = this._scenes.getScene(mapId) != null
      if (isThere) this._scenes.open(mapId)
      return isThere
    },
    setStoreCollabSession: (collab) => this._projectStore.setCollabSession(collab),
    setConnectionIndicator: (indicator, who) => this._applyConnectionIndicator(indicator, who),
    showWayBack: (back) => {
      this._way_back_line.set_reveal_child(back !== null)
      if (back) this._way_back_label.set_label(notConnected(back))
      const missing = back && { name: back.who ?? '', words: notConnected(back) }
      for (const view of this._rosterViews()) view.setMissing(missing)
    },
    askWayBack: (back, isShared) => askWayBack(this, back, isShared),
    setPresenceSession: (collab) => {
      // “The connection broke” is not true any more once somebody is back.
      if (collab) this._toasts.dismissSessionNotice()
      this._collabPresenceCtl.attachSession(collab)
      // A session opens with the user already somewhere — usually deep
      // in a map — and nothing navigates afterwards, so the first
      // announce has to be pushed rather than waited for.
      this._broadcastPlace()
    },
    getParticipants: () => this._collabPresenceCtl.getParticipants(),
    getPeerLocations: () => this._peerLocations(),
    getFollowedPeerId: () => this._collabPresenceCtl.followedPeerId,
    toggleFollow: (peerId) => this._collabPresenceCtl.onParticipantActivated(peerId),
    getWaiting: () => this._runDoor.waiting,
    letGo: (seat) => this._runDoor.letGo(seat),
    getPlayers: () => this.players,
    isAssistantPaused: () => this._assistantState.paused,
    // Through the action, not `_assistantState.setPaused`: the action's
    // `change-state` is what also tells the engine and the four roster
    // chips, so a direct write would pause the AI on Together's row and
    // nowhere else.
    setAssistantPaused: (paused) => this._actions?.assistantPaused.change_state(GLib.Variant.new_boolean(paused)),
    askName: () => this._nameAsker.ask(this, this._collabIdentity),
    gameShared: () => this._gameName.shared(),
    getIdentity: () => this._collabIdentity,
  })
  private readonly _missingPictures = new MissingPictures({
    project: () => this._projectStore,
    canvas: () => this._engineCtl.engine,
    report: (missing) => {
      const label =
        missing.length === 1
          ? _('The picture “%s” did not load').replace('%s', () => missing[0].name)
          : ngettext('%d picture did not load', '%d pictures did not load', missing.length).replace(
              '%d',
              String(missing.length),
            )
      const toast = new Adw.Toast({
        // A plain title is cut off on a phone, and the name is the point of it.
        customTitle: new Gtk.Label({
          label,
          wrap: true,
          wrapMode: Pango.WrapMode.WORD_CHAR,
          // The toast takes the natural width: this is what leaves room for the button at 360 px.
          maxWidthChars: 16,
          xalign: 0,
          cssClasses: ['heading'],
        }),
        buttonLabel: _('Try again'),
        actionName: 'win.retry-pictures',
        timeout: 10,
      })
      this._toasts.about(Matter.MissingPictures, () => {
        this._toasts.addToast(toast)
        return toast
      })
    },
    withdraw: () => this._toasts.settle(Matter.MissingPictures),
    picturesBack: (count) => {
      this._toasts.showToast(ngettext('The picture is back', 'The pictures are back', count))
      this._gameCtl?.refresh()
      this._rebuildAtlasWorld()
      const [project, sceneId] = [this._loadedProject, this._scenes.currentSceneId]
      if (project && sceneId && this._router.currentView === 'map') {
        void this._scene_editor_view.populateFromProject(project, sceneId)
      }
    },
  })
  private readonly _projects = new ProjectLifecycle({
    saveOrTell: () => this.saveOrTell(),
    askToLeave: (lost, way) =>
      new Promise((resolve) => {
        this._askBeforeLeaving(lost, way, { onLeave: () => resolve(true), onStay: () => resolve(false) })
      }),
    getWindow: () => this,
    showToast: (message) => {
      const toast = this._toasts.showToast(message)
      return () => this._toasts.takeAway(toast)
    },
    showNotice: (message) => void this._toasts.showNotice(message),
    offerStartFresh: (message, startFresh) => {
      const toast = this._toasts.showStartFreshToast(message, startFresh)
      return () => this._toasts.takeAway(toast)
    },
    offerEarlier: (message, path, onLeft) => {
      if (!this._earlierDays.hasAny(path)) return false
      offerEarlierDays(this, message, () => this._presentEarlierDays(path, onLeft), onLeft)
      return true
    },
    setProject: (project) => {
      this._mapPersistCtl.forget()
      this._earlierDays.open(project?.projectPath ?? null)
      this._projectStore.setProject(project)
      this._session.gameChanged()
      // Now, and not only on the way in: the page shown until then would be filled first.
      this._openLibraryPage()
      this._atlas_view.refreshSelectedMusic()
    },
    adoptProject: (project) => {
      this._atlas_view.setWorld(project.scenes, project.teleports, project.resource, project.projectPath)
      this._scenes.setScenes(project.scenes)
      // A fresh project has no atlas selection yet, so this lands the
      // four selection-driven map verbs on insensitive.
      this._refreshMapActions()
    },
    // A fresh project starts on the card overview, not a stale detail page
    // left over from the previous one.
    resetViews: () => {
      this._library_view.resetToOverview()
      this._game_view.resetToOverview()
    },
    setShareEnabled: (enabled) => this._actions?.share.set_enabled(enabled),
    showAtlas: () => this._router.setView('world'),
    openMap: (mapId) =>
      this._scenes.open(mapId, () => {
        this._scene_editor_view.frameMap()
        this._scene_editor_view.armPaint(NEW_GAME_BRUSH_TILE)
        this._scene_editor_view.startCoachMarks(this._coachMarks)
      }),
    openFirstSteps: (projectPath) => {
      this._firstSteps.open(projectPath)
      this._refreshFirstSteps()
      const { mapId } = this._firstSteps
      // Without the tips of a new game: the card says what to do here.
      if (mapId) this._scenes.open(mapId)
      return mapId !== null
    },
    showWelcome: () => {
      // Here and not when a project opens: every row reads its whole project
      // for the picture, which would take the time from the one being opened.
      this._showGames()
      this._router.setView('welcome')
    },
    invalidateEngine: () => this._engineCtl.invalidateCache(),
    disposeEngine: () => this._disposeEngine(),
    leaveSession: () => this._session.leave(),
    detachCollab: () => this._projectStore.setCollabSession(null),
  })
  private readonly _shelf = new GameShelf({
    getWindow: () => this,
    showNotice: (message) => void this._toasts.showNotice(message),
    showDeleted: (message, offer) => this._toasts.showDeleted(message, offer),
    refresh: () => {
      this._showGames()
      this._toasts.somethingChanged()
    },
  })
  /**
   * Per-mode controllers — thin lenses over the shared {@link ProjectStore}.
   * Constructed in `vfunc_map`, once the template-instantiated views are
   * reachable.
   */
  private _castCtl: CastController | null = null
  private _objectsCtl: ObjectsController | null = null
  private _tilesCtl: TilesController | null = null
  private _gameCtl: GameController | null = null

  private _fullView = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'ApplicationWindow',
        Template,
        InternalChildren: [
          'welcome_view',
          'atlas_view',
          'library_view',
          'scene_editor_view',
          'guest_view',
          'game_view',
          'root_stack',
          'view_switcher_bar',
          'shell_stack',
          'toast_overlay',
          'kept_overlay',
          'top_overlay',
          'narrow',
          'connection_chip',
          'way_back_line',
          'way_back_label',
          'way_back_button',
          'connection_label',
        ],
        Properties: {
          // Single source of truth for inspector visibility. Each view's
          // own `show-inspector` is bound bidirectionally to this in the
          // constructor, so toggling the inspector in World keeps it
          // visible after navigating to the map editor (or vice-versa).
          // Before, each view held an independent state + had different
          // defaults, so a fresh sidebar would auto-open on view switch
          // every time.
          //
          // Defaults closed: the user opens what they want from the
          // floating toggles. Removing the auto-open avoids the "wait
          // why did the inspector appear" surprise the user flagged.
          'show-inspector': GObject.ParamSpec.boolean(
            'show-inspector',
            'Show inspector',
            'Whether the right inspector sidebar is visible (shared across all views)',
            GObject.ParamFlags.READWRITE,
            false,
          ),
          low: GObject.ParamSpec.boolean(
            'low',
            'Low',
            'Whether there is little height, as on a phone on its side; the style class of the same name follows it',
            GObject.ParamFlags.READWRITE,
            false,
          ),
          // Mirror of the app tier (`UiTierService.full-view`), pushed
          // into every view's own `full-view` so Blueprint leaves can
          // write `visible: bind template.full-view;`.
          'full-view': GObject.ParamSpec.boolean(
            'full-view',
            'Full view',
            'Whether the editor shows everything (Full view) or the Simple-view subset',
            GObject.ParamFlags.READWRITE,
            false,
          ),
        },
      },
      ApplicationWindow,
    )
  }

  constructor(
    application: Adw.Application,
    private readonly _uiTier: UiTierService,
    private readonly _editorDefaults: EditorDefaultsService,
    private readonly _collabIdentity: CollabIdentityService,
    private readonly _coachMarks: CoachMarksService,
    /**
     * Who the person here is in a game's save record
     * (`players[playerId]`) — supplied by the application, which read it
     * from GSettings. `undefined` leaves the engine on its own default.
     * See `docs/concepts/save-record.md`.
     */
    private readonly _playerId: string | undefined,
    /** How the person here plays (device config); every engine and the sound previews follow it. */
    private readonly _playerOptions: PlayerOptionsService,
  ) {
    super({ application })
    rememberLastFocus(this)
    quitOverDialogs(this, () => application.activate_action('quit', null))
    speakInDialogs(this, () => this._toasts.dialogChanged())
    keepOutOfFields(this)
    this._projectStore.setAudioSettings(this._playerOptions)
    this._scene_editor_view.memoryWriter.playLocale = () => this._playLocale()
    this._installActions()
    this._attachShellSwitchers()
    this._shareSidebarState()
    this._shareFullView()
    this._wireCollabIdentity()
    this._wireJoinIntent()
    this._engineCtl.on('phase-changed', (phase) => {
      this._session.engineChanged()
      if (phase === 'up') this._collabPresenceCtl.engineUp()
    })
    // The map on the screen: the window's own copy gets the paint later.
    const mapOnScreen = (mapId: string) =>
      this._engineCtl.engine?.excalibur?.gameProjectResource?.getMapResource(mapId) ?? null
    const groundOnWater = new GroundOnWaterHint({
      map: mapOnScreen,
      canSwim: () => this._isSystemOn(SWIMMING),
      say: (ground) => this._offerToWalkOn(ground),
    })
    const waterHint = new WaterHint(this._coachMarks, {
      tile: (mapId, tileX, tileY) => {
        const map = mapOnScreen(mapId)
        return map ? tilePropertiesAt(map, tileX, tileY) : undefined
      },
      canSwim: () => this._isSystemOn(SWIMMING),
      say: (canSwim) => this._sayWhatWaterDoes(canSwim),
    })
    wireEngineEvents(this._engineCtl, {
      showToast: (message) => this._toasts.showToast(message),
      tileTapped: () => {
        if (!this._scene_editor_view.lacksThing) return
        this._scene_editor_view.offerThings()
        this._toasts.showToast(
          forInput(this, {
            mouse: _('First choose a thing, then click the map'),
            finger: _('First choose a thing, then tap the map'),
          }),
        )
      },
      setZoom: (zoom) => this._scene_editor_view.setZoom(zoom),
      setCursorTile: (tileX, tileY) => this._scene_editor_view.setCursorTile(tileX, tileY),
      setHistoryEnabled: (canUndo, canRedo) => {
        // A friend may edit the map while a way is drawn on it.
        if (this._arrivals.picking) this._refreshHistory()
        else {
          this._actions?.undo.set_enabled(canUndo)
          this._actions?.redo.set_enabled(canRedo)
        }
        // `mapEdited` comes before the step is off the stack, and a message may say what that step did.
        this._somethingChanged()
        // An undo may have taken back the only use of a flag "New…" just made.
        if (canRedo) this._projectStore.pruneUnusedPickerFlags()
        this._scheduleLayerRecount()
      },
      adoptPickedTile: (globalTileId, terrainId) => {
        // A cell a brush drew hands back the brush, not the edge piece
        // the finger happened to land on. Falls through to the tile when
        // the terrain belongs to a sheet that is not the open one.
        if (!terrainId || !this._scene_editor_view.selectTerrainBrush(terrainId)) {
          this._scene_editor_view.selectTileByGlobalId(globalTileId)
        }
        this._paintWithPicked()
      },
      adoptPiece: (taken) => {
        const { stamp } = taken
        const words = takenWords(taken, (placement) => this._knownThing(placement))
        const bare = stamp && withoutThings(stamp)
        const adopt = (piece: TileStamp, instead?: TileStamp) => {
          this._scene_editor_view.adoptPiece(piece, { instead })
          this._paintWithPicked()
        }
        this._toasts.settle(Matter.PieceInHand)
        if (words)
          this._toasts.about(Matter.PieceInHand, () =>
            bare
              ? this._toasts.offer(words, _('Leave out'), () => adopt(bare, stamp), 10)
              : this._toasts.showToast(words),
          )
        if (stamp) adopt(stamp)
      },
      bringSheets: (mapId, spriteSetIds) => {
        this._projectStore.attachSheets(mapId, spriteSetIds)
        const project = this._loadedProject
        if (project) void this._scene_editor_view.refreshTilesets(project, mapId)
      },
      layerFor: ({ mapId, plane }) => {
        const layers = this._loadedProject?.resource.maps.get(mapId)?.mapData?.layers
        return layers ? this._layerDraft(layers, plane, () => _('Above')) : null
      },
      pieceLaid: ({ mapId, ...laid }) => this._sayHowLaid(mapId, laidWords(laid), laid.sheetGone),
      thingNotErased: (placementId) => this._offerToDelete(placementId),
      mapEdgeDragged: (change) => {
        const mapId = this._scenes.currentSceneId
        // With nothing to lose agreed to, whatever would go is asked about first.
        if (mapId) this._changeMapSize(mapId, { change, loss: { things: 0, tiles: 0, zones: 0 } })
      },
      selectPlacement: (placementId, quiet) => {
        this._scene_editor_view.highlightPlacement(placementId)
        if (placementId && !quiet) this._scene_editor_view.revealForSelection()
      },
      selectionEmptied: () => this._scene_editor_view.dropEmptiedSelection(),
      selectionMade: () => this._scene_editor_view.followSelection(),
      requestPlacementContext: (screenX, screenY) => this._scene_editor_view.showPlacementMenu(screenX, screenY),
      requestGroundContext: (asked) => this._openGroundMenu(asked),
      placementMoved: (placementId, moved) => {
        if (moved) this._scene_editor_view.placementMoved(placementId)
        // The only refusals are a padlocked layer, a tile off the map
        // and the tile it already sits on — all three are the user's
        // tap, not an error, so a toast is the whole response.
        else this._toasts.showToast(_('That one cannot move there.'))
      },
      roundStopTapped: (placementId, done) => {
        if (done) this._scene_editor_view.roundStopTapped(placementId)
        else this._toasts.showToast(_('Its layer is locked.'))
      },
      wayTapped: (askId, did) => this._arrivals.wayTapped(askId, did),
      arrivalPicked: (request) => this._arrivals.arrivalPicked(request),
      setLayerFlag: (layerId, flag, value) => this._scene_editor_view.setLayerFlag(layerId, flag, value),
      refreshLayers: () => this._refreshLayers(),
      endingReached: () => this._gameName.endReached(),
      friendsWorkKept: (work) => this._scene_editor_view.sayStep(this._keptText(work)),
      activeZoneChanged: () => this._scene_editor_view.refreshZones(),
      mapEdited: (mapId) => {
        this._scene_editor_view.refreshZones()
        this._toasts.settle(Matter.EmptyMap)
        this._mapPersistCtl.markEdited(mapId)
        this._somethingChanged()
        this._atlasStale = true
      },
      commandDone: (mapId, command, origin, how) => {
        this._firstSteps.commandDone(mapId, command, origin)
        waterHint.commandDone(mapId, command, origin)
        groundOnWater.commandDone(mapId, command, origin)
        this._newDoor.commandDone(command, { origin, ...how })
        this._newThing.commandDone(command, origin)
      },
      thingSetOff: (placementId) => this._firstSteps.thingSetOff(placementId),
      thingTouched: (placementId, byPeer) => {
        this._touchedBy = (byPeer && this._session.connectedCollab()?.authorName) || null
        this._scene_editor_view.thingTouched(placementId, byPeer)
      },
      placementsChanged: (placementId, byPeer) => {
        if (byPeer) this._scene_editor_view.followPeerEdit(placementId)
        else this._toasts.settle(Matter.ThingInHand)
        // The sign may be gone, or back.
        this._refreshFirstSteps()
        this._projectStore.thingsChanged()
        this._gateKey.thingsChanged()
        this._newDoor.thingsChanged()
        this._somethingChanged()
      },
      // Only a run can switch maps behind the window's back; outside one
      // this event is the echo of a load the window itself started, and
      // following it would re-populate the inspector for no reason. Asked of
      // the action: Restart is on the way back to its map before the engine runs.
      mapLoaded: (mapId) => {
        if (this._isTestRunOn()) this._scenes.followEngineMap(mapId)
      },
      // Panning or painting ends Follow. Only when something is being
      // followed, so the common case is one comparison per tap.
      pointerInput: () => {
        if (this._collabPresenceCtl.followedPeerId) this._collabPresenceCtl.followParticipant(null)
        // After Follow ended: the camera is the person's again.
        this._places.touch()
      },
      itemMissing: () => this._toasts.showRunToast(itemMissingToastText()),
      targetMissing: () => this._toasts.showRunToast(targetMissingToastText()),
      wordsMissing: () => this._toasts.showRunToast(wordsMissingToastText()),
      wayBlocked: (where) => this._bridgeNotice.blocked(where),
      dialogueClosed: () => this._toasts.textBoxClosed(),
      afterFrame: (then) => this._afterFrame(then),
      quitRequested: () => this._stopRun(),
      flagSet: (flag, value, placementId) => {
        this._firstSteps.flagSet(flag, value, placementId)
        this._liveRefresh.schedule()
      },
      heldChanged: () => this._liveRefresh.schedule(),
      savesChanged: () => this._liveRefresh.schedule(),
    })
    this._projectStore.liveEngine = () => this._engineCtl.engine?.excalibur ?? null
    this._wireStoreEvents()
  }

  private readonly _liveRefresh = new LiveRefresh(() => this._liveState.refresh())

  /**
   * The Layers page counts what is on each layer. Not from inside a
   * frame, and once for a burst of history steps: it folds the whole map.
   */
  private _layerRecountId = 0
  private _scheduleLayerRecount(): void {
    if (this._layerRecountId) return
    this._layerRecountId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this._layerRecountId = 0
      const mapId = this._scenes.currentSceneId
      const engine = this._engineCtl.engine?.excalibur
      if (mapId) engine?.gameProjectResource?.getMapResource(mapId)?.syncShadowToMapData()
      this._refreshLayers()
      return GLib.SOURCE_REMOVE
    })
  }

  /** "Load" in the Game memory panel. */
  private async _loadRun(slotId: SaveSlotId): Promise<void> {
    if (await this._engineCtl.engine?.loadSlot(slotId)) this._toasts.showToast(_('This save could not be opened'))
  }

  /**
   * Store events that need window-owned resources: the live engine and
   * map-file IO. The store itself is UI-free — it emits semantic notices
   * and this window translates + toasts them (msgids stay literal for
   * extraction).
   */
  private _wireStoreEvents(): void {
    this._scene_editor_view.memoryWriter.setLiveState(this._liveState)
    // A friend's rename; one made here comes in through `gameRenamed`.
    this._projectStore.on('project-meta-changed', () => this.gameRenamed())
    this._scene_editor_view.memoryWriter.flagWriter = (flag, value, thing) =>
      void this._engineCtl.engine?.setFlag(flag, value, thing ?? undefined)
    this._scene_editor_view.memoryWriter.bagWriter = (playerId, itemId, qty) =>
      this._engineCtl.engine?.setBagItem(playerId, itemId, qty)
    this._scene_editor_view.memoryWriter.goldWriter = (playerId, amount) =>
      this._engineCtl.engine?.setGold(playerId, amount)
    this._scene_editor_view.memoryWriter.equipWriter = (playerId, slot, itemId) =>
      this._engineCtl.engine?.setEquipped(playerId, slot, itemId)
    this._scene_editor_view.memoryWriter.saveWriter = (slotId) => this._engineCtl.engine?.requestSave(slotId)
    this._scene_editor_view.memoryWriter.saveLoader = (slotId) => void this._loadRun(slotId)
    this._scene_editor_view.memoryWriter.probeSwitch = (on) => this._engineCtl.engine?.setFrameProbe(on) ?? null
    this._scene_editor_view.flagCreator = (name, kind, scope) => this._projectStore.createFlag(name, kind, scope)
    // One that is made while a map is open is for a door there.
    this._projectStore.placeForNewMap = (map) =>
      this._atlas_view.placeFor(map, this._router.currentView === 'world' ? null : this._scenes.currentSceneId)
    this._projectStore.onFlagCreated = (flag) =>
      this._toasts.showToast(_('The game can remember “%s” now').replace('%s', () => flag.name))
    this._projectStore.on('map-music-changed', ({ mapId }) => {
      this._atlas_view.refreshMusic(mapId)
      this._refreshMusicName()
    })
    this._projectStore.on('sounds-changed', () => this._refreshMusicName())
    // Both change what a mood row says: an area shows the mood of its map, and that moods are off.
    for (const event of ['map-mood-changed', 'game-systems-changed'] as const) {
      this._projectStore.on(event, () => {
        this._atlas_view.refreshMood()
        this._refreshMoodName()
        this._scene_editor_view.syncZoneDialog()
      })
    }
    this._scene_editor_view.itemCreator = (name, look) => this._projectStore.createItem(name, look)
    this._scene_editor_view.routineCreator = (name) => this._projectStore.createRoutine(name)
    const soundOptions = () => {
      const { sounds, previewSound, stopSound, importSound, recordSound } = this._projectStore.refOptions()
      return { sounds, previewSound, stopSound, importSound, recordSound }
    }
    this._scene_editor_view.soundOptions = soundOptions
    const { importPicture, drawPicture, drawOnPicture, mapPicture } = pictureOptions(this._projectStore)
    this._scene_editor_view.pictureOptions = { importPicture, drawPicture, drawOnPicture, mapPicture }
    for (const group of this._library_view.onMaps) {
      group.host = {
        placesOf: (id) => this._find.placesOf(id),
        ownOnMaps: (id) => {
          const entity = this._projectStore.findEntity(id)
          return entity ? ownOnMaps(entity, this._projectStore.mapDatas()) : new Map()
        },
        mapPicture,
        go: (id, mapId) => this._find.goToThing(id, mapId),
      }
      for (const event of ['things-changed', 'maps-changed'] as const) {
        this._projectStore.on(event, () => group.refresh())
      }
    }
    this._atlas_view.listMemory = this._listMemory
    this._library_view.castView.head.memory = this._listMemory
    this._library_view.objectsView.head.memory = this._listMemory
    this._library_view.objectsView.marksOf = (things) => marksOf(things, this._projectStore.mapDatas())
    for (const event of ['things-changed', 'maps-changed'] as const) {
      this._projectStore.on(event, () => this._library_view.objectsView.refreshMarks())
    }
    this._scene_editor_view.idMark = () => this._projectStore.idMark()
    this._atlas_view.soundOptions = soundOptions
    this._library_view.tilesView.pictureSizes = pictureSizes(this._projectStore)
    const { castView, objectsView } = this._library_view
    for (const view of [this._scene_editor_view, castView, objectsView, this._game_view]) {
      view.askOnMap = (home, ask) => this._askOnMap(home, ask)
    }
    objectsView.openItems = () => this.goTo({ action: 'win.game-section', target: 'items' })
    for (const view of [this._scene_editor_view, objectsView]) {
      view.askForLock = (...asked) => this._objectsCtl?.askForLock(this, ...asked)
    }
    this._scene_editor_view.onRenamed = (renamed) => this.reportRenamed(renamed)
    this._scene_editor_view.offerUndo = (words, offer) => this._reportEditToUndo(words, offer)
    this._scene_editor_view.onThingShown = () => this._toasts.pageMoved()
    this._scene_editor_view.onSheetMoved = () => this._toasts.sheetMoved()
    this._projectStore.onChoicesChanged(() => this._scene_editor_view.refreshRefOptions())
    for (const event of ['things-changed', 'entity-library-changed', 'maps-changed'] as const) {
      this._projectStore.on(event, () => this._scene_editor_view.refreshRounds())
    }
    this._projectStore.on('entity-library-changed', ({ source }) => {
      this._emptyHand()
      this._firstSteps.libraryChanged(source !== 'remote')
      if (this._router.currentView === 'map') void this._scene_editor_view.refreshThings()
      this._refreshFirstSteps()
    })
    this._projectStore.on('project-changed', (project) => {
      if (!project) this._firstSteps.open(null)
    })
    // What an open map shows or answers with while nothing runs; a run reads the rest when it starts.
    for (const event of [
      'entity-library-changed',
      'game-systems-changed',
      'flags-changed',
      'items-changed',
      'ui-changed',
    ] as const) {
      this._projectStore.on(event, () => this._engineCtl.engine?.projectChanged())
    }
    // An open map draws from sheets of its own: also what a peer sent, which comes after the thing it is for.
    this._projectStore.on('sprite-sets-changed', ({ spriteSetId }) => {
      this._engineCtl.engine?.spriteSetsChanged(spriteSetId, () =>
        spriteSetId ? this._projectStore.resource?.spriteSets.get(spriteSetId)?.data : undefined,
      )
      this._emptyHand()
      const [project, mapId] = [this._loadedProject, this._scenes.currentSceneId]
      if (project && mapId) void this._scene_editor_view.refreshTilesets(project, mapId)
    })
    const refreshBrushes = whenCalm(() => {
      const [project, mapId] = [this._loadedProject, this._scenes.currentSceneId]
      if (project && mapId) void this._scene_editor_view.refreshTilesets(project, mapId)
    })
    // The map follows each stroke; what is in the hand stays there.
    this._projectStore.on('picture-changed', ({ spriteSetId }) => {
      this._engineCtl.engine?.pictureChanged(spriteSetId)
      refreshBrushes()
    })
    // Whatever an Undo in a toast would write over, whoever changed it.
    for (const event of [
      'entity-library-changed',
      'sprite-sets-changed',
      'tile-properties-changed',
      'game-systems-changed',
      'credits-changed',
      'flags-changed',
      'items-changed',
      'routines-changed',
      'tasks-changed',
      'ui-changed',
      'map-music-changed',
      'map-mood-changed',
      'maps-changed',
    ] as const) {
      this._projectStore.on(event, () => this._somethingChanged())
    }
    this._projectStore.on('notice', (notice) => this._showStoreNotice(notice))
    this._projectStore.isWritingOver = isWritingOver
    // The Library's honesty banner is derived from content, so recompute
    // it whenever the content it reads can change: project swap, and any
    // entity edit from either lens or a peer.
    const refreshHiddenContent = () =>
      this._library_view.setHiddenContent(this._projectStore.hasSimpleViewHiddenContent())
    this._projectStore.on('project-changed', refreshHiddenContent)
    // Before anything is said of the new one.
    this._projectStore.on('project-changed', () => {
      this._toasts.gameChanged()
      this._brought.clear()
    })
    this._projectStore.on('project-changed', () => this._missingPictures.projectOpened())
    this._projectStore.on('project-changed', () => this._sayWhatDidNotOpen())
    this._projectStore.on('project-changed', () => this._gateKey.forget())
    this._projectStore.on('project-changed', () => this._testRun.forgetCompany())
    // Whoever waits for the next run waits for one of the game that was open.
    this._projectStore.on('project-changed', () => void this._runDoor.close())
    for (const event of ['project-changed', 'game-systems-changed'] as const) {
      this._projectStore.on(event, () => this._showPlayers())
    }
    this._projectStore.on('project-changed', () => this._deletedPages.refresh())
    // A friend may have sent a deleted sheet back.
    this._projectStore.on('sprite-sets-changed', () => this._deletedPages.refresh())
    this._projectStore.deleted.onChanged = () => this._deletedPages.refresh()
    this._projectStore.on('entity-library-changed', refreshHiddenContent)
    // Tile-property edits (Solid / Surface), local or inbound from a peer,
    // may change live collision; with a scene open, refresh the engine so
    // the change applies without a reload. The engine ref is per-scene +
    // lazy, so resolve it on every call.
    this._projectStore.on('tile-properties-changed', ({ spriteSetId }) => {
      const sheet = this._projectStore.resource?.spriteSets.get(spriteSetId)
      this._engineCtl.engine?.refreshTileSolidsForSpriteSet(spriteSetId, sheet?.data)
      // "Show walls" reads the same descriptors the colliders are built
      // from, so it has to follow the same event — otherwise the Brush
      // sheet keeps hatching the walls as they were before the edit.
      this._scene_editor_view.refreshTileCollision(spriteSetId, sheet?.data?.sprites)
      if (sheet?.data) this._scene_editor_view.refreshTileWords(spriteSetId, sheet)
    })
    // A brush was defined, edited or removed on a sheet (here, in the
    // Library, or by a peer). The engine needs nothing — it reads the
    // tables off the descriptor on every paint — but the Ground row is
    // a snapshot taken when the sheet loaded, so it has to be retaken.
    this._projectStore.on('terrains-changed', ({ spriteSetId }) => {
      const data = this._projectStore.resource?.spriteSets.get(spriteSetId)?.data
      this._emptyHand()
      this._scene_editor_view.refreshTerrains(spriteSetId, data?.terrains, data?.spriteWidth ?? 0)
    })
    // An inbound `__project/map.editor-data` patched a map (the store
    // applied it in memory) — persist that map file here (this window
    // owns map IO) and reposition its atlas card.
    this._projectStore.on('map-editor-data-changed', ({ mapId }) => {
      this._mapPersistCtl.persistMap(mapId, 'atlas-position')
      this._scenes.refreshAtlasPosition(mapId)
    })
    this._projectStore.on('closed-map-edited', ({ mapId }) => {
      this._mapPersistCtl.markEdited(mapId)
      this._somethingChanged()
      this._atlasStale = true
      this._refreshShownAtlas()
    })
    // The map LIST changed — locally or from a peer. The store owns the
    // files and `game-project.json`; bringing the new map into the live
    // resource and re-deriving the atlas world is window work.
    this._projectStore.on('maps-changed', (change) => {
      this._mapsRefresh = this._applyMapsChanged(change)
      void this._mapsRefresh
    })
  }

  private _sayWhatDidNotOpen(): void {
    const resource = this._projectStore.resource
    if (!resource) return
    const isWhole = [...resource.maps.values()].every(({ mapData }) => unreadMapEntriesOf(mapData).length === 0)
    const isLess = [resource.missingMaps(), unreadEntriesOf(resource.data), resource.sheetsWithUnreadPieces()].some(
      (missing) => missing.length > 0,
    )
    if (isWhole && !isLess) return
    this._toasts.about(Matter.NotOpened, () =>
      this._toasts.showNotice(_('Something in this game did not open. “Checkup” on the Game page says what it is.')),
    )
  }

  /**
   * Re-sync the live project with a map list the store just changed:
   * load an added map's file, drop a removed map's selection, rebuild the
   * atlas world and re-check the map verbs.
   *
   * Kept as the awaitable {@link _mapsRefresh} so `_createMap` can open
   * the map it asked for only once the navigator knows about it.
   */
  private async _applyMapsChanged(change: ProjectStoreEvents['maps-changed']): Promise<void> {
    const project = this._loadedProject
    if (!project) return
    const who = change.byPeer ? this._friendNow() : null
    if (change.added) {
      try {
        await project.resource.loadMap(change.added)
      } catch (error) {
        console.warn('[ApplicationWindow] Failed to load the new map:', error)
        this._toasts.showToast(_('Failed to load map'))
      }
    }
    if (change.removed) project.editHistories.forget(change.removed)
    if (change.removed) this._mapRemoved(change.removed, who)
    this._rebuildAtlasWorld()
    if (change.added)
      this._tellOfMap(who, change.isBack ? 'back' : 'added', change.added, this._mapNameOf(change.added))
    // Only now what stands on an added map is known.
    this._projectStore.thingsChanged()
    this._refreshMapActions()
    // Whoever made it is on it already.
    if (change.added) this._collabPresenceCtl.catchUp()
  }

  /** Nobody can stay on a map that is gone. */
  private _mapRemoved(mapId: string, friend: string | null): void {
    const wasHere = this._router.currentView === 'map' && this._scenes.currentSceneId === mapId
    const name = this._mapNameOf(mapId)
    this._scenes.forget(mapId)
    if (wasHere) this._leaveMap()
    this._tellOfMap(friend, 'deleted', mapId, name)
  }

  private _mapDeed: Adw.Toast | null = null
  private readonly _friendsMaps = new FriendsMaps(() => this._toasts.isUp(this._mapDeed))

  /** On the World page a card comes or goes by itself; elsewhere nobody sees it. */
  private _tellOfMap(friend: string | null, deed: MapDeed, mapId: string, name: string): void {
    if (friend === null || this._router.currentView !== 'world') return
    this._mapDeed = this._toasts.showFriendsDeed(this._friendsMaps.tell(friend, deed, mapId, name))
  }

  /** Who changed a thing last, if a friend did: the page of the thing hears of it a frame later, when nobody is at work any more. */
  private _touchedBy: string | null = null

  /** Who does what just happens here, as well as it is known. */
  private _friendNow(): string {
    return this._session.connectedCollab()?.peerName ?? _('Somebody')
  }

  /** A sentence about the friend and something they did it to. */
  private _ofFriend(sentence: string, what: string): string {
    const names = [this._friendNow(), what]
    return sentence.replace(/%s/g, () => names.shift() ?? '')
  }

  /** A map was edited since the atlas last read the maps: its cards and doors are out of date. */
  private _atlasStale = false
  private _atlasRefresh = 0

  /** Bring the World page up to date while it is on screen, once for a burst of edits. */
  private _refreshShownAtlas(): void {
    if (this._atlasRefresh || this._router.currentView !== 'world') return
    this._atlasRefresh = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
      this._atlasRefresh = 0
      if (this._atlasStale && this._router.currentView === 'world') this._rebuildAtlasWorld()
      return GLib.SOURCE_REMOVE
    })
  }

  private _rebuildAtlasWorld(): void {
    this._atlasStale = false
    const project = this._loadedProject
    if (!project) return
    const world = buildAtlasWorld(project.resource)
    project.scenes = world.scenes
    project.teleports = world.teleports
    this._scenes.setScenes(world.scenes)
    this._atlas_view.setWorld(world.scenes, world.teleports, project.resource, project.projectPath)
    this._deletedPages.refresh()
    this._refreshMapList()
  }

  private readonly _firstSteps = new FirstSteps({
    data: () => this._loadedProject?.resource.data,
    map: (mapId) => this._loadedProject?.resource.maps.get(mapId)?.mapData,
    load: loadFirstSteps,
    save: saveFirstSteps,
    finished: (step, isLast) => {
      const words = isLast ? _("All done! Now it's your turn.") : _('Well done!')
      // Reading the sign opens the text box a moment later: this waits until it closes.
      if (step === 'read-sign') this._toasts.showAfterTextBox(words)
      else if (this._engineCtl.engine?.isRuntimeMode()) this._toasts.showRunToast(words)
      else this._toasts.showToast(words)
      // The engine may be in the middle of a frame.
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        this._refreshFirstSteps()
        return GLib.SOURCE_REMOVE
      })
    },
  })

  /** The task the card shows: only on the map the tasks are about. */
  private _shownFirstStep(): OpenStep | null {
    return this._firstSteps.mapId === this._scenes.currentSceneId ? this._firstSteps.current : null
  }

  private _refreshFirstSteps(): void {
    this._scene_editor_view.setFirstStep(this._shownFirstStep())
  }

  private _foldFirstSteps(folded: boolean): void {
    this._firstSteps.fold(folded)
    this._refreshFirstSteps()
  }

  private _refreshMapList(): void {
    const project = this._loadedProject
    const sceneId = this._scenes.currentSceneId
    if (!project || !sceneId) return
    // As the list of the World stands, not by last use as in the search: every map stays where one found it.
    const maps = asChosen(this._scenes.scenes, 'maps', this._listMemory, SEARCHABLE_FROM)
    this._scene_editor_view.setMaps(maps, sceneId, project.resource)
    this._refreshMusicName()
    this._refreshMoodName()
  }

  /** Which music the open map has, for the menu over it. */
  private _refreshMusicName(): void {
    const mapId = this._scenes.currentSceneId
    if (!mapId) return
    const id = this._projectStore.mapMusic(mapId)?.soundId ?? ''
    const { sounds } = this._projectStore.refOptions()
    this._scene_editor_view.setMusicName(soundDisplayName(sounds ?? [], id, _('Missing sound')))
  }

  /** `win.map-music`: the list of music for the open map, right over it. */
  private _presentMapMusic(): void {
    const mapId = this._scenes.currentSceneId
    if (!mapId || this._router.currentView !== 'map') return
    const current = this._projectStore.mapMusic(mapId)?.soundId ?? ''
    presentMusicPicker(this, this._projectStore.refOptions(), current, (soundId) =>
      this._chooseMapMusic(mapId, soundId),
    )
  }

  private _refreshMoodName(): void {
    const mapId = this._scenes.currentSceneId
    if (mapId) this._scene_editor_view.setMoodName(moodName(this._projectStore.mapMood(mapId)))
  }

  /** `win.map-mood`: over any page, because its pictures show the map. */
  private _presentMapMood(id: string): void {
    const project = this._loadedProject
    const { currentView } = this._router
    const here = currentView === 'map' ? this._scenes.currentSceneId : null
    const chosen = currentView === 'world' ? this._selectedScene()?.id : null
    const mapId = id || here || chosen || this._places.ordered(this._scenes.scenes)[0]?.id
    const data = mapId ? project?.resource.maps.get(mapId)?.mapData : undefined
    if (!project || !mapId || !data || this._isTestRunOn()) return
    const options: MoodPickerOptions = {
      map: () => ({ resource: project.resource, mapId }),
      ofZone: false,
      placeName: () => data.name,
      onPick: (mood) => {
        if (this._loadedProject === project) this._chooseMapMood(mapId, mood)
      },
    }
    presentMoodPicker(this, options, this._projectStore.mapMood(mapId))
  }

  private _chooseMapMood(mapId: string, mood: MapMood | null): void {
    const made = chooseMapMood(this._projectStore, mapId, mood)
    if (!made) return
    // The map one builds on stays bright, and nothing on it says why.
    if (mood && mood !== 'clear') {
      // Translators: %s is a mood of a map, such as "Cave".
      const words = _('You see “%s” when you play. Here it stays bright.')
      this._toasts.showUndoToast(
        words.replace('%s', () => moodName(mood)),
        made.offer,
      )
    } else this._toasts.showUndoToast(_('Mood changed'), made.offer)
  }

  /** `win.map-size`: the open map in the editor, the chosen one on World. */
  private _presentMapSize(change?: SideChange): void {
    const project = this._loadedProject
    const data = project?.resource.data
    const isOpen = this._router.currentView === 'map'
    if (isOpen && this._isTestRunOn()) return
    const mapId = isOpen ? this._scenes.currentSceneId : this._selectedScene()?.id
    const resource = mapId ? project?.resource.maps.get(mapId) : undefined
    if (!project || !data || !mapId || !resource?.mapData) return
    if (isOpen) this._engineCtl.engine?.excalibur?.finishStroke(true)
    resource.syncShadowToMapData()
    const map = resource.mapData
    const check = cutCheck(map, data, this._projectStore.mapDatas())
    const preview = new MapPreview()
    void preview.setFromResource(project.resource, mapId)
    presentMapSizeDialog(this, { name: map.name, map: boundsOf(map), preview, change, check }, (answer) => {
      if (this._loadedProject === project) this._changeMapSize(mapId, answer)
    })
  }

  private _changeMapSize(mapId: string, { change, loss }: MapSizeAnswer): void {
    const resource = this._loadedProject?.resource.maps.get(mapId)
    const data = this._loadedProject?.resource.data
    if (!resource?.mapData || !data) return
    // Somebody else may have worked on the map meanwhile: never take more than was said.
    resource.syncShadowToMapData()
    const bounds = boundsAfter(resource.mapData, change)
    const now = cutCheck(resource.mapData, data, this._projectStore.mapDatas())(bounds)
    if (now.block || JSON.stringify(now.loss) !== JSON.stringify(loss)) {
      this._presentMapSize(change)
      return
    }
    const step = this._projectStore.resizeMap(mapId, bounds)
    if (!step) {
      this._toasts.showToast(_('The size stayed as it was.'))
      return
    }
    this._toasts.showUndoToast(
      _('The map now has %s tiles').replace('%s', () => sizeText(bounds)),
      {
        undo: () => {
          if (this._isTestRunOn()) this._toasts.showToast(_('Stop the game first.'))
          else if (!this._projectStore.undoResize(mapId, step)) {
            this._toasts.showToast(_('Somebody has built there since, so it stays.'))
          }
        },
        left: () => this._projectStore.isNewestStep(mapId, step),
      },
    )
  }

  /** Give a map its music, or none with an empty id, and offer the way back. */
  private _chooseMapMusic(mapId: string, soundId: string): void {
    const previous = this._projectStore.mapMusic(mapId)
    const volume = previous?.volume
    const music = soundId ? { soundId, ...(volume !== undefined ? { volume } : {}) } : null
    if (!this._projectStore.setMapMusic(mapId, music)) return
    this._toasts.showUndoToast(_('Music changed'), {
      undo: () => void this._projectStore.setMapMusic(mapId, previous),
      left: () => JSON.stringify(this._projectStore.mapMusic(mapId)),
    })
  }

  /**
   * Write unsaved map edits now. Every way out of a map, or of the app, goes
   * through here. A stroke being drawn is one of them, and may go on after it.
   */
  saveEdits(): void {
    this._engineCtl.engine?.excalibur?.finishStroke(true)
    finishTyping(this)
    this._game_view.finishTyping()
    this._places.save()
    this._mapPersistCtl.flush()
    this._projectStore.saveAgain()
  }

  private _closeQuestion: Adw.AlertDialog | null = null

  /** Save, and say what could not be; `null` when nothing would be lost now. */
  saveOrTell(): string | null {
    this._finishDialogs()
    this.saveEdits()
    const { unsaved } = this._projectStore
    if (unsaved) return this._noticeText(unsaved)
    const map = this._mapPersistCtl.unsaved
    return map ? this._mapNotSaved(map) : null
  }

  /** What a dialog keeps until it is closed goes into the project now. */
  private _finishDialogs(): void {
    const dialogs = this.get_dialogs()
    const open = Array.from({ length: dialogs.get_n_items() }, (_, i) => dialogs.get_item(i))
    for (const dialog of open) if (dialog instanceof AddAnimationDialog) dialog.finish()
  }

  /** Whether closing loses nothing. If it would, this asks, and "Close anyway" closes the window. */
  mayClose(): boolean {
    const lost = this.saveOrTell()
    if (lost === null) return true
    this._askBeforeLeaving(lost, 'close', {
      // `close()` would only close the question, which is still up.
      onLeave: () => {
        void this.goodbye()
        this.destroy()
      },
    })
    return false
  }

  private _askBeforeLeaving(lost: string, way: WayOut, on: { onLeave: () => void; onStay?: () => void }): void {
    const { unsaved } = this._projectStore
    const entityId = unsaved?.kind === 'entity-save-failed' ? unsaved.entityId : null
    this._closeQuestion?.force_close()
    const onOpen = entityId ? { onOpen: () => this._openEntity(entityId) } : {}
    this._closeQuestion = askBeforeLeaving(this, lost, way, { ...on, ...onOpen })
  }

  /** Painted tiles live in the engine until they are saved, so it never goes before that. */
  private _disposeEngine(): void {
    this.saveEdits()
    this._places.reset()
    this._engineCtl.dispose()
    this._somethingChanged()
  }

  vfunc_map(): void {
    super.vfunc_map()
    this.signals.connect(this, 'notify::current-breakpoint', () => this._fitWindowButtons())
    this.signals.connect(this, 'notify::low', () => this._fitWindowButtons())
    this._fitWindowButtons()
    this._places.start()
    this._toasts.followMap(this.signals)
    keepFocusOutOfToasts(this, () => this._top_overlay.get_parent(), this.signals)

    this.signals.connect(this, 'notify::visible-dialog', () => {
      this._scene_editor_view.setUnderDialog(this.get_visible_dialog() !== null)
    })
    // On a phone an app in the background can be stopped without a word.
    this.signals.connect(this, 'notify::is-active', () => {
      if (!this.is_active) this.saveEdits()
    })

    this.signals.connect(this._welcome_view, 'create-project', () => void this._projects.create())
    this.signals.connect(this._welcome_view, 'open-project', () => this._projects.openFromDialog())
    this.signals.connect(this._welcome_view, 'template-selected', (_v: WelcomeView, templateId: string) => {
      void this._projects.openTemplate(templateId)
    })
    this.signals.connect(this._welcome_view, 'recent-selected', (_v: WelcomeView, path: string) => {
      this._pickGame(path)
    })

    this.signals.connect(this._welcome_view, 'game-copy', (_v: WelcomeView, path: string) => this._shelf.copy(path))
    this.signals.connect(this._welcome_view, 'game-delete', (_v: WelcomeView, path: string) => {
      void this._shelf.delete(path)
    })
    this.signals.connect(this._welcome_view, 'game-forget', (_v: WelcomeView, path: string) => {
      this._shelf.forget(path)
    })
    this.signals.connect(this._welcome_view, 'deleted-games', () => this._presentDeletedGames())
    this.signals.connect(this._welcome_view, 'game-earlier', (_v: WelcomeView, path: string) => {
      this._presentEarlierDays(path)
    })

    // Render the user's persisted recent-projects list on every map.
    // Cheap enough (a file that did not change is not read again) to do it here.
    this._showGames()

    this.signals.connect(this._atlas_view, 'scene-opened', (_v: AtlasView, id: string) => {
      this._openFromWorld(id)
    })
    this.signals.connect(this._atlas_view, 'scene-selected', (_v: AtlasView, id: string) => {
      this._scenes.selectedAtlasSceneId = id
      this._refreshMapActions()
    })
    this.signals.connect(this._atlas_view, 'scene-deselected', () => {
      this._scenes.selectedAtlasSceneId = null
      this._refreshMapActions()
    })
    this.signals.connect(this._atlas_view, 'map-music-changed', (_v: AtlasView, id: string, soundId: string) => {
      this._chooseMapMusic(id, soundId)
    })
    this.signals.connect(this._atlas_view, 'map-mood-changed', (_v: AtlasView, id: string, mood: string) => {
      this._chooseMapMood(id, isMapMood(mood) ? mood : null)
    })
    this.signals.connect(this._atlas_view, 'map-renamed', (_v: AtlasView, id: string, name: string) => {
      this._projectStore.renameMap(id, name)
    })
    this.signals.connect(this._atlas_view, 'scene-moved', (_v: AtlasView, id: string, x: number, y: number) => {
      const map = this._loadedProject?.resource.maps.get(id)?.mapData
      const saved = map ? savedAtlasPlace(map, { x, y }) : { x, y }
      this._mapPersistCtl.persistAtlasPosition(id, saved.x, saved.y)
    })
    this.signals.connect(
      this._atlas_view,
      'door-retargeted',
      (_v: AtlasView, mapId: string, placementId: string, targetMapId: string, tileX: number, tileY: number) => {
        this._retargetDoor(mapId, placementId, targetMapId, { x: tileX, y: tileY })
      },
    )
    // The header switchers and the bottom switcher bar all drive
    // `shell_stack` directly, so the stack — not a per-view signal — is
    // where a destination change becomes observable. Mirror it into
    // `win.mode` with `set_state`, not `change_state`: the page is
    // already showing, and re-entering the change-state handler would
    // route back into the router for no reason.
    for (const [widget, signal] of [
      [this._view_switcher_bar, 'notify::reveal'],
      [this._root_stack, 'notify::visible-child-name'],
      [this._shell_stack, 'notify::visible-child-name'],
      [this._atlas_view.mapBar, 'notify::revealed'],
      [this._library_view.navigation, 'notify::show-content'],
      [this._library_view.navigation, 'notify::collapsed'],
    ] as const) {
      this.signals.connect(widget, signal, () => this._toasts.liftToasts())
    }
    for (const bar of this._library_view.choosingBars) {
      this.signals.connect(bar, 'notify::visible', () => this._toasts.liftToasts())
    }
    this._toasts.liftToasts()
    this.signals.connect(this._shell_stack, 'notify::visible-child-name', () => {
      this._sounds.stopListening()
      this._dropFocus()
      const page = this._shell_stack.get_visible_child_name()
      if (page && this._actions && stringState(this._actions.mode) !== page) {
        this._actions.mode.set_state(GLib.Variant.new_string(page))
      }
      if (page === 'game') this._gameCtl?.refresh()
      if (page === 'library') this._openLibraryPage()
      this._broadcastPlace()
    })
    // The Library's own chip clicks flow back into `win.library-chip`, so
    // an external driver reading the action state sees what is on screen.
    this.signals.connect(this._library_view, 'notify::chip', () => {
      this._actions?.libraryChip.set_state(GLib.Variant.new_string(this._library_view.chip))
      const path = this._loadedProject?.projectPath
      if (path && !this._isLibraryOpening) saveLibraryPage(path, this._library_view.chip)
      this._toasts.pageMoved()
    })
    // Same for the Game page's section list.
    this.signals.connect(this._game_view, 'notify::section', () => {
      this._actions?.gameSection.set_state(GLib.Variant.new_string(this._game_view.section))
      this._toasts.pageMoved()
    })
    // Opening a character IS a move: the Library's place carries which
    // item is open, so a peer's dot follows them onto the row.
    this.signals.connect(this._library_view, 'notify::active-item-id', () => this._broadcastPlace())

    // A layer was deleted from its row menu.
    this.signals.connect(this._scene_editor_view, 'layer-deleted', (_v: unknown, name: string) => {
      this._offerStepBack(_('Deleted “%s”').replace('%s', () => name))
    })

    // One tap deletes, so the answer is the way back.
    this.signals.connect(this._scene_editor_view, 'thing-deleted', (_v: unknown, name: string) => {
      const message = _('Deleted “%s”').replace('%s', () => name)
      if (!this._offerDoorLeftBehind(message)) this._offerStepBack(message)
    })

    this.signals.connect(this._scene_editor_view, 'zone-deleted', (_v: unknown, name: string) => {
      // A function, so that a `$` in the name stays a `$`.
      this._offerStepBack(_('Deleted “%s”').replace('%s', () => name))
    })

    // The zone itself is a step of the map's undo stack, so the toast takes back only the switch.
    this.signals.connect(this._scene_editor_view, 'zone-mood-chosen', (_v: unknown, mood: string) => {
      const offer = isMapMood(mood) ? turnMoodsOn(this._projectStore, mood) : null
      if (offer) this.reportSystemTurnedOn(_('Mood'), offer)
    })

    // The § 6.2 flow's two window-bound ends: the question (from the
    // action, the canvas menu or the Selected page's row) and the pick
    // banner's Cancel.
    this.signals.connect(this._scene_editor_view, 'door-target-requested', (_v: unknown, placementId: string) => {
      this._askWhereDoorGoes(placementId)
    })
    this.signals.connect(this._scene_editor_view, 'first-steps-help', () => {
      const step = this._shownFirstStep()
      if (step) this._scene_editor_view.helpWithStep(step, this._firstSteps, this._coachMarks)
    })
    this.signals.connect(this._scene_editor_view, 'first-steps-folded', (_v: unknown, folded: boolean) =>
      this._foldFirstSteps(folded),
    )
    this.signals.connect(this._scene_editor_view, 'pick-cancelled', () => this._arrivals.end())
    this.signals.connect(this._scene_editor_view, 'follow-stopped', () =>
      this._collabPresenceCtl.followParticipant(null),
    )

    this._ensureControllers()

    // Welcome view ↔ session bridge. The window owns the coordinator (it
    // spans every view's lifetime); the Welcome view is just the visual
    // surface for browse + join.
    this.signals.connect(this._welcome_view, 'session-selected', (_v: WelcomeView, service: DiscoveredService) => {
      void this._session.joinLan(service)
    })
    this.signals.connect(this._welcome_view, 'run-selected', () => void this._goBackToRun())
    this.signals.connect(this._guest_view, 'left', () => void this._stopPlayingAlong())
    this.signals.connect(this._guest_view, 'again', () => this._guest.again())
    this.signals.connect(this._way_back_button, 'clicked', () => this._session.goBack())
    this._session.start()

    this._refreshSessionBrowsing()
    this.signals.connect(this._root_stack, 'notify::visible-child-name', () => {
      this._sounds.stopListening()
      this._dropFocus()
      // Back from a map to the page it was opened from: the shell stack did not change.
      if (this._router.currentView === 'game') this._gameCtl?.refresh()
      this._refreshSessionBrowsing()
      this._broadcastPlace()
      // Whatever led away from it: nobody plays along behind another page.
      if (this._router.currentView !== 'guest') void this._guest.stop()
    })
    // One idle later, so the window finishes mapping before a dialog
    // goes up over it. One-shot: `consumePendingIntent` clears, so a
    // remap does not re-join.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this._consumeJoinIntent()
      this._playedGames.tidy()
      void this._runKeeper.tidy()
      this._tidyTimer ??= setInterval(() => void this._runKeeper.tidy(), TIDY_MS)
      // After the invitation: whoever follows one has something else to do first.
      this._isUp = true
      void this._playOn.offer()
      return GLib.SOURCE_REMOVE
    })
  }

  vfunc_close_request(): boolean {
    const stays = !this.mayClose() || super.vfunc_close_request()
    if (!stays) {
      void this.goodbye()
      this._disposeLastFocus()
    }
    return stays
  }

  destroy(): void {
    this._disposeLastFocus()
    super.destroy()
  }

  /** Before GTK takes the window apart: `last-focus.ts`. */
  private _disposeLastFocus(): void {
    this.set_visible(false)
    disposeLastFocus(this)
  }

  /**
   * End a shared session because this window goes for good. Only once that is
   * decided: whoever stays in the app stays in the session. The app lives on
   * until the other person was told, at most {@link GOODBYE_LIMIT_MS}.
   *
   * @param isWanted `false`: the system ends the app. A run with others then breaks off as in a crash, and can go on.
   */
  async goodbye(isWanted = true): Promise<void> {
    this._sounds.stopListening()
    const app = this.get_application()
    app?.hold()
    this._guest.suspend()
    const goodbyes = [this._session.goodbye(), isWanted ? this._runDoor.close() : this._runDoor.breakOff()]
    const told = Promise.all(goodbyes).catch((err) => console.warn('[ApplicationWindow] goodbye failed:', err))
    await Promise.race([told, new Promise((resolve) => setTimeout(resolve, GOODBYE_LIMIT_MS))])
    app?.release()
  }

  /** A narrow title bar has no room for three window buttons beside its own: there the one to close stays. */
  private _fitWindowButtons(): void {
    const settings = Gtk.Settings.get_default()
    if (!settings) return
    // What the desktop says, also when it changed in the meantime.
    settings.reset_property('gtk-decoration-layout')
    if (this.get_current_breakpoint() !== this._narrow && !this.low) return
    settings.gtk_decoration_layout = withoutSizeButtons(settings.gtk_decoration_layout ?? '')
  }

  vfunc_unmap(): void {
    if (this._layerRecountId) GLib.source_remove(this._layerRecountId)
    this._layerRecountId = 0
    if (this._atlasRefresh) GLib.source_remove(this._atlasRefresh)
    this._atlasRefresh = 0
    this._liveRefresh.stop()
    this.saveEdits()
    this._places.stop()
    if (this._placeTimer) clearTimeout(this._placeTimer)
    this._placeTimer = null
    if (this._tidyTimer) clearInterval(this._tidyTimer)
    this._tidyTimer = null
    this.signals.disconnectAll()
    Gtk.Settings.get_default()?.reset_property('gtk-decoration-layout')
    this._session.stop()
    this._session.release()
    super.vfunc_unmap()
  }

  /**
   * Drop the keyboard focus whenever the shown view changes.
   *
   * `gtk_stack_set_visible_child_internal` calls `gtk_widget_child_focus(
   * page, GTK_DIR_TAB_FORWARD)` when the focus was inside the stack it is
   * switching, so the incoming page's first focusable widget grabs it. On
   * the Game view that is the Name `Adw.EntryRow`, which then shows its
   * text selected and lights its apply button as if the user had started
   * typing — one stray keystroke renames the project. Switching views is
   * navigation, not an edit, so no field should own the focus afterwards.
   * Whoever came by keyboard gets a place of their own (`keepKeyboardPlace`).
   */
  private _dropFocus(): void {
    this.set_focus(null)
  }

  /** The map, the names of the pages above the one that is open, or the start page itself. */
  private _keyboardHome(): Gtk.Widget | null {
    if (this._router.currentView === 'map') return this._engineCtl.engine
    const page = this._shownPage()
    return (page && shownSwitcher(page)) ?? shownSwitcher(this._view_switcher_bar) ?? page
  }

  private _shownPage(): Gtk.Widget | null {
    const page = this._root_stack.get_visible_child()
    return this._root_stack.get_visible_child_name() === 'shell' ? this._shell_stack.get_visible_child() : page
  }

  /**
   * Per-mode lenses over the shared store. Cross-lens refreshes ride the
   * store's typed events (each lens subscribes itself); this window only
   * wires the pieces that need window-owned resources (dialogs, navigation).
   */
  private _ensureControllers(): void {
    const library = this._library_view
    if (!this._castCtl) this._castCtl = new CastController(library.castView, this._projectStore, this)
    if (!this._tilesCtl && this._castCtl) {
      // Sprite-set CRUD + tile properties delegate to the store (the
      // single descriptor write + collab-broadcast path); appearance /
      // animation edits route through the cast controller's methods.
      this._tilesCtl = new TilesController(library.tilesView, this._projectStore, this._castCtl, this)
    }
    this._projectStore.soundWays = {
      importSound: (kind, path) => this._sounds.addFile(kind, path),
      recordSound: (kind, anchor) => this._sounds.record(kind, anchor),
    }
    if (!this._gameCtl) this._gameCtl = new GameController(this._game_view, this._projectStore, this)
    if (!this._objectsCtl) this._objectsCtl = new ObjectsController(library.objectsView, this._projectStore, this)
  }

  /**
   * Bidirectionally bind this window's `show-inspector` to every view
   * that owns an inspector drawer. Effect: the inspector retains its
   * state across view switches — opening it in World keeps it open after
   * navigating to the map editor, and closing it stays closed when the
   * user goes back.
   *
   * Library and Game are deliberately NOT bound: their detail panes are
   * master-detail splits, not inspector drawers.
   *
   * Welcome is deliberately NOT bound either: its recents column is part
   * of the home layout (visible by default, inlined below the hero on
   * phone), not a project inspector — sharing state would hide it
   * whenever the user last closed an editor inspector.
   */
  private _shareSidebarState(): void {
    const flags = GObject.BindingFlags.SYNC_CREATE | GObject.BindingFlags.BIDIRECTIONAL
    for (const view of [this._atlas_view, this._scene_editor_view]) {
      this.bind_property('show-inspector', view, 'show-inspector', flags)
    }
  }

  /**
   * Point every shell page's `Adw.ViewSwitcher` at the shell stack.
   *
   * The switchers live inside the pages they switch between, so the
   * stack cannot be referenced from their own Blueprint — `shell_stack`
   * is a sibling in the window template, not an ancestor of the view.
   * Wiring it here keeps the pages reusable in Storybook (no switcher
   * target = the switcher just renders inert) and avoids a ParamSpec
   * whose only purpose is to relay one object reference.
   */
  private _attachShellSwitchers(): void {
    for (const view of [this._atlas_view, this._library_view, this._game_view]) {
      view.attachShellSwitcher(this._shell_stack)
    }
  }

  /**
   * Every view that shows a roster chip. People are present on all four
   * destinations (REDESIGN.md § 3.3) because a session does not pause
   * when the user steps out of the map editor to rename a character —
   * the chip went missing on three of four views, so "who else is here"
   * was only answerable from the canvas.
   */
  private _rosterViews(): ResponsiveEditorView[] {
    return [this._atlas_view, this._library_view, this._game_view, this._scene_editor_view]
  }

  /**
   * A `pixelrpg://join/<code>` link, from this launch or from a later
   * one re-dispatched into the running instance.
   *
   * Following the link IS the consent — there is no "someone wants you
   * to join, is that ok?" step — so this opens "Join a game" and joins,
   * and the dialog shows how it goes. The pending intent is consumed on
   * map rather than here: at construction time the window has nothing
   * to present a dialog over.
   *
   * Wired from the constructor, NOT from `_wireViewSignals`: the
   * application outlives any single `vfunc_map`, so connecting under
   * the window's `SignalScope` would stack a handler per remap.
   */
  private _wireJoinIntent(): void {
    const app = this.application as unknown as JoinIntentSource | null
    if (typeof app?.connect !== 'function') return
    app.connect('pixelrpg-intent', (_app: unknown, kind: string, roomId: string) => {
      if (kind === 'join' && roomId) this._session.presentJoin(roomId)
    })
  }

  /** Act on a link that arrived before this window could present anything. */
  private _consumeJoinIntent(): void {
    const app = this.application as unknown as JoinIntentSource | null
    if (typeof app?.consumePendingIntent !== 'function') return
    const intent = app.consumePendingIntent()
    if (intent?.kind === 'join' && intent.roomId) this._session.presentJoin(intent.roomId)
  }

  /**
   * Re-announce when the user renames or recolours themselves in
   * Preferences, so a session that is already running picks the change
   * up instead of waiting for the next one.
   *
   * Wired from the constructor for the same reason as the roster chips:
   * the identity service outlives any single `vfunc_map`, so a remap
   * under the window's `SignalScope` would stack a second handler.
   */
  private _wireCollabIdentity(): void {
    for (const property of ['display-name', 'colour'] as const) {
      this._collabIdentity.connect(`notify::${property}`, () => this._session.refreshLocalIdentity())
    }
    // Preferences › Together › "AI collaborator" and the live pause are
    // two views of one value: the preference seeds the action at
    // startup, the action writes the preference back on every toggle.
    // Three controls (Preferences, Together, the primary menu) that
    // each kept their own copy is how two of them end up lying.
    this._applyAssistantPreference()
    this._collabIdentity.connect('notify::assistant-enabled', () => this._applyAssistantPreference())
  }

  private _applyAssistantPreference(): void {
    this._actions?.assistantPaused.change_state(GLib.Variant.new_boolean(!this._collabIdentity.assistantEnabled))
  }

  /**
   * The app tier flows one way: service → this window → every view. The
   * views never write it back; the three switches all go through the
   * service (`app.full-view`, Preferences, `win.show-full-view`).
   */
  private _shareFullView(): void {
    const flags = GObject.BindingFlags.SYNC_CREATE
    this._uiTier.bind_property('full-view', this, 'full-view', flags)
    for (const view of [this._atlas_view, this._scene_editor_view, this._library_view, this._game_view]) {
      this.bind_property('full-view', view, 'full-view', flags)
    }
  }

  get low(): boolean {
    return this.has_css_class('low')
  }

  set low(value: boolean) {
    if (this.low === value) return
    if (value) this.add_css_class('low')
    else this.remove_css_class('low')
    this.notify('low')
  }

  get fullView(): boolean {
    return this._fullView
  }

  set fullView(value: boolean) {
    if (this._fullView === value) return
    this._fullView = value
    this.notify('full-view')
    this._somethingChanged()
  }

  /**
   * Flip to Full view from where a wall was hit, and put the way back on
   * screen: a toast whose Undo returns to Simple view. The switch is
   * global on purpose — a per-panel reveal is thirty remembered states
   * nobody can explain, and an unremembered one is a wall the child
   * re-finds every session.
   */
  private _revealFullView(): void {
    this._uiTier.fullView = true
    this._toasts.showUndoToast(_('Full view on'), {
      undo: () => {
        this._uiTier.fullView = false
      },
      left: () => this._uiTier.fullView,
    })
  }

  /**
   * Build the `win` action group. Each group gets a context listing only
   * what it needs; the returned handles are the stateful actions the
   * window keeps driving afterwards.
   */
  private _installActions(): void {
    const group = new Gio.SimpleActionGroup()
    const hasProject = () => this._loadedProject != null
    const showToast = (message: string) => this._toasts.showToast(message)

    const { mode, libraryChip, gameSection } = installViewActions(group, {
      hasProject,
      setView: (view) => this._router.setView(view),
      prepareView: (view) => this._prepareView(view),
      setLibraryChip: (chip) => this._landOnChip(chip),
      setGameSection: (section) => this._game_view.openSection(section),
      selectedSceneId: () => this._scenes.selectedAtlasSceneId,
      openScene: (sceneId) => this._openFromWorld(sceneId),
      selectScene: (sceneId) => this._selectScene(sceneId),
      showInWorld: (sceneId) => {
        this._router.setView('world')
        this._selectScene(sceneId)
      },
      dismissToasts: () => this._toasts.dismissToasts(),
      retryPictures: () => void this._missingPictures.retry(),
      dismissCoachMark: () => this._scene_editor_view.dismissCoachMark(),
      focusFirstSteps: () => {
        if (!this._shownFirstStep()) return
        this._foldFirstSteps(false)
        this._scene_editor_view.focusFirstSteps()
      },
      leaveMap: () => {
        if (this._router.currentView !== 'map' || !this._find.goBack()) this._leaveMap()
      },
      find: () => {
        if (this._isTestRunOn()) this._toasts.showToast(_('Stop the game first.'))
        else this._find.present()
      },
      focusPlacement: (mapId, placementId) => this._focusPlacement(mapId, placementId),
      showFullView: () => this._revealFullView(),
      showShortcuts: () => presentShortcutsDialog(this, this.players),
      editCredit: (target) => this._game_view.editCredit(target),
      editRoutine: (routineId) => this._game_view.editRoutine(routineId),
      visitRoutine: (routineId) => {
        const from = this.get_focus()
        const back = from ? returnTo(from) : () => {}
        // An edit on the map tells the Game page nothing, and the action that leads here may be new.
        this._gameCtl?.refresh()
        this._game_view.visitRoutine(routineId, this, { mayLeave: !this.get_visible_dialog(), back })
      },
      editItem: (itemId) => this._game_view.editItem(itemId),
      editTask: (taskId) => this._game_view.editTask(taskId),
      presentDeleted: (page) => this._deletedPages.present(page),
    })

    installProjectActions(group, {
      openProject: () => this._projects.openFromDialog(),
      presentRecentProjects: () => this._presentRecentProjects(),
      createProject: () => void this._projects.create(),
      closeProject: () => void this._projects.close(),
      enableGameSystem: (id) => this._projectStore.setGameSystemEnabled(id, true),
      useGameSystem: (id) => this._useGameSystem(id),
      sayGone: (name, words, byPeer) => this._toasts.sayGone(name, words, byPeer),
    })

    installZoomActions(group, {
      targetsAtlas: () => this._router.currentView === 'world',
      sheet: () => {
        if (this._router.currentView === 'library') return this._library_view.tilesView.sheetZoom
        // Beside a map the keys are the map's, unless somebody went to the tiles by keys.
        const focus = this.get_focus()
        return focus instanceof TileSheet ? focus.zoom : null
      },
      stepAtlasZoom: (delta) => this._atlas_view.stepZoom(delta),
      resetAtlasZoom: () => this._atlas_view.resetZoom(),
      fitAtlas: () => this._atlas_view.fitAtlas(),
      stepEngineZoom: (delta) => this._stepZoom(delta),
      resetEngineZoom: () => {
        this._engineCtl.engine?.resetZoom()
        this._scene_editor_view.setZoom(this._engineCtl.getCameraZoom() ?? 1)
      },
    })

    const { tool, undo, redo } = installEditingActions(group, {
      setEngineTool: (next) => this._engineCtl.engine?.setActiveTool(next),
      setViewTool: (next) => this._scene_editor_view.setActiveTool(next),
      setEngineObjectBrush: (defId) => this._engineCtl.engine?.setObjectBrush(defId),
      setViewObjectBrush: (defId) => {
        this._newThing.handChanged(defId)
        this._toasts.settle(Matter.ThingInHand)
        if (this._scene_editor_view.setArmedObjectBrush(defId) && !this._isPutItThereSaid) this._sayTapTheMap()
      },
      // The view owns the engine write here, unlike the object brush:
      // the terrain address needs the sprite set the sheet has open,
      // which only the view knows.
      setViewTerrain: (terrainId) => this._scene_editor_view.selectTerrainBrush(terrainId),
      setSelectedPlacements: (ids) => this._engineCtl.engine?.setSelectedPlacements([...ids]),
      editZones: (zoneId) => (zoneId ? this._scene_editor_view.editZones(zoneId) : this._scene_editor_view.openZones()),
      findTiles: () => {
        if (this._router.currentView === 'map') this._scene_editor_view.openFind()
      },
      takeReadyMade: (id) => this._takeReadyMade(id),
      highlightPlacement: (id) => this._scene_editor_view.highlightPlacement(id),
      revealInspector: () => this._scene_editor_view.revealForSelection(),
      // The view decides where "Selected" lives — phone sheet or wide
      // inspector — so naming the page is enough; revealing the drawer
      // by hand here would fight the sheet on phone.
      editPlacement: () => this._scene_editor_view.showSheetPage('selected'),
      copyPlacement: () => this._scene_editor_view.copySelectedPlacement(),
      movePlacement: () => this._scene_editor_view.armPlacementMove(),
      deletePlacement: () => this._scene_editor_view.deleteSelectedPlacement(),
      // Through the view's signal rather than straight into the flow:
      // the action, the canvas menu and the Selected page's row then
      // all arrive by one road, and only the view knows what is
      // selected.
      doorTarget: () => this._scene_editor_view.requestDoorTargetForSelection(),
      drawRound: () => this._scene_editor_view.drawRoundForSelection(),
      drawOnGround: (cell, picture, isAlone) => {
        const mapId = this._engineCtl.engine?.currentMapId
        const view = this._scene_editor_view
        if (mapId) void drawOnGround(this._projectStore, view, { mapId, cell, picture, isAlone })
      },
      undo: () => {
        if (this._arrivals.undoTap()) return
        const step = this._step('undo', () => this._engineCtl.engine?.undo())
        if (step) this._sayStep('undo', step)
      },
      redo: () => {
        const step = this._step('redo', () => this._engineCtl.engine?.redo())
        if (step) this._sayStep('redo', step)
      },
      createLayer: (plane) => this._createLayer(plane),
    })

    const { objects, grid, transparency, walls } = installInspectorActions(group, {
      sidebarOwner: this,
      // Read once, here: the grid is a per-session toggle the user flips
      // constantly, so the preference seeds it and never tracks it. No
      // engine exists yet — `syncEngineState` pushes the action's state
      // into every engine it builds (`RESYNCED_WIN_ACTIONS`).
      showGridDefault: this._editorDefaults.showGrid,
      showSheetPage: (name) => this._scene_editor_view.showSheetPage(name),
      setEngineObjectsVisible: (visible) => this._engineCtl.engine?.setObjectsVisible(visible),
      setEngineShowGrid: (showGrid) => this._engineCtl.engine?.setShowGrid(showGrid),
      setEngineDimInactiveLayers: (dim) => this._engineCtl.engine?.setDimInactiveLayers(dim),
      setEngineShowWalls: (showWalls) => this._engineCtl.engine?.setShowWalls(showWalls),
    })

    const { performBack } = installBackActions(group, {
      backState: () => ({
        guest: this._router.currentView === 'guest',
        running: this._actions?.play.get_state()?.get_boolean() ?? false,
        paused: this._engineCtl.engine?.getRuntimeSnapshot()?.paused ?? false,
        skipOffered: this._engineCtl.engine?.getRuntimeSnapshot()?.skipOffered ?? false,
        questionLeavable: this._engineCtl.engine?.getRuntimeSnapshot()?.ask?.leavable ?? false,
        sidebarOpen: this._router.currentView === 'world' && this._atlas_view.sidebarOverlayOpen,
        inMap: this._router.currentView === 'map',
        picking: this._scene_editor_view.isPicking,
        sheetOpen: this._scene_editor_view.sheetOpen,
        movingThing: this._engineCtl.engine?.excalibur?.isDraggingThing() ?? false,
        hasSelection: this._scene_editor_view.hasSelection(),
        toolTaken: this._actions !== null && stringState(this._actions.tool) !== 'select',
        foundHere: this._find.isFoundHere,
        foundSelected: this._find.isFoundSelected,
        pushedPage: pushedPageFor(this._router.currentView ?? '', {
          library: this._library_view.hasPushedPage(),
          game: this._game_view.hasPushedPage(),
        }),
      }),
      leaveGuest: () => this._guest_view.back(),
      leaveMenu: () => this._engineCtl.engine?.leaveMenu(),
      skipScene: () => this._engineCtl.engine?.skipScene(),
      leaveQuestion: () => this._engineCtl.engine?.leaveQuestion(),
      stopRun: () => this._stopRun(),
      endPick: () => this._scene_editor_view.endPick(),
      putThingBack: () => void this._engineCtl.engine?.excalibur?.putThingBack(),
      collapseSheet: () => void this._scene_editor_view.collapseSheet(),
      clearSelection: () => void this._scene_editor_view.clearSelection(),
      putToolAway: () => this._putToolAway(),
      leaveFound: () => void this._find.goBack(),
      popPage: () => {
        if (this._router.currentView === 'game') this._game_view.popPage()
        else this._library_view.popPage()
      },
      leaveMap: () => this._leaveMap(),
      closeSidebar: () => this._atlas_view.closeSidebarOverlay(),
    })

    const { play, playAsSeveral, begin } = installPlaytestActions(group, {
      saveEdits: () => {
        this.saveEdits()
        // The run may end on another map, and this one opens again where it is now.
        this._places.save()
      },
      setRuntimeMode: (playing, asSeveral) => {
        if (playing) this._newDoor.drop()
        // The run shows what is being typed, too.
        if (playing) finishTyping(this)
        this._testRun.setPlaying(playing, asSeveral)
      },
      togglePause: () => void this._togglePause(),
      setViewPlaying: (playing) => {
        this._scene_editor_view.setPlaying(playing)
        if (playing) this._sounds.stopListening()
        if (playing) this._runReturn.began(this._playFromStart.mapLeftBehind())
        // Sampled at once, so what the run left is not taken for a later pan.
        this._places.save()
        if (playing) {
          // What was said about the editor would lie over the game.
          this._toasts.dismissToasts()
          this._firstSteps.runStarted()
          this._bridgeNotice.runBegan()
          this._liveState.start()
          this._runDoor.runBegan()
          this._liveRefresh.afterTick()
        } else {
          this._liveState.stop()
          this._runDoor.runEnded()
          this._toasts.runEnded()
          this._sayWhoWaits()
          // First, so that the way back knows the page.
          this._playFromStart.runEnded()
          this._runReturn.ended()
          this._gameName.runEnded()
          // After the way back to the page the run was started from.
          queueMicrotask(() => this._collabPresenceCtl.catchUp())
        }
        this._broadcastPlace()
      },
      playPlace: () => this._playFromStart.place(),
      reachStartMap: () => this._playFromStart.reachMap(),
      newGame: (asSeveral) => {
        // Restart does not pass through "stopped": the old run's held toasts go here.
        this._toasts.runEnded()
        this._bridgeNotice.runBegan()
        finishTyping(this)
        return this._testRun.beginAnew(asSeveral)
      },
    })
    this._beginRun = begin

    const { share, assistantPaused } = installSessionActions(group, {
      presentShareDialog: () => this._session.presentTogether(),
      presentJoinDialog: () => this._session.presentJoin(),
      setAssistantPaused: (paused) => {
        this._assistantState.setPaused(paused)
        // Persist, so the Preferences row, Together's switch and the
        // primary menu never disagree, and so the choice survives a
        // restart. Writing an unchanged value is a no-op upstream, which
        // is what stops this and `_applyAssistantPreference` from
        // bouncing off each other.
        this._collabIdentity.assistantEnabled = !paused
      },
      setEngineAssistantPaused: (paused) => this._engineCtl.engine?.excalibur?.setAssistantPaused(paused),
      setViewAssistantPaused: (paused) => {
        for (const view of this._rosterViews()) view.setAssistantPaused(paused)
      },
    })

    const library = this._library_view
    installCastActions(group, {
      hasProject,
      showToast,
      showCharacters: () => this._showLibrary('characters'),
      presentNewCharacter: () => library.castView.presentNewCharacterDialog(),
      focusCharacter: (id) => library.castView.focusCharacter(id),
      focusCharacterBySheet: (sheetId) => library.castView.focusCharacterBySheet(sheetId),
      presentNewAnimation: (sheetId) => library.castView.presentNewAnimationForSheet(sheetId),
      placeOnMap: (defId) => this._placeOnMap(defId),
      showAnimationMenu: (animId) => library.castView.popupAnimationMenu(animId),
      deleteCharacter: (id) => library.castView.deleteCharacter(id),
      copyCharacter: (id) => this._presentCopy('cast', id || library.castView.activeItemId),
    })

    installTileActions(group, {
      hasProject,
      showToast,
      showGraphics: () => this._showLibrary('graphics'),
      presentAppearanceImport: () => library.tilesView.presentAppearanceImportDialog(),
      presentTilesetImport: () => {
        if (this._router.currentView === 'map') this._importForMap()
        else library.tilesView.presentTilesetImportDialog()
      },
      drawTiles: () => {
        if (this._router.currentView === 'map') this._drawForMap()
        else
          void drawToPaint(this._projectStore, this, ({ spriteSetId }) => library.tilesView.focusTileset(spriteSetId))
      },
      presentMoreTiles: () => this._presentMoreTiles(),
      paintWithSheet: (spriteSetId) => void this._paintWithSheet(spriteSetId),
      presentAddGraphics: () => library.tilesView.presentAddGraphicsDialog(),
      focusTileset: (id) => library.tilesView.focusTileset(id),
      focusAppearance: (id) => library.tilesView.focusAppearance(id),
      selectTileset: (spriteSetId) => this._selectTileset(spriteSetId),
      addStarterPack: (packId) => void this._addStarterPack(packId),
      editTerrains: (target) => library.tilesView.editTerrains(target),
    })

    installObjectActions(group, {
      hasProject,
      showToast,
      showThings: () => this._showLibrary('things'),
      presentNewThing: () => {
        this._prepareView('library')
        library.objectsView.presentNewThing(undefined, () => {
          if (this._mapForNewThing() === null) this._showLibrary('things')
        })
      },
      createFromTemplate: (templateId) => this._objectsCtl?.createFromTemplate(templateId),
      focusObject: (id) => library.objectsView.focusObject(id),
      toggleCastMember: (id) => this._objectsCtl?.toggleCastMember(id),
      deleteThing: (id) => library.objectsView.deleteThing(id),
      copyThing: (id) => this._presentCopy('things', id || library.objectsView.activeItemId),
      placeOnMap: (defId) => this._placeOnMap(defId),
    })

    const { renameMap, duplicateMap, deleteMap, startMap } = installMapActions(group, {
      hasProject,
      showToast,
      presentNewMap: () => this._presentNewMap(),
      createMapWith: (name, spriteSetId, floorSpriteId) => {
        const isInGame = this._loadedProject?.resource.data?.spriteSets.some(({ id }) => id === spriteSetId)
        const pack = isInGame ? undefined : choicesOfPacks(new Set()).find(({ id }) => id === spriteSetId)
        void Promise.resolve(isInGame ? this._tilesetChoice(spriteSetId) : pack).then((set) => {
          if (!set) return
          const floor = floorSpriteId >= 0 ? floorSpriteId : undefined
          const ground = { spriteSetId: set.id, floorSpriteId: floor }
          void this._createMap({ name, size: { columns: 20, rows: 14 }, ground })
        })
      },
      presentRenameMap: () => this._presentRenameMap(),
      presentDuplicateMap: () => this._presentDuplicateMap(),
      confirmDeleteMap: () => this._confirmDeleteMap(),
      startHere: () => this._startMapHere(),
      presentMapMusic: () => this._presentMapMusic(),
      presentMapSize: () => this._presentMapSize(),
      presentMapMood: (id) => this._presentMapMood(id),
      mapSidebarOwner: this._atlas_view.sidebarSplit,
      toggleSidebar: () => {
        const view = this._router.currentView
        if (view === 'map') group.activate_action('toggle-inspector', null)
        else if (view === 'world') group.activate_action('toggle-map-sidebar', null)
      },
      nextPane: () => this._nextPane(),
    })

    installConnectionActions(group, {
      openMap: (mapId, then) => this._scenes.open(mapId, then),
      clearDoorTarget: (placementId) => this._scene_editor_view.clearDoorTargetAt(placementId),
      askWhereDoorGoes: (placementId) => this._askWhereDoorGoes(placementId),
      showToast,
    })

    installWindowAccels(this.get_application())
    watchInput(this)
    swipePastFields(this)
    installWindowShortcuts(this, {
      performBack: (byEsc) => performBack(byEsc) !== 'none',
      togglePause: () => this._togglePause(),
      deleteThing: () =>
        this._router.currentView === 'map' &&
        !this._scene_editor_view.isPicking &&
        !this._engineCtl.engine?.excalibur?.isDraggingThing() &&
        this._scene_editor_view.deleteSelectedPlacement(),
      game: () => this._guest_view.game ?? this._engineCtl.engine,
      running: () => this._isTestRunOn() || this._guest_view.game !== null,
    })
    keepKeyboardPlace(this, {
      page: () => this._shownPage(),
      home: () => this._keyboardHome(),
      running: () => this._isTestRunOn() || this._guest_view.game !== null,
    })
    keepTypingPlace(this)

    this.insert_action_group('win', group)
    this._winActions = group
    this._actions = {
      mode,
      libraryChip,
      gameSection,
      tool,
      play,
      playAsSeveral,
      objects,
      grid,
      transparency,
      walls,
      share,
      assistantPaused,
      undo,
      redo,
      renameMap,
      duplicateMap,
      deleteMap,
      startMap,
    }
  }

  // ────────────────────────────────────────────────────────────
  // Map verbs (REDESIGN.md § 6.1)
  // ────────────────────────────────────────────────────────────

  /** The atlas card the map verbs act on, or `null` with none selected. */
  private _selectedScene(): { id: string; name: string } | null {
    const id = this._scenes.selectedAtlasSceneId
    if (!id) return null
    const scene = this._scenes.getScene(id)
    return scene ? { id: scene.id, name: scene.name } : null
  }

  /**
   * Keep the four selection-driven map verbs honest: a verb with no
   * target is insensitive, not a toast after the fact. Delete also needs
   * a second map to fall back to (`ProjectStore.removeMap` refuses the
   * last one) and Start the game here is pointless on the map that
   * already starts it.
   */
  private _refreshMapActions(): void {
    const actions = this._actions
    if (!actions) return
    const selected = this._selectedScene()
    actions.renameMap.set_enabled(selected != null)
    actions.duplicateMap.set_enabled(selected != null)
    actions.deleteMap.set_enabled(selected != null && this._scenes.scenes.length > 1)
    actions.startMap.set_enabled(selected != null && this._projectStore.startMapId() !== selected.id)
  }

  /** `win.new-map` — the atlas FAB. */
  private _presentNewMap(): void {
    void this._presentNewMapAsync()
  }

  /**
   * A tileset of the game that the New map dialog can offer. `null`
   * for figures and clothes, or one whose image cannot be read.
   */
  private async _tilesetChoice(spriteSetId: string): Promise<TilesetChoice | null> {
    const project = this._loadedProject
    try {
      const engineSet = await project?.resource.getSpriteSet(spriteSetId)
      if (!engineSet || (engineSet.data.kind ?? 'tileset') !== 'tileset') return null
      const gdkSet = await GdkSpriteSetResource.fromEngineResource(engineSet)
      return choiceOfSheet(spriteSetId, gdkSet)
    } catch (error) {
      console.warn('[ApplicationWindow] Tileset preview failed:', error)
      return null
    }
  }

  private async _presentNewMapAsync(goOn?: (mapId: string) => void): Promise<void> {
    const refs = this._loadedProject?.resource.data?.spriteSets ?? []
    const found = await Promise.all(refs.map((ref) => this._tilesetChoice(ref.id)))
    const tilesets = found.filter((t): t is TilesetChoice => t != null)
    // Preselect what the open map (else the start map) already paints with.
    const maps = this._projectStore.mapDatas()
    const reference = maps.find((m) => m.id === (this._scenes.currentSceneId ?? this._projectStore.startMapId()))
    const selectedTilesetId = reference?.spriteSets?.find((r) => tilesets.some((t) => t.id === r.id))?.id ?? null
    presentNewMapDialog(
      this,
      {
        suggestedName: this._projectStore.suggestMapName(_('Map %d')),
        // The Custom size rows are a Full-view affordance: three named
        // presets are the whole choice a child has to make.
        fullView: this._fullView,
        tilesets: [...tilesets, ...choicesOfPacks(new Set(refs.map(({ id }) => id)))],
        selectedTilesetId,
      },
      (request) => void this._createMap(request, goOn),
    )
  }

  /**
   * Create the map and open it — § 6.1 wants the new map on screen, and
   * a blank map is useless to look at from across the atlas.
   *
   * The open has to wait for the `maps-changed` handler to have loaded
   * the file into the live resource and told the navigator about the new
   * scene; `_mapsRefresh` is that in-flight work. A door that asked for the
   * map goes on with it in its own way (`goOn`).
   *
   * Tiles the game does not have yet come first: a peer needs the sheet
   * before the map that is painted with it. No tiles, no map: its ground
   * would show nothing.
   */
  private async _createMap(
    { name, size, ground }: NewMapRequest,
    goOn = (id: string) => {
      this._newMapId = id
      this._scenes.open(id)
    },
  ): Promise<void> {
    const project = this._loadedProject
    const pack = loadTilesetPacks().find(({ pack }) => pack.id === ground?.spriteSetId)
    // `isShown`: the map shows that it worked, but a failure is said.
    const isThere =
      !pack || (await this._projectStore.addStarterPack(pack.pack, pack.descriptorPath, null, { isShown: true }))
    if (!isThere || this._loadedProject !== project) return
    // The first layer is named in the window, not the store: the store is
    // UI-free and this string is user-visible.
    const id = this._projectStore.createMap(name, size, _('Ground'), ground)
    if (!id) return
    void this._mapsRefresh.then(() => goOn(id))
  }

  /** The map that was just made and is opening for the first time. */
  private _newMapId: string | null = null

  /** A map is up: a new one begins with an empty hand, and an empty one says what it wants. */
  private _beginMap(mapId: string): void {
    const isNew = this._newMapId === mapId
    this._newMapId = null
    // The thing the eraser left is on the map before.
    this._toasts.settle(Matter.EmptyMap, Matter.NotErased)
    const map = this._loadedProject?.resource.maps.get(mapId)?.mapData
    if (!map || this._isTestRunOn() || this._scene_editor_view.isPicking) return
    const isBlank = isBlankMap(map)
    if (isNew || isBlank) {
      const tool = toolForNewMap(isBlank, this._actions ? (stringState(this._actions.tool) as EditorTool | null) : null)
      if (isNew) this.activateAction('win', 'set-object-brush', '')
      if (tool) this.activateAction('win', 'set-tool', tool)
    }
    if (!isBlank || map.spriteSets.length === 0) return
    // A phone has tiles in the strip below the map already, and its sheet would cover the map.
    if (!this._scene_editor_view.inspectorCollapsed) this._scene_editor_view.showSheetPage('brush')
    const words = forInput(this, {
      mouse: _('This map is still empty. Choose a tile and click the map: that is its ground.'),
      finger: _('This map is still empty. Choose a tile and tap the map: that is its ground.'),
    })
    this._toasts.about(Matter.EmptyMap, () => this._toasts.showNotice(words, undefined, undefined, 0))
  }

  /** `win.rename-map` — a dialog, see TODO.md for why not inline. */
  private _presentRenameMap(): void {
    const selected = this._selectedScene()
    if (!selected) return
    void promptRename(this, { heading: _('Rename map'), current: selected.name }).then((name) => {
      if (name) this._projectStore.renameMap(selected.id, name)
    })
  }

  /**
   * `win.duplicate-map` — asks for the copy's name, pre-filled with
   * `Copy of <name>`. Deliberately does NOT open the duplicate: jumping
   * into it would lose the place on the World page. Its card is shown there.
   */
  private _presentDuplicateMap(): void {
    const selected = this._selectedScene()
    if (!selected) return
    const suggested = this._projectStore.suggestDuplicateName(selected.id, _('Copy of %s'))
    void promptRename(this, {
      heading: _('Copy map'),
      current: suggested,
      confirmLabel: _('Copy'),
    }).then((name) => {
      const id = name && this._projectStore.duplicateMap(selected.id, name)
      if (!id) return
      void this._mapsRefresh.then(() => {
        this._selectScene(id)
        this._atlas_view.showReturned(id)
      })
    })
  }

  /** `win.copy-character` / `win.copy-thing`: ask for the name of the second one, and show it. */
  private _presentCopy(kind: 'cast' | 'things', id: string): void {
    const store = this._projectStore
    const original = store.findEntity(id)
    if (!original) return
    void promptRename(this, {
      heading: kind === 'cast' ? _('Copy character') : _('Copy thing'),
      current: copiedName(store, id, _('Copy of %s')),
      confirmLabel: _('Copy'),
    }).then((name) => {
      const made = name && copyEntity(store, id, name)
      if (!made) return
      if (kind === 'cast') void this._castCtl?.refresh().then(() => this._library_view.castView.focusCharacter(made.id))
      else this._library_view.objectsView.focusObject(made.id)
      this._toasts.showUndoToast(
        _('Copied “%s”').replace('%s', () => original.name),
        made.offer,
      )
    })
  }

  /** `win.delete-map` — the question names the maps with doors that break. */
  private _confirmDeleteMap(): void {
    const selected = this._selectedScene()
    if (!selected) return
    const visitors = markersAt(this._placeMarkers(), 'map', selected.id).map(({ name }) => name)
    const doorsOn = this._projectStore.mapsLeadingTo(selected.id)
    confirmMapDelete(this, { name: selected.name, doorsOn, visitors }, () => {
      const offer = this._projectStore.removeMap(selected.id)
      if (offer) this.reportDeleted(selected.name, offer)
    })
  }

  private readonly _deletedPages = new DeletedPages(this, this._projectStore, {
    showDeleted: (pages) => {
      const { castView, objectsView, tilesView } = this._library_view
      for (const view of [this._atlas_view, castView, objectsView, tilesView, this._game_view]) view.showDeleted(pages)
    },
    say: (text) => this._toasts.showToast(text),
    showMap: (id) => void this._mapsRefresh.then(() => this._atlas_view.showReturned(id)),
    showEntity: (id) => this._openEntity(id),
    showSheet: (id) => this._library_view.tilesView.showReturned(id),
  })

  private _refreshLayers(): void {
    const sceneId = this._scenes.currentSceneId
    const mapData = sceneId ? this._loadedProject?.resource.maps.get(sceneId)?.mapData : undefined
    if (mapData) this._scene_editor_view.refreshLayers(mapData)
  }

  /** Canvas to side panel, and from anywhere else back to the canvas. */
  private _nextPane(): void {
    const game = this._engineCtl.engine
    if (this._router.currentView !== 'map' || !game) return
    const focus = this.get_focus()
    if (focus === game || focus?.is_ancestor(game)) this._scene_editor_view.focusSidePanel()
    else game.grab_focus()
  }

  /** `win.start-map` — point `startup.initialMapId` at the selection. */
  private _startMapHere(): void {
    const selected = this._selectedScene()
    if (!selected) return
    if (this._projectStore.setStartMap(selected.id)) {
      this._toasts.showToast(_('The game now starts on “%s”').replace('%s', () => selected.name))
    }
  }

  /**
   * Every map the door could lead to, for the § 6.2 picker.
   *
   * The subtitles are the SAME caption the sidebar puts under a
   * map (`mapCaption` over `mapSelectionFacts`), including the
   * things count when the Library is in full view — two lists of the
   * same maps that described them differently would read as two
   * different sets of maps.
   *
   * The door's own map is included: a staircase between two floors
   * authored as one map is a door to itself.
   *
   * Read from the maps as they are now: what World shows is only brought up
   * to date there, and would count the doors as they were before this one.
   */
  private _doorTargetOptions(): DoorTargetMapOption[] {
    const project = this._loadedProject
    if (!project) return []
    const { scenes, teleports } = buildAtlasWorld(project.resource)
    return scenes.map((scene) => ({
      id: scene.id,
      name: scene.name,
      subtitle: mapCaption(mapSelectionFacts(scene, teleports), { things: this._fullView }),
    }))
  }

  /** A map's display name for a sentence about it, falling back to its id. */
  private _mapNameOf(mapId: string): string {
    return this._scenes.getScene(mapId)?.name ?? mapId
  }

  /**
   * Where WE are, for the awareness frame (REDESIGN.md § 4.7).
   *
   * The router's destination plus the id of the thing open there: the
   * scene id in the map editor, the selected item in the Library. The
   * other destinations are a place with no id — "Mia is in Game" is the
   * whole of what there is to say about them.
   */
  private _localPlace(): AwarenessPlace | null {
    const view = this._router.currentView
    if (!view) return null
    if (view === 'map') {
      const sceneId = this._scenes.currentSceneId
      const playing = this._engineCtl.engine?.isRuntimeMode() ? { playing: true as const } : {}
      return sceneId ? { view, id: sceneId, ...playing } : { view, ...playing }
    }
    if (view === 'library') {
      const id = this._library_view.activeItemId
      return id ? { view, id } : { view }
    }
    return { view }
  }

  /** The page that is open, down to the thing on it. */
  private _openPage(): string {
    const { chip } = this._library_view
    const view = this._localPlace()?.view
    return JSON.stringify([view, view === 'library' ? chip : view === 'game' ? this._game_view.section : ''])
  }

  /**
   * Announce where we are and repaint the dots.
   *
   * Called from each navigation funnel rather than from the router
   * alone, because a selection change inside the Library moves us as
   * far as a peer is concerned without any page changing.
   */
  private _broadcastPlace(): void {
    this._toasts.pageMoved()
    this._find.moved()
    this._toasts.syncMap()
    this._session.connectedCollab()?.awareness.setLocalPlace(this._localPlace())
    this._pushPeerMarkers()
    // Our own Together row names where we are, and nothing else
    // re-renders it when we are the one who moved.
    this._session.refreshTogether()
  }

  /**
   * Hand every roster view the peers standing on each of its things.
   *
   * Only REMOTE places go in: a dot on the card you are already looking
   * at tells you nothing, and the in-process assistant has no place of
   * its own — it edits whatever map its host has open, and its
   * attribution is the edit flash, not a dot.
   */
  private _pushPeerMarkers(): void {
    const markers = this._placeMarkers()
    for (const view of this._rosterViews()) view.setPeerMarkers(markers)
  }

  private _placeMarkers(): PlaceMarkers {
    return buildPlaceMarkers(this._collabPresenceCtl.getParticipants(), this._remotePlaces())
  }

  /** Each networked peer's announced place. Ours is never on the wire. */
  private _remotePlaces(): ReadonlyMap<string, AwarenessPlace> {
    const places = new Map<string, AwarenessPlace>()
    for (const peer of this._session.connectedCollab()?.awareness.getPeers() ?? []) {
      if (peer.info.place) places.set(peer.peerId, peer.info.place)
    }
    return places
  }

  private _placeLabels(): Record<string, string> {
    return {
      welcome: _('Projects'),
      world: _('World'),
      library: _('Library'),
      game: _('Game'),
      playing: _('%s · playing'),
      map: _('A map'),
    }
  }

  /** Where the followed friend is when the camera cannot go along, for the banner on the map. */
  private _followedAway(peerId: string | null): FollowedAway | null {
    const place = peerId === null ? undefined : this._remotePlaces().get(peerId)
    if (!place) return null
    if (place.view === 'map') return place.playing ? 'playing' : null
    const page = this._placeLabels()[place.view]
    return page ? { page } : null
  }

  /**
   * Where everyone is, as a sentence (REDESIGN.md § 4.7's "Link's Tree
   * House" on each Together row).
   *
   * A peer who joined an older build — or has simply not navigated
   * since connecting — announces no place, and Together leaves that
   * row's subtitle empty rather than guessing. Our own row reads the
   * live window: we never send ourselves an awareness frame.
   */
  private _peerLocations(): ReadonlyMap<string, string> {
    const labels = this._placeLabels()
    const locations = new Map<string, string>()
    const places = new Map(this._remotePlaces())
    const own = this._localPlace()
    if (own) places.set(this._session.selfPeerId, own)
    for (const [peerId, place] of places) {
      const sentence = describePlace(place, (sceneId) => this._scenes.getScene(sceneId)?.name ?? null, labels)
      if (sentence) locations.set(peerId, sentence)
    }
    return locations
  }

  /**
   * The write behind the atlas's drag-to-connect (REDESIGN.md § 6.2's
   * expert path): the door `placementId` on `mapId` now leads to
   * `tile` of `targetMapId`.
   *
   * Opens the DOOR's map first and leaves the user there, for the same
   * reason the connection verbs do: the edit is a command on that map's
   * own undo stack, and dropping the user back on the atlas would park
   * an undo entry on a stack they are not looking at.
   *
   * No door back is placed. The picker flow offers one because it has
   * already asked the person two questions and can ask a third; a drag
   * is one gesture meaning one arrow, and quietly writing a second
   * placement onto the target map would be an edit nobody asked for.
   * The way back is a drag from the other side.
   */
  private _retargetDoor(mapId: string, placementId: string, targetMapId: string, tile: Tile): void {
    this._scenes.open(mapId, () => {
      if (this._scene_editor_view.pointDoorAt(placementId, targetMapId, tile)) {
        this._toasts.showToast(_('This door now leads to “%s”').replace('%s', () => this._mapNameOf(targetMapId)))
      } else {
        this._toasts.showToast(_('Could not set where this door leads'))
      }
    })
  }

  /** How many can play the open game together; one without a game. */
  get players(): number {
    return playersOf(this._projectStore.data ?? {})
  }

  private _showPlayers(): void {
    const { players } = this
    this._actions?.playAsSeveral.set_enabled(severalCanPlay(players))
    for (const view of [this._atlas_view, this._library_view, this._game_view, this._scene_editor_view]) {
      view.setPlayers(players)
    }
  }

  private _isTestRunOn(): boolean {
    return this._actions?.play.get_state()?.get_boolean() ?? false
  }

  /** End the run: Stop, a back out of it, "Quit" in its pause menu, leaving the editor. */
  private _stopRun(): void {
    this._actions?.play.change_state(GLib.Variant.new_boolean(false))
  }

  /** Whoever pauses wants the game's menu next, so the keyboard goes there too. */
  private _togglePause(): boolean {
    const engine = this._engineCtl.engine
    const toggled = !!engine && (engine.excalibur?.pauseRun() || engine.excalibur?.resumeRun() || false)
    if (toggled) engine.grab_focus()
    return toggled
  }

  /**
   * Back to World from the map editor, with the atlas on the map just
   * left (REDESIGN.md § 3.4 step 5). Both gestures route here —
   * `win.back-to-atlas` (the editor's own back buttons, the MCP bridge,
   * `scripts/smoke/drive.py`) and `win.back` — so the header button and
   * `Esc` cannot land in different places.
   *
   * Centring only, no zoom: the atlas is a `Gtk.Fixed` surface whose
   * zoom is the card-preview scale the user chose, not a camera.
   */
  private _leaveMap(): void {
    this._scene_editor_view.finishRound()
    const sceneId = this._scenes.currentSceneId
    this._router.setView('world')
    if (sceneId) this._atlas_view.focusScene(sceneId)
  }

  /** Open a map at the spot of it somebody looks into in World, else where it was left. */
  private _openFromWorld(sceneId: string): void {
    this._places.ask(sceneId, this._atlas_view.spotOf(sceneId))
    this._scenes.open(sceneId)
  }

  private _selectScene(sceneId: string): void {
    this._atlas_view.focusScene(sceneId)
    this._scenes.selectedAtlasSceneId = sceneId
    this._refreshMapActions()
  }

  /**
   * THE way to what a link is about, wherever somebody taps it: "Find", the
   * Checkup, "Used in", the texts of a language. The page opens, and the row the
   * link means is open, in sight, and has the focus.
   */
  goTo(link: CheckupLink): void {
    const { action, target, row } = link
    if (action === 'win.focus-placement' && Array.isArray(target)) {
      const [mapId, placementId] = target
      this._focusPlacement(mapId, placementId, () => this._revealRow(link))
      return
    }
    // The pages of a task and an item lie on the Game page, and do not lead there by themselves.
    if (placeOf(link)?.view === 'game') this._router.setView('game')
    this.activateAction('win', action.replace('win.', ''), target)
    if (row) this._revealRow(link)
  }

  private _revealRow(link: CheckupLink): void {
    const { row } = link
    const store = this._projectStore
    if (!row || !store.data) return
    const { currentView } = this._router
    const isStillHere = () => this._router.currentView === currentView
    const showWords = () => {
      if (row.kind !== 'text') return
      revealWords(() => this.get_visible_dialog() ?? this._pageOf(currentView), row.words, isStillHere)
    }
    const step = stepOf(holderOf(link, store.data, store.mapDatas()), row)
    if (step) this._revealStep(link, step, showWords)
    else {
      if (currentView === 'map') this._scene_editor_view.showSheetPage('selected')
      const page = () => this._pageOf(currentView)
      if (row.kind === 'state') revealNamed(page, stateRowName(row.state), isStillHere)
      else if (row.kind === 'presence') revealNamed(page, PRESENCE_ROW_NAME, isStillHere)
      else if (row.kind === 'start') revealNamed(page, START_BUTTON_NAME, isStillHere)
      else if (row.kind === 'words') revealNamed(page, FIRST_LINE_NAME, isStillHere)
      else if (row.kind === 'listed') openNamed(page, listedRowName(row.id), isStillHere)
      else showWords()
    }
  }

  /** Show the step at `place` of what `link` has just opened. */
  private _revealStep({ action, target }: CheckupLink, place: ActionPlace, then: () => void): void {
    const { castView, objectsView } = this._library_view
    switch (action) {
      case 'win.focus-placement':
        this._scene_editor_view.revealAction(place, then)
        return
      case 'win.open-character':
        castView.revealAction(place, then)
        return
      case 'win.open-object':
        objectsView.revealAction(place, then)
        return
      case 'win.edit-routine':
        this._game_view.showRoutineAction(String(target), place, then)
        return
      case 'win.edit-item':
        this._game_view.revealItemAction(place, then)
    }
  }

  private _pageOf(view: ViewName | null): Gtk.Widget | null {
    switch (view) {
      case 'map':
        return this._scene_editor_view
      case 'library':
        return this._library_view
      case 'game':
        return this._game_view
      default:
        return null
    }
  }

  /**
   * `win.focus-placement(mapId, placementId)` — land on one thing on one map:
   * chosen, marked, its page open, and nothing in the hand that would paint with
   * the next tap (REDESIGN.md § 3.4). Only once the map is up, also for the one
   * on screen: a selection is state of the ACTIVE SCENE, and one written while
   * that scene is still loading goes with it.
   */
  private _focusPlacement(mapId: string, placementId: string, then: () => void = () => {}): void {
    this._scenes.open(mapId, () => {
      if (this._scenes.currentSceneId !== mapId || this._router.currentView !== 'map') return
      this._actions?.tool.change_state(GLib.Variant.new_string('select'))
      this._scene_editor_view.arriveAt(placementId)
      then()
    })
  }

  /** The first screen's list: what was opened last, and the way to all the others. */
  private _showGames(): void {
    this._welcome_view.setRecentProjects(loadRecentProjects(), countAllGames(), this._shelf.deleted().length > 0)
  }

  private _presentDeletedGames(): void {
    const entries = this._shelf.deleted().map((game) => {
      const picture = new MapPreview()
      picture.set_size_request(48, 32)
      picture.add_css_class('engine-canvas')
      picture.valign = Gtk.Align.CENTER
      void picture.loadProject(game.path).catch(() => {})
      return {
        name: readGameFacts(game.path)?.name || _('Game without a name'),
        deletedAt: game.deletedAt,
        picture,
        bringBack: () => this._shelf.bringBack(game),
      }
    })
    presentDeleted(
      this,
      _('Deleted games'),
      entries,
      _('These games are in the bin of your computer until somebody empties it.'),
    )
  }

  private _pickGame(path: string): void {
    void this._session.pickGame(path, () => void this._projects.load(path))
  }

  /** The days on which a game was different. One is opened as a game of its own, never over this one. */
  private _presentEarlierDays(path: string, onLeft?: () => void): void {
    presentEarlierDays(this, {
      days: this._earlierDays.list(path),
      writeTo: (day, folder) => this._earlierDays.writeTo(path, day, folder),
      onOpen: (day) => {
        const copy = this._shelf.copyDay(path, day, dateOf(day))
        if (copy) void this._projects.load(copy)
        else onLeft?.()
      },
      onLeft,
    })
  }

  /** `win.open-recent-projects` — all games, from the first screen and the primary menu. */
  private _presentRecentProjects(): void {
    const dialog = new RecentProjectsDialog()
    dialog.setRecentProjects(loadAllGames())
    dialog.connect('recent-selected', (_d: RecentProjectsDialog, path: string) => {
      dialog.close()
      this._pickGame(path)
    })
    dialog.connect('new-game', () => {
      dialog.close()
      this.activateAction('win', 'create-project')
    })
    dialog.present(this)
  }

  /** Re-hydrate the lenses behind `view` before the router shows it. */
  private _prepareView(view: ViewName): void {
    if (view !== 'library') return
    void this._castCtl?.refresh()
    this._objectsCtl?.refresh()
  }

  /**
   * The deep links' landing: `win.mode('library')` plus the chip. Goes
   * through the router (rail highlight, engine teardown) exactly like a
   * rail click, then picks the page.
   */
  private _showLibrary(chip: LibraryChip): void {
    this._prepareView('library')
    this._router.setView('library')
    this._landOnChip(chip)
  }

  /** Show the page the Library opens on. It counts as used once somebody picks a page. */
  private _openLibraryPage(): void {
    const project = this._loadedProject
    const data = project?.resource.data
    if (!project || !data) return
    const last = loadLibraryPage(project.projectPath)
    this._isLibraryOpening = true
    this._library_view.chip = openingChip(last, data.entityLibrary ?? [], data.playerActorId, this._fullView)
    this._isLibraryOpening = false
  }

  /**
   * The one way onto a Library chip from outside the header: the
   * `win.library-chip` action and every deep link. A chip the current
   * tier does not show (Graphics in Simple view) counts as a wall hit —
   * the link flips to Full view first, with the same toast-and-Undo as
   * the other reveals, and then lands. Dropping the link instead would
   * be a deep link that silently does nothing, which is the worse of
   * the two: `win.open-appearance` from tooling, `win.new-spriteset`
   * from the MCP bridge and `set_view library graphics` all arrive
   * here without a person who could read a refusal.
   */
  private _landOnChip(chip: LibraryChip): void {
    if (!isChipInTier(chip, this._fullView)) this._revealFullView()
    this._library_view.chip = chip
  }

  /**
   * `win.select-tileset(s)` — paint from another of the active scene's
   * tilesets, as picked by a Brush-page chip. The window hands over the
   * sheets of the map because they hang off the project, which the scene
   * view deliberately does not hold.
   */
  private _selectTileset(spriteSetId: string): void {
    const project = this._loadedProject
    const sceneId = this._scenes.currentSceneId
    if (!project || !sceneId) return
    const references = project.resource.maps.get(sceneId)?.mapData?.spriteSets
    void this._scene_editor_view.loadTileset(project, spriteSetId, references)
  }

  /** `win.add-tiles` — what else the open map could be painted with. */
  private _presentMoreTiles(): void {
    const project = this._loadedProject
    const mapId = this._scenes.currentSceneId
    if (!project || !mapId) return
    void presentMoreTilesDialog(this, project, mapId, this._projectStore.sheetsOfMap(mapId), {
      sheet: (id) => this.activateAction('win', 'add-tileset', id),
      takeOff: (id) => this._takeSheetOffMap(mapId, id),
      onMap: () => this._projectStore.sheetsOfMap(mapId),
      showTiles: (id) => this._scene_editor_view.showTilesOf(id),
      pack: (id) => this.activateAction('win', 'add-starter-pack', id),
      import: () => this._importForMap(),
      draw: () => this._drawForMap(),
    })
  }

  /** Answers whether it is off now. */
  private _takeSheetOffMap(mapId: string, spriteSetId: string): boolean {
    const name = this._projectStore.sheetsOfMap(mapId).find(({ id }) => id === spriteSetId)?.name
    const offer = this._projectStore.takeSheetOffMap(mapId, spriteSetId)
    // Translators: %s is the name of a sheet of tiles that was just taken off the open map.
    if (offer)
      this._toasts.showUndoToast(
        _('“%s” is off this map').replace('%s', () => name ?? spriteSetId),
        offer,
      )
    return offer !== null || !this._projectStore.isSheetOnMap(mapId, spriteSetId)
  }

  /** Import a picture to paint this map with: it is on the map and in the hand at once. */
  private _importForMap(): void {
    presentSpriteSetImport(this, 'tileset', (result) => {
      void this._projectStore.importSpriteSet(result, { isShown: true }).then((sheet) => {
        if (sheet) return this._paintWithSheet(sheet.id)
      })
    })
  }

  /** Draw a picture to paint this map with: it is on the map and in the hand at once. */
  private _drawForMap(): void {
    const mapId = this._scenes.currentSceneId
    void drawToPaint(this._projectStore, this, (place) => {
      if (mapId !== this._scenes.currentSceneId) return
      void this._paintWithSheet(place.spriteSetId).then(() => this._scene_editor_view.holdPicture(place))
    })
  }

  /**
   * `win.add-tileset(id)` — put a sheet of the game on the open map, if it is
   * not there yet, and paint with it.
   */
  private async _paintWithSheet(spriteSetId: string): Promise<void> {
    const project = this._loadedProject
    const mapId = this._scenes.currentSceneId
    if (!project || !mapId) return
    const offer = this._projectStore.putSheetOnMap(mapId, spriteSetId)
    if (!this._projectStore.isSheetOnMap(mapId, spriteSetId)) {
      this._toasts.showToast(_('These pictures cannot be opened'))
      return
    }
    await this._scene_editor_view.showAddedTileset(project, mapId, spriteSetId)
    if (!offer) return
    const name = spriteSetLabel(spriteSetId, project.resource.spriteSets.get(spriteSetId)?.data)
    // Translators: %s is the name of a sheet of tiles that was just put on the open map.
    const words = _('“%s” is on this map now')
    this._toasts.showUndoToast(
      words.replace('%s', () => name),
      offer,
    )
  }

  /**
   * `win.add-starter-pack(id)` — put a starter pack on the open scene's
   * map and paint with it. The store does the copy, the credit and the
   * map reference (each idempotent); this shows the spinner and re-points
   * the Brush page afterwards.
   */
  private async _addStarterPack(packId: string): Promise<void> {
    const project = this._loadedProject
    const sceneId = this._scenes.currentSceneId
    const entry = loadStarterPacks().find((e) => e.pack.id === packId)
    if (!project || !entry) return
    // No open map (the Graphics empty state), or nothing to paint with: the
    // pack joins the project only, and the Graphics view lights it up.
    if (!sceneId || entry.pack.figure) {
      this._library_view.tilesView.setStarterPackBusy(packId)
      try {
        const added = await this._projectStore.addStarterPack(entry.pack, entry.descriptorPath, null)
        if (added && entry.pack.figure) this._library_view.tilesView.focusAppearance(added.spriteSetId)
        else if (added) this._library_view.tilesView.focusTileset(added.spriteSetId)
      } finally {
        this._library_view.tilesView.setStarterPackBusy(null)
      }
      return
    }
    this._scene_editor_view.setStarterPackBusy(packId)
    try {
      const added = await this._projectStore.addStarterPack(entry.pack, entry.descriptorPath, sceneId)
      if (added) await this._scene_editor_view.showAddedTileset(project, sceneId, added.spriteSetId)
    } finally {
      this._scene_editor_view.setStarterPackBusy(null)
    }
  }

  /**
   * `win.new-layer(plane)` — append a fresh empty layer to the active
   * scene's map through the engine's undoable + collab-synced
   * `AddLayerCommand`. The command's `LAYER_LIST_CHANGED` re-reads the
   * Layers page; this only selects the new layer.
   *
   * A named plane comes from a section's own "Add a layer" row; the
   * empty string is Simple view's single row, which has no section to
   * name and so adds where the user is painting — the active layer's
   * plane.
   */
  private _layerDraft(
    layers: readonly LayerData[],
    plane: LayerPlane | undefined,
    nameFor = (number: string) => _('Layer %s').replace('%s', () => number),
  ): LayerData {
    return nextLayerDraft(layers, plane, nameFor, this._engineCtl.engine?.usedLayerIds(), this._projectStore.idMark())
  }

  private _createLayer(plane: string): void {
    const sceneId = this._scenes.currentSceneId
    if (!sceneId) return
    const layers = this._loadedProject?.resource.maps.get(sceneId)?.mapData?.layers
    if (!layers) return
    const activeId = this._scene_editor_view.activeLayerId
    const active = activeId ? layers.find((l) => l.id === activeId) : undefined
    const engine = this._engineCtl.engine
    const layer = this._layerDraft(layers, isLayerPlane(plane) ? plane : active?.plane)
    if (!engine?.addLayer(layer)) return
    this._scene_editor_view.selectLayer(layer.id)
    this._toasts.showToast(_('Added “%s”').replace('%s', () => layer.name))
  }

  /**
   * Push the window-owned stateful editor state into the current engine —
   * called after every `ensureForMap` so a recreated engine starts from
   * the user's actual state instead of the engine defaults. The push list
   * lives in `engine-state-sync.ts` (spec-guarded); this only adapts the
   * GAction states + the AssistantStateService snapshot into the sync call.
   */
  private _syncEngineUiState(): void {
    const widget = this._engineCtl.engine
    const ex = widget?.excalibur
    const actions = this._actions
    if (!widget || !ex || !actions) return
    syncEngineState(widget, ex, {
      tool: stringState(actions.tool) as EditorTool | null,
      objectBrush: this._scene_editor_view.armedObjectBrush,
      objectsVisible: booleanState(actions.objects, true),
      showGrid: booleanState(actions.grid, false),
      dimInactiveLayers: booleanState(actions.transparency, false),
      showWalls: booleanState(actions.walls, false),
      assistant: this._assistantState.snapshot(),
      followAssistant: this.followedPeerId === ASSISTANT_PEER_ID,
    })
  }

  /** mDNS pings every couple of seconds — only browse on the welcome page. */
  private _refreshSessionBrowsing(): void {
    this._showKeptPlace()
    if (this._isUp) void this._playOn.offer()
    this._session.setBrowsing(this._router.currentView === 'welcome')
  }

  /** What is in the hand on the map may just have gone; who took it is known only in this moment. */
  private _emptyHand(): void {
    const [project, mapId] = [this._loadedProject, this._scenes.currentSceneId]
    const gone = project && mapId ? this._scene_editor_view.dropWhatIsGone(project, mapId) : null
    const who = this._session.connectedCollab()?.authorName
    // Of a sheet that was deleted the store tells by itself.
    if (!gone || gone.isDeleted || !who || this._router.currentView !== 'map') return
    // Translators: first a friend, then what somebody was painting with here.
    const sentence = gone.kind === 'sheet' ? _('%s took the tiles “%s” off this map.') : _('%s removed “%s”.')
    this._toasts.showFriendsDeed(this._ofFriend(sentence, gone.name))
  }

  /** Only who has a sheet in the hand misses it when the friend deletes it. */
  private _isPaintingWith(spriteSetId: string): boolean {
    return this._router.currentView === 'map' && this._scene_editor_view.sheetInHand === spriteSetId
  }

  /** Say what the store could not do, with the way to set it right. */
  private _showStoreNotice(notice: ProjectStoreNotice): void {
    if (notice.kind === 'sheet-deleted' && !this._isPaintingWith(notice.spriteSetId)) return
    if (notice.kind === 'removed-under') {
      this._toasts.sayGone(notice.name, notice.words, true)
      return
    }
    const text = this._noticeText(notice)
    if (notice.kind === 'entity-save-failed') {
      this._toasts.showNotice(text, { label: _('Open'), press: () => this._openEntity(notice.entityId) })
    } else if (notice.kind === 'project-save-failed') {
      this._toasts.showNotice(text, { label: _('Save'), press: () => this._saveAgain() })
    } else if (notice.kind === 'sprite-set-imported' && notice.tilesetId) {
      const id = notice.tilesetId
      const paint = () => void this._paintWithSheet(id)
      this._toasts.showNotice(text, {
        label: _('Paint with it'),
        press: () => this._goToMapWith(id, { arm: paint, armOnOpened: paint }),
      })
    } else if (notice.kind === 'sheet-deleted') {
      this._toasts.showFriendsDeed(text)
    } else if (['files-left-out', 'tiles-kept', 'sheet-kept', 'sheet-back'].includes(notice.kind)) {
      this._toasts.showNotice(text)
    } else if (notice.kind === 'overruled') {
      const { words, takeMine } = notice
      if (takeMine) this._showWrittenOver(this._writtenOverText(notice.theirs), takeMine)
      else if (words) this._toasts.showLostWords(text, words)
      else this._toasts.showNotice(text)
    } else this._toasts.showToast(text)
  }

  /** Not where the cursor still is in that field: the field says it itself, in a moment. */
  private _showWrittenOver(text: string, takeMine: () => void): void {
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      const isSaid = projectFieldAt(this.get_focus())?.isTelling
      if (!isSaid) this._toasts.showNotice(text, { label: _('Take mine'), press: takeMine }, 12)
      return GLib.SOURCE_REMOVE
    })
  }

  private _saveAgain(): void {
    this._projectStore.saveAgain()
    if (this._projectStore.unsaved) this._showStoreNotice(this._projectStore.unsaved)
  }

  private _openEntity(id: string): void {
    const entity = this._projectStore.entities().find((e) => e.id === id)
    if (entity) this.activateAction('win', isCharacterEntity(entity) ? 'open-character' : 'open-object', id)
  }

  private _mapNotSaved(mapId: string): string {
    const name = this._loadedProject?.resource.maps.get(mapId)?.mapData?.name || mapId
    return _('The map “%s” could not be saved. Is its folder still there?').replace('%s', () => name)
  }

  /** Translate a {@link ProjectStoreNotice} into its user-facing toast text. */
  private _noticeText(notice: Exclude<ProjectStoreNotice, { kind: 'removed-under' }>): string {
    switch (notice.kind) {
      case 'image-copy-failed':
        return _('Could not copy the image into the project')
      case 'files-left-out':
        return notice.names.length === 1
          ? _('“%s” did not come along. It is too large or broken.').replace('%s', () => notice.names[0])
          : ngettext(
              '%d file did not come along. It is too large or broken.',
              '%d files did not come along. They are too large or broken.',
              notice.names.length,
            ).replace('%d', String(notice.names.length))
      case 'tiles-kept':
        return notice.isAll
          ? _('This is different now. Nothing was undone.')
          : ngettext(
              '%d tile stays. Somebody changed it since.',
              '%d tiles stay. Somebody changed them since.',
              notice.count,
            ).replace('%d', String(notice.count))
      case 'overruled':
        return this._overruledText(notice)
      case 'sound-copy-failed':
        return _('Could not copy the sound into the project')
      case 'sprite-set-save-failed':
        return _('Could not save the pictures')
      case 'project-save-failed':
        return _('The game could not be saved. Is its folder still there?')
      case 'entity-save-failed':
        return _('“%s” could not be saved. Everything else is safe.').replace('%s', () => notice.name)
      case 'map-save-failed':
        return _('Could not save the map')
      case 'sheet-deleted':
        // Translators: first the name of the other person, then of a picture with tiles that was in the hand here.
        return this._ofFriend(_('%s deleted the tiles “%s”.'), notice.name)
      case 'sheet-kept':
        // Translators: first the name of the other person, then of a picture both have in their game.
        return this._ofFriend(_('%s deleted “%s”. It stays, because it is still in use.'), notice.name)
      case 'sheet-back':
        // Translators: first the name of the other person, then of a picture that was deleted here.
        return this._ofFriend(_('%s is using “%s”, so it is back.'), notice.name)
      case 'sprite-set-imported':
        return _('Imported the pictures “%s”').replace('%s', () => notice.name)
    }
  }

  private _sayStep(direction: 'undo' | 'redo', step: HistoryStep): void {
    const gone = step.changed ? this._projectStore.deletionSteps.of(step.command) : null
    if (gone) {
      this._scene_editor_view.refreshSelectedPlacement()
      this._scene_editor_view.sayStep(direction === 'undo' ? backWords(gone) : deletedWords(gone))
      return
    }
    const mapId = this._scenes.currentSceneId
    const collab = this._session.connectedCollab()
    const who = (mapId && collab?.whoChanged(mapId, step.command.payload)) || null
    this._scene_editor_view.showHistoryStep(direction, step, this._keptText(step.kept), who)
  }

  /** Why an undo or redo did nothing; empty when it did what it should. */
  private _keptText(work: FriendsWork | undefined): string {
    if (!work) return ''
    const who = this._session.connectedCollab()?.peerName ?? _('somebody')
    return keptSentence(work).replace('%s', () => who)
  }

  private _overruledText({ words, theirs }: { words: string; theirs: string }): string {
    const who = this._session.connectedCollab()?.peerName ?? _('Somebody')
    const sentence = !words
      ? // Translators: two people changed one thing at once; %s is the other person, whose choice stays.
        _('%s changed the same thing at the same moment. That choice counts now.')
      : theirs
        ? // Translators: two people wrote in one field at once; first the other person, then what is in the field.
          _('%s wrote here at the same moment. Now it says “%s”.')
        : // Translators: two people wrote in one field at once; %s is the other person, who emptied it.
          _('%s emptied this at the same moment.')
    const parts = [who, startOf(theirs)]
    return sentence.replace(/%s/g, () => parts.shift() ?? '')
  }

  /** The friend saw the words and wrote others: not in the same moment. */
  private _writtenOverText(theirs: string): string {
    const parts = [this._session.connectedCollab()?.peerName ?? _('Somebody'), startOf(theirs)]
    const sentence = theirs
      ? // Translators: the other person replaced words written here; first their name, then what is there now.
        _('%s wrote over it. Now it says “%s”.')
      : // Translators: the other person emptied a field with words written here; %s is their name.
        _('%s emptied it.')
    return sentence.replace(/%s/g, () => parts.shift() ?? '')
  }

  private _applyConnectionIndicator(indicator: ConnectionIndicator, who: string | null): void {
    this._connection_chip.set_visible(indicator !== 'none')
    if (indicator === 'connecting') this._connection_label.set_label(_('Connecting…'))
    else if (indicator === 'reconnecting') {
      // Translators: one of several friends does not answer for a moment; %s is their name.
      const waiting = who === null ? _('Reconnecting…') : _('Waiting for %s…').replace('%s', () => who)
      this._connection_label.set_label(waiting)
    }
  }

  /** {@link PartRemovalHost}: a line, an action or a whole ability was taken out in the Library. */
  reportPartRemoved(message: string, offer: UndoOffer, entityId: string): void {
    this._toasts.showStroke(message, offer, entityId)
  }

  /** {@link TilesHost}: a sheet or a map is gone. */
  reportDeleted(name: string, offer: UndoOffer): void {
    this._toasts.showDeleted(
      _('Deleted “%s”').replace('%s', () => name),
      offer,
    )
  }

  /** {@link TilesHost}: somebody said what some tiles are. */
  reportNamed(count: number, offer: UndoOffer): void {
    this._toasts.showUndoToast(
      ngettext('Changed the words of %d tile', 'Changed the words of %d tiles', count).replace('%d', String(count)),
      offer,
    )
  }

  /** {@link TilesHost}: one walks over some tiles now, or no longer. */
  reportBridges(count: number, on: boolean, offer: UndoOffer): void {
    const message = on
      ? ngettext('%d tile is a bridge now', '%d tiles are bridges now', count)
      : ngettext('%d tile is no bridge any more', '%d tiles are no bridges any more', count)
    this._toasts.showStroke(message.replace('%d', String(count)), offer)
  }

  /** {@link TilesHost}: some tiles are walls now, or no longer. */
  reportWalls(count: number, now: WallKind, offer: UndoOffer): void {
    const message = {
      wall: () => ngettext('%d tile is a wall now', '%d tiles are walls now', count),
      // Translators: a part of each tile stops the hero, the rest is free.
      part: () => ngettext('%d tile is partly a wall now', '%d tiles are partly walls now', count),
      free: () => ngettext('%d tile is free to walk on now', '%d tiles are free to walk on now', count),
    }[now]()
    this._toasts.showStroke(message.replace('%d', String(count)), offer)
  }

  /** {@link TilesHost}: tiles became one picture, or single ones again. */
  reportPiece(did: PieceEdit['did'], offer: UndoOffer): void {
    const words = {
      made: _('This is one picture now'),
      moved: _('Changed what is above the hero'),
      apart: _('These are single tiles again'),
    }
    this._toasts.showUndoToast(words[did], offer)
  }

  /** {@link TilesHost}: somebody draws on a tile. */
  drawOn(place: PicturePlace | PiecePlace): void {
    void drawOn(this._projectStore, this._library_view, place)
  }

  /** Only for a picture one can draw on: a menu with nothing to choose is none. */
  private _openGroundMenu({ layerId, coords, spriteSetId, spriteId, screenPos }: AskedGround): void {
    const { data, path } = this._projectStore.resource?.spriteSets.get(spriteSetId) ?? {}
    if (!data || !path || !canDrawOn(data)) return
    const menu = new Gio.Menu()
    const offer = (words: string, isAlone: boolean) => {
      const entry = Gio.MenuItem.new(words, null)
      const target = new GLib.Variant('(siisib)', [layerId, coords.x, coords.y, spriteSetId, spriteId, isAlone])
      entry.set_action_and_target_value('win.draw-on-tile', target)
      menu.append_item(entry)
    }
    offer(_('Draw on this picture'), false)
    // Translators: in the menu of a tile that is a part of a larger picture, below "Draw on this picture".
    if (wholePicture({ data, path }, { spriteSetId, spriteId })) offer(_('Draw on just this tile'), true)
    this._scene_editor_view.showGroundMenu(screenPos.x, screenPos.y, menu)
  }

  /** The engine gives back the view of the map a run began on; from another one this leads back. */
  private readonly _runReturn = new RunReturn({
    view: () => this._router.currentView,
    playing: () => this._isTestRunOn(),
    shownMapId: () => this._engineCtl.engine?.currentMapId ?? null,
    hasMap: (mapId) => !!this._scenes.getScene(mapId),
    setCurrentMap: (mapId) => {
      this._scenes.currentSceneId = mapId
    },
    openMap: (mapId, ready) => this._scenes.open(mapId, ready),
    selection: () => this._engineCtl.engine?.getSelectedPlacements() ?? [],
    select: (ids) => this._engineCtl.engine?.setSelectedPlacements(ids),
    // Opened anew for the tool in the hand and the place it was left at.
    stay: (mapId) => this._scenes.open(mapId),
  })

  private readonly _find = new FindController({
    window: this,
    store: this._projectStore,
    origin: () => {
      const { view, id } = this._localPlace() ?? {}
      if (!view) return null
      const section = this._game_view.section as GameSection
      return { view, id, selection: this._selection(), chip: this._library_view.chip, section }
    },
    selection: () => this._selection(),
    mapOrder: () => this._places.ordered(this._scenes.scenes).map(({ id }) => id),
    activate: (link) => this.goTo(link),
    goBack: (origin) => this._goBackTo(origin),
    offerBack: ({ id }) => {
      if (!id || this._library_view.inspectorCollapsed) return null
      const words = _('You were on “%s”.').replace('%s', () => this._mapNameOf(id))
      return this._toasts.offer(words, _('Back'), () => void this._find.goBack(), 0)
    },
  })

  private _selection(): string[] {
    return this._router.currentView === 'map' ? (this._engineCtl.engine?.getSelectedPlacements() ?? []) : []
  }

  /** The page somebody searched on, as they left it. */
  private _goBackTo({ view, id, selection, chip, section }: FindOrigin): void {
    if (view === 'map' && id && this._scenes.getScene(id)) {
      this._scenes.open(id, () => {
        if (selection.length > 0 && this._scenes.currentSceneId === id) {
          this._engineCtl.engine?.setSelectedPlacements([...selection])
        }
      })
    } else if (view === 'library') {
      this._showLibrary(chip)
      if (id && chip !== 'graphics') this._openEntity(id)
    } else if (view === 'game') {
      this._router.setView('game')
      this._game_view.openSection(section)
    } else this._router.setView('world')
  }

  private readonly _nameAsker = new NameAsker()
  private readonly _gameName = new GameNameQuestion({
    // Read late: the constructor sets `_coachMarks` after this.
    isSeen: (id) => this._coachMarks.isSeen(id),
    markSeen: (id) => this._coachMarks.markSeen(id),
    game: () => {
      const data = this._projectStore.data
      return data ? { id: data.id, name: data.name } : null
    },
    newName: () => _('New game'),
    offer: () => {
      const words = _('Your game has no name of its own yet.')
      this._toasts.offer(words, _('Name it…'), () => void this._nameGame(), 10)
    },
  })
  private readonly _runKeeper = new RunKeeper(
    new RunFilesOnDisk(),
    new RunNamesOnBus(APPLICATION_ID),
    gameAt,
    newRunId,
    undefined,
    () => this._testRun.whoIsHere,
  )
  private readonly _testRun = new TestRun(
    () => this._engineCtl.engine,
    (text) => this._runKeeper.saved(text),
  )
  private readonly _awake = new StayAwake(() => this)
  private readonly _playedGames = new PlayedGames()
  private _placeTimer: ReturnType<typeof setTimeout> | null = null
  /** As the actions of a run do it, from another beginning. */
  private _beginRun: (start: () => Promise<boolean>) => Promise<boolean> = async () => false
  private _tidyTimer: ReturnType<typeof setInterval> | null = null
  /** Its first page is on the screen, with whatever was to be opened over it. */
  private _isUp = false
  private readonly _playOn = new PlayOn(
    {
      isAtStart: () => this._router.currentView === 'welcome' && !this.get_visible_dialog(),
      ask: (run) => askToPlayOn(this, run),
      load: (path) => this._projects.load(path),
      reachMap: () => this._playFromStart.reachMap(),
      begin: ({ save, company }) => this._beginRun(() => this._testRun.goOn(save, company)),
      goOn: (run) => void this._runDoor.goOn(run),
      sayItFailed: () =>
        this._toasts.showToast(_('That did not work. You can try it again the next time you open the app.')),
    },
    this._runKeeper,
  )
  private readonly _guest = new RunGuest(
    {
      displayName: () => this._collabIdentity.displayName,
      open: (projectFile) => this._guest_view.openGame(this._newEngine(), projectFile),
      show: (stage, who) => this._guest_view.showStage(stage, who),
      keepAwake: (isNeeded) => this._awake.set(isNeeded),
    },
    this._playedGames,
    new KeptPlaceFile(),
  )

  /** The open game goes first, as for any other: there is one canvas at a time. */
  private async _playAlong(target: RunTarget): Promise<boolean> {
    if (this._loadedProject) await this._projects.close()
    if (this._loadedProject) return false
    this._router.setView('guest')
    this._guest.go(target)
    return true
  }

  /** The page says so when it is too late meanwhile. */
  private async _goBackToRun(): Promise<void> {
    const { place } = this._guest
    if (!place) return this._showKeptPlace()
    if (this._loadedProject) await this._projects.close()
    if (this._loadedProject) return
    this._router.setView('guest')
    this._guest.goBack(this._session.runOf(place))
  }

  /** The way back for as long as the others wait, and then that they do not any more, until the page is left. */
  private _showKeptPlace(): void {
    if (this._placeTimer) clearTimeout(this._placeTimer)
    this._placeTimer = null
    if (this._router.currentView !== 'welcome') return
    this._welcome_view.setKeptRun(this._guest.lookForPlace())
    const { place } = this._guest
    if (place) this._placeTimer = setTimeout(() => this._showKeptPlace(), placeEnds(place) - Date.now() + 1)
  }

  private async _stopPlayingAlong(): Promise<void> {
    const told = this._guest.stop()
    this._showGames()
    this._router.setView('welcome')
    await told
  }

  /** Says on the network that a game is played here. Building has one of its own. */
  private readonly _playedNearby = new LanSessionBackend()

  private readonly _runDoor = new RunDoor(
    {
      engine: () => this._engineCtl.engine?.excalibur ?? null,
      project: () => this._projectStore.resource,
      sourceOf,
      gameForBrowsers,
      gameName: () => (this._loadedProject ? gameName(this._loadedProject) : ''),
      displayName: () => this._collabIdentity.displayName,
      askName: () => this._nameAsker.ask(this, this._collabIdentity),
      isVisibleNearby: () => this._collabIdentity.visibleNearby,
      keepAwake: (isNeeded) => this._awake.set(isNeeded),
      waiting: (players) => {
        const friends = players.map(({ name }) => ({
          name: name ?? '',
          color: colourForPeer(name ?? ''),
          words: waitsWords(name),
        }))
        for (const view of this._rosterViews()) view.setWaiting(friends)
        if (friends.length === 0) this._toasts.sayWhoWaits(null)
        this._session.refreshTogether()
      },
      cannotCome: (name) => this._toasts.showRunToast(cannotComeWords(name), (words) => this._toasts.showNotice(words)),
      shutWords: doorShutSentence,
      keeper: this._runKeeper,
    },
    new BrowserDoor({ readPage: () => readPage(APP_FILES.guestPage) }),
    (run) => homeDoor(this._playedNearby, run),
  )

  /** Once, when a run ends. From then on it is only their faces at the top. */
  private _sayWhoWaits(): void {
    const { waiting } = this._runDoor
    if (waiting.length > 0) this._toasts.sayWhoWaits(theyWaitWords(waiting.map(({ name }) => name)))
  }

  private readonly _bridgeNotice = new BridgeNotice({
    store: this._projectStore,
    starterOf,
    say: (isBridge) =>
      this._toasts.showRunToast(oldBridgeToastText(isBridge), (words) =>
        // It is said once in a run, to somebody who has both hands on the game.
        this._toasts.offer(words, _('Fix'), () => this._openOldBridges(), 10),
      ),
  })

  /** The run that is on has the change at once: its walls follow the sheet. */
  private _openOldBridges(): void {
    const offer = mendOldBridges(this._projectStore, starterOf)
    if (offer) this.reportBridgesOpen(offer)
  }

  private _offerToWalkOn({ spriteSetId, tileIds }: GroundOnWater): void {
    const words = _('Water under it stops your hero. Should it be a bridge?')
    const press = () => {
      const offer = this._projectStore.sheets.setTileBridges(spriteSetId, tileIds, true)
      if (offer) this._toasts.showWrappingUndoToast(_('Now your hero can walk over it.'), offer)
    }
    // A short button, so that the question keeps the room on a phone.
    this._toasts.showNotice(words, { label: _('Yes'), press }, 24)
  }

  /** The eraser takes tiles only. Whoever rubs over a thing gets it deleted with one more tap. */
  private _offerToDelete(placementId: string): void {
    const name = this._scene_editor_view.placementName(placementId)
    if (name === null) return
    const words = _('The eraser leaves “%s” there.').replace('%s', () => name)
    this._toasts.about(
      Matter.NotErased,
      () => this._toasts.offer(words, _('Delete'), () => this._scene_editor_view.deletePlacement(placementId)),
      { isOver: () => this._scene_editor_view.placementName(placementId) === null },
    )
  }

  private async _nameGame(): Promise<void> {
    const store = this._projectStore
    const { data } = store
    if (!data) return
    const heading = _('What is your game called?')
    const name = await promptRename(this, { heading, current: data.name, confirmLabel: _('Name it') })
    if (name && store.data === data && store.renameProject(name)) {
      this.gameRenamed()
      this._gameCtl?.refresh()
    }
  }

  /** {@link RenameHost} — for a player it is one thing, so its other names are offered the new one. */
  reportRenamed(renamed: Renamed): void {
    this._toasts.settle(Matter.SameName)
    const store = this._projectStore
    const others = othersCalled(store, renamed)
    if (others.length === 0) {
      this._tellOldName(renamed)
      return
    }
    const rename = () => {
      // A friend may have renamed one of them meanwhile.
      const offer = takeAlong(store, renamed, othersCalled(store, renamed))
      if (!offer) return
      const isSaid = textsWithOldName(store, renamed) > 0
      this._toasts.showUndoToast(isSaid ? _('Renamed there too') : _('It has the new name everywhere'), offer)
      this._tellOldName(renamed)
    }
    this._toasts.about(
      Matter.SameName,
      () => this._toasts.offer(stillCalled(others, renamed.before), _('Rename there too'), rename),
      // Whoever was renamed may be gone, or have the old name again.
      { isOver: () => !isWorthTaking(store, renamed) },
    )
  }

  /** Words are never changed by themselves: “Rose” may be the flower. */
  private _tellOldName(renamed: Renamed): void {
    const store = this._projectStore
    const count = textsWithOldName(store, renamed)
    if (count === 0) return
    // Translators: after somebody got a new name; %s is the old one. A text is what one person or sign says at once.
    const words = ngettext('%d text still says “%s”', '%d texts still say “%s”', count)
    this._toasts.about(
      Matter.SameName,
      () =>
        this._toasts.offer(
          words.replace('%d', String(count)).replace('%s', () => renamed.before),
          _('Show me'),
          () => this._find.present(renamed.before),
          10,
        ),
      { isOver: () => textsWithOldName(store, renamed) === 0 },
    )
  }

  /** What to do with the thing in the hand is said together with something else, not one after the other. */
  private _isPutItThereSaid = false

  private _placeOnMap(defId: string): void {
    this._goToMapWith(defId, {
      arm: (id) => this.activateAction('win', 'set-object-brush', id),
      armOnOpened: (id, mapId) => {
        this._armInSilence(id)
        const words = forInput(this, {
          // Translators: %s is the name of the map that was just opened to put a thing on.
          mouse: _('This is “%s”. Click where it should go.'),
          finger: _('This is “%s”. Tap where it should go.'),
        })
        const sentence = words.replace('%s', () => this._mapNameOf(mapId))
        this._toasts.about(Matter.ThingInHand, () => this._toasts.showToast(sentence))
      },
      chooseMap: (mapIds, onChosen) => {
        const maps = mapIds.map((id) => ({ id, name: this._mapNameOf(id) }))
        const projectResource = this._projectStore.resource
        const options = { title: _('On which map?'), maps, projectResource, currentMapId: mapIds[0] }
        presentMapDialog(this, options, onChosen)
      },
    })
  }

  private _goToMapWith(id: string, take: Pick<PlaceOnMapContext, 'arm' | 'armOnOpened' | 'chooseMap'>): void {
    placeOnMap(
      {
        currentMapId: () => this._scenes.currentSceneId,
        maps: () =>
          this._places
            .ordered(this._scenes.scenes)
            .map(({ id }) => ({ id, wasOpened: this._places.remembered(id) !== null })),
        startMapId: () => this._projectStore.startMapId(),
        openMap: (mapId, ready) => this._scenes.open(mapId, ready),
        ...take,
        reportNoMap: () => this._toasts.showToast(_('Make a map first')),
      },
      id,
    )
  }

  private _takeReadyMade(id: string): void {
    const doorOf = (sheet: SpriteSetData) => doorForHouse(this._projectStore, sheet, _)
    if (!this._scene_editor_view.takeReadyMade(id, doorOf)) return
    this._paintWithPicked()
    this._sayTapTheMap()
  }

  private _armInSilence(defId: string): void {
    this._isPutItThereSaid = true
    this.activateAction('win', 'set-object-brush', defId)
    this._isPutItThereSaid = false
  }

  private _tapTheMap(): string {
    return forInput(this, {
      mouse: _('Click the map to put it there.'),
      finger: _('Tap the map to put it there.'),
    })
  }

  private _sayTapTheMap(): void {
    // It goes with the tap; somebody who looks for the place first can still read it.
    this._toasts.askForMap(() =>
      this._toasts.about(Matter.ThingInHand, () => this._toasts.showNotice(this._tapTheMap())),
    )
  }

  private _paintWithPicked(): void {
    this._actions?.tool.change_state(GLib.Variant.new_string('pencil'))
    // The pick happens under the finger, nowhere near the badge; the
    // pop is the only thing that says where the tile went.
    this._scene_editor_view.popBrushBadge()
  }

  /** The map and the words said of a piece last, so ten houses in a row do not say them ten times. */
  private _saidOfPiece = ''

  private _sayHowLaid(mapId: string, words: string | null, always: boolean): void {
    const said = `${mapId} ${words}`
    if (words && (always || said !== this._saidOfPiece)) this._toasts.showToast(words)
    this._saidOfPiece = said
  }

  /**
   * An Undo toast for the newest step of the open map. The undo stack only
   * goes back from its end, so the toast is gone with the next step.
   */
  private _offerStepBack(message: string): void {
    const newest = () => this._engineCtl.engine?.excalibur?.nextStep('undo') ?? null
    const step = newest()
    if (!step) return
    const offer: UndoOffer = {
      undo: () => {
        // A finger may be drawing meanwhile, and that would be the newest step.
        this._engineCtl.engine?.excalibur?.finishStroke()
        if (newest() === step) this.activateAction('win', 'undo')
      },
      left: newest,
    }
    this._toasts.showUndoToast(message, offer)
  }

  /** {@link ManyChangedHost} */
  reportManyChanged(message: string, offer: UndoOffer): void {
    this._toasts.showDeleted(message, offer)
  }

  /**
   * The way out of a house that was deleted leads onto the grass where it stood,
   * around every gate. Said now: later nobody can tell it from a way out that is
   * meant to lead there. `false` when the thing just deleted has left none.
   */
  private _offerDoorLeftBehind(message: string): boolean {
    const engine = this._engineCtl.engine?.excalibur
    const mapId = this._scenes.currentSceneId
    const step = engine?.nextStep('undo') ?? null
    if (!engine || !mapId || !(step instanceof RemoveObjectCommand)) return false
    const gone = { mapId, placement: step.payload.placement }
    const store = this._projectStore
    const left = doorLeftBehind(gone, store.mapDatas(), store.data?.entityLibrary)
    if (!left) return false
    const isHere = left.mapId === mapId
    const more = isHere
      ? _('The other door still leads here.')
      : // Translators: said after a door was deleted; %s is the name of the map it led to.
        _('The way out of “%s” still leads here.').replace('%s', () => this._mapNameOf(left.mapId))
    const undo = () => {
      const taken = store.takeOffMap(left)
      if (!taken) return
      // One Undo brings both back.
      engine.joinNewestStep(left.mapId, taken)
      this._offerStepBack(_('Deleted both doors'))
    }
    const newest = () => engine.nextStep('undo')
    this._toasts.showUndoToast(`${message}. ${more}`, { undo, left: newest }, UndoLife.Toast, 15, _('Delete it too'))
    return true
  }

  /** {@link EntityDeleteHost} */
  confirmEntityDelete(names: readonly string[], uses: EntityUses, onConfirmed: () => void): void {
    confirmUsedThingDelete(this, names, uses, onConfirmed)
  }

  /**
   * {@link EntityDeleteHost} — characters or things left the library.
   * Undo re-upserts the snapshots the controller captured.
   */
  reportEntitiesDeleted(gone: readonly EntityDeletion[], offer: UndoOffer): void {
    const [{ id }] = gone.map(({ entity }) => entity)
    this._toasts.showDeleted(deletedWords(gone), {
      undo: () => {
        const isLibrary = this._router.currentView === 'library'
        const step = isLibrary ? null : this._engineCtl.engine?.excalibur?.nextStep('undo')
        if (step && this._projectStore.deletionSteps.of(step)?.some(({ entity }) => entity.id === id)) {
          // What the arrow would take back next; done that way, it is no new step.
          this.activateAction('win', 'undo')
          return
        }
        offer.undo()
        if (!isLibrary) this._toasts.showToast(backWords(gone))
        // Of several none is the one somebody was at.
        else if (gone.length === 1) this._openEntity(id)
      },
      left: () => offer.left(),
    })
  }

  private _useGameSystem(id: string): void {
    const system = BUILT_IN_GAME_SYSTEMS[id]
    const isOn = () => this._isSystemOn(id)
    if (!system || !this._projectStore.data || isOn()) return
    this._projectStore.setGameSystemEnabled(id, true)
    this._brought.bring(id)
    // At once, in the dialog of a scene too: later nobody knows which step it was.
    this.reportSystemTurnedOn(_(system.editor.label), {
      undo: () => this._projectStore.setGameSystemEnabled(id, false),
      left: isOn,
    })
  }

  /** An Undo may not fit any more, and a part of the game may have lost what needed it. */
  private _somethingChanged(): void {
    this._toasts.somethingChanged()
    this._brought.refresh()
  }

  /** What an action switched on goes again with it. */
  private readonly _brought = new BroughtSystems({
    isOn: (id) => this._isSystemOn(id),
    set: (id, on) => this._projectStore.setGameSystemEnabled(id, on),
    isUsed: (id) => {
      const { data } = this._projectStore
      const maps = this._projectStore.mapDatas()
      return (
        data !== null && gameSystemUses(BUILT_IN_GAME_SYSTEMS[id], { project: data, maps }, 'what-stops').length > 0
      )
    },
  })

  private _isSystemOn(id: string): boolean {
    return effectiveGameSystems(this._projectStore.data ?? {}).some((on) => on.id === id)
  }

  /** The first water of this person: what the hero can do in it, and the other way with one tap. */
  private _sayWhatWaterDoes(canSwim: boolean): void {
    if (!canSwim) {
      this._toasts.showNotice(_('Water stops your hero.'), {
        label: _('Change'),
        press: () => this._useGameSystem(SWIMMING),
      })
      return
    }
    this._toasts.showNotice(_('Your hero can swim in water.'), {
      label: _('Change'),
      press: () => {
        if (!this._isSystemOn(SWIMMING)) return
        this._projectStore.setGameSystemEnabled(SWIMMING, false)
        this._toasts.showToast(_('Water stops your hero now.'))
      },
    })
  }

  /** The map a new thing goes on at once; `null` where nobody can put one down now. */
  private _mapForNewThing(): string | null {
    return this._router.currentView === 'map' && !this._isTestRunOn() ? this._scenes.currentSceneId : null
  }

  private readonly _newThing = new NewThingInHand({
    openMap: () => this._mapForNewThing(),
    thingsKnown: () => this._scene_editor_view.refreshThings(),
    isThere: (id) => this._projectStore.findEntity(id) !== null,
    arm: (id) => {
      // Or the bar of the phone offers to edit and move the thing chosen before.
      this._engineCtl.engine?.setSelectedPlacements([])
      this._scene_editor_view.highlightPlacement(null)
      this._armInSilence(id)
    },
    sayPutItThere: () => this._sayTapTheMap(),
    choose: (placementId) => this._chooseNewThing(placementId),
    sayAgain: (words) => this._toasts.showToast(words),
    now: () => Date.now(),
  })

  /** After the press that put it down: a tool that changes in the middle of one would take the thing up again. */
  private _chooseNewThing(placementId: string): void {
    this._afterFrame(() => {
      if (this._mapForNewThing() === null || !this._scene_editor_view.placementNow(placementId)) return
      this._putToolAway()
      this._selectPlacement(placementId)
      this._scene_editor_view.revealForSelection()
    })
  }

  /** {@link NewThingHost} — beside the map it goes into the hand, in the Library its page opens. */
  showNewThing(id: string): void {
    if (!this._newThing.made(id)) this._library_view.objectsView.focusNewObject(id)
  }

  /**
   * Two messages in a row would hide what to do with the new thing behind what making
   * it changed. Both in one are `short`, for a phone has to show the map as well.
   */
  private _withNextStep<T>(words: string, short: string, say: (words: string) => T): T {
    if (!this._newThing.isComing) return say(words)
    const tap = forInput(this, { mouse: _('Now click the map.'), finger: _('Now tap the map.') })
    return this._toasts.askForMap(() => say(`${short}\n${tap}`))
  }

  /** {@link NewThingHost} — picking a thing switched its game system on. */
  reportSystemTurnedOn(label: string, offer: UndoOffer): void {
    // Translators: %s is the name of a part of the game, such as "Shops and inns".
    const text = _('New in your game: %s').replace('%s', () => label)
    // Translators: the same as "New in your game: %s", as short as it can be.
    const short = _('New: %s').replace('%s', () => label)
    this._withNextStep(text, short, (words) => this._undoInLines(words, offer))
    this._newThing.reported(text)
  }

  private _undoInLines(words: string, offer: UndoOffer): Adw.Toast {
    // A toast's own title is one line and cuts off the name on a phone. A long natural width would fold Undo into "…".
    const toast = this._toasts.showUndoToast(words, offer, UndoLife.Toast, 10)
    toast.set_custom_title(new Gtk.Label({ label: words, wrap: true, xalign: 0, maxWidthChars: 14 }))
    return toast
  }

  /** {@link FightingHost} — everything a fight needs is there, by one tap; Undo takes that tap back. */
  reportFighting({ turnedOn, hero, name }: FightingChange, step: string, offer: UndoOffer): void {
    const text = !turnedOn
      ? name === undefined
        ? _('Your hero can hit now.')
        : _('%s can hit now.').replace('%s', () => name)
      : hero === 'none'
        ? _('Fighting is on. Now choose a hero.')
        : _('Fighting is on. Your hero can hit now.')
    const taken = {
      undo: () => {
        offer.undo()
        this._toasts.showToast(_('Undid: %s').replace('%s', () => step))
      },
      left: () => offer.left(),
    }
    this._withNextStep(text, turnedOn ? _('Fighting is on.') : text, (words) =>
      this._toasts.showWrappingUndoToast(words, taken),
    )
    this._newThing.reported(text)
  }

  /** {@link NewThingHost} — the sheet for its picture came along with a new thing. */
  reportPictureBrought(name: string, offer: UndoOffer): void {
    // Translators: %s is the name of a set of pictures, such as "Landscape".
    const text = _('Its picture came along: %s').replace('%s', () => _(name))
    this._withNextStep(
      text,
      _('New picture: %s').replace('%s', () => _(name)),
      (words) => this._toasts.showWrappingUndoToast(words, offer),
    )
    this._newThing.reported(text)
  }

  /** {@link NewThingHost} — said before what else the tap did, so it does not wait behind that toast. */
  reportPictureFailed(): void {
    this._toasts.showNotice(_('The picture could not be copied. Try again in Library › Graphics.'))
  }

  /** {@link NewThingHost} — an Undo left the sheet where it is. */
  reportPictureStays(name: string): void {
    this._toasts.showNotice(_('The pictures “%s” stay, something else uses them.').replace('%s', () => _(name)))
  }

  /** {@link GameHost} — the Checkup gave the enemies what a hit needs. */
  reportMended(offer: UndoOffer): void {
    this._toasts.showWrappingUndoToast(_('Now your hero can beat them.'), offer)
  }

  /** {@link GameHost} — the Checkup gave what was silent something that starts it: the button, or its defeat for an enemy. */
  reportStarted(offer: UndoOffer): void {
    this._toasts.showWrappingUndoToast(_('Now it happens in the game.'), offer)
  }

  /** {@link GameHost} — the Checkup opened the bridges of an older game. */
  reportBridgesOpen(offer: UndoOffer): void {
    this._toasts.showWrappingUndoToast(_('Now your hero can walk over them.'), offer)
  }

  /** {@link GameHost} — the Checkup gave the enemies a picture. */
  reportSeen(kind: UnseenKind, offer: UndoOffer): void {
    const enemies = _('Now everybody can see your enemies.')
    this._toasts.showWrappingUndoToast(kind === 'enemy' ? enemies : _('Now everybody can see your people.'), offer)
  }

  private _isPlaced(id: string): boolean {
    return this._projectStore.mapDatas().some((map) => map.objectPlacements?.some((p) => p.defId === id))
  }

  private readonly _gateKey = new GateKeyReminder({
    isPlaced: (id) => this._isPlaced(id),
    askToHide: (name, keyThingId) => {
      const thing = this._projectStore.findEntity(keyThingId)
      const title =
        thing && flagOfSwitch(thing) !== null
          ? // Translators: %s is the name of a switch that opens a gate.
            _('Now put “%s” somewhere')
          : // Translators: %s is the name of an item, such as Key or Ticket.
            _('Now hide “%s”')
      const toast = new Adw.Toast({
        title: title.replace('%s', () => name),
        useMarkup: false,
        buttonLabel: _('Place it'),
        timeout: 10,
      })
      toast.connect('button-clicked', () => this.activateAction('win', 'place-thing', keyThingId))
      this._toasts.addToast(toast)
      return toast
    },
  })

  /** {@link NewThingHost} — a gate was made, and perhaps its key. */
  reportGateMade(gateId: string, { name, isNew, isSwitch, thingId }: GateKey, offer: UndoOffer): void {
    const both = isSwitch ? _('Made a gate and its switch') : _('Made a gate and its key')
    // Translators: %s is the name of the item or the switch that opens the gate.
    const title = isNew ? both : _('Made a gate for “%s”').replace('%s', () => name)
    this._gateKey.gateMade(gateId, name, thingId, offer, (undo) =>
      this._newThing.isComing
        ? this._withNextStep(title, title, (words) => this._undoInLines(words, undo))
        : this._toasts.showUndoToast(title, undo),
    )
    // Once it stands, the reminder of the key comes in its place.
    this._newThing.reported(null)
  }

  /** {@link NewThingHost} — a door wants an item now; hiding that comes next. */
  reportDoorLocked(doorId: string, { name, thingId }: GateKey): void {
    this._gateKey.doorLocked(doorId, name, thingId)
  }

  /** {@link CreditRemoveHost} — "Test in". */
  testLocale(): string | undefined {
    return this._playLocale()
  }

  /** {@link CreditRemoveHost} — "Test in": the same choice as the player's on the options page of the game. */
  setTestLocale(locale: string): void {
    this._playerOptions.set({ gameLanguage: locale })
  }

  /** {@link CreditRemoveHost} — a credit was removed; Undo writes the previous list back. */
  reportCreditRemoved(name: string, offer: UndoOffer): void {
    this._toasts.showDeleted(
      _('Removed “%s”').replace('%s', () => name),
      offer,
    )
  }

  /** {@link CreditRemoveHost} — a flag was removed; Undo puts it back. */
  reportFlagRemoved(name: string, offer: UndoOffer): void {
    this._toasts.showDeleted(
      _('The game no longer remembers “%s”').replace('%s', () => name),
      offer,
    )
  }

  /** {@link CreditRemoveHost} — the text colours are the default ones again; Undo brings the own ones back. */
  reportDefaultColours(offer: UndoOffer): void {
    this._toasts.showUndoToast(_('The text has its default colours again'), offer)
  }

  /** {@link GameHost}: a shared game is announced under its name. */
  gameRenamed(): void {
    this._session.gameRenamed()
  }

  /** {@link CreditRemoveHost} — the windows look different; Undo takes the last tap back. */
  reportLookChanged(offer: UndoOffer): void {
    this._toasts.showUndoToast(_('Changed the look'), offer)
  }

  /** {@link GameHost} — the title page has another picture, or is switched on or off. */
  reportTitleChanged(offer: UndoOffer): void {
    this._toasts.showUndoToast(_('Changed the title page'), offer)
  }

  reportPictureUnreadable(): void {
    this._toasts.showToast(_('This picture could not be read.'))
  }

  chooseSkinFile(onChosen: (bytes: Uint8Array | null) => void): void {
    chooseSkinFile(this, onChosen)
  }

  saveSkinTemplate(png: Uint8Array): void {
    saveSkinTemplate(this, png, (ok) =>
      this._toasts.showToast(ok ? _('Saved the template') : _('Could not save the template')),
    )
  }

  reportSkinFileProblem(problem: SkinFileProblem, saveTemplate: () => void): void {
    explainSkinFile(this, problem, saveTemplate)
  }

  /** As loud as the picker plays it later. */
  private _playRecording(samples: Float32Array, onEnd: () => void): () => void {
    const { muted, volumeMaster, volumeEffects } = this._playerOptions
    return playSamples(samples, muted ? 0 : volumeMaster * volumeEffects, onEnd)
  }

  private _nextSoundName(kind: SoundKind): string {
    // Translators: what a recording is called until somebody writes a better name; %d is its number.
    const pattern = kind === 'music' ? _('My music %d') : _('My sound %d')
    const taken = new Set(this._projectStore.refOptions().sounds.map(({ label }) => label))
    let n = 1
    while (taken.has(pattern.replace('%d', String(n)))) n++
    return pattern.replace('%d', String(n))
  }

  private _soundFileText(problem: SoundFileProblem, fileName: string): string {
    const text = {
      'no-sound': _('There is no sound in “%s” that a game can play.'),
      'too-large': _('“%s” is too big. A sound can be %d MB at most.'),
      'too-long': _('“%s” is longer than %d seconds. Add it as music instead.'),
    }[problem]
    const most = problem === 'too-large' ? MOST_SOUND_MB : MOST_NOISE_SECONDS
    return text.replace('%d', String(most)).replace('%s', () => fileName)
  }

  /** {@link SoundRemoveHost}: a sound was removed; Undo puts it back. */
  reportSoundRemoved(name: string, offer: UndoOffer): void {
    this._toasts.showDeleted(
      _('Deleted sound “%s”').replace('%s', () => name),
      offer,
    )
  }

  /** {@link RoutineRemoveHost} — a routine was removed; Undo puts it back. */
  reportRoutineRemoved(name: string, offer: UndoOffer): void {
    this._toasts.showDeleted(
      _('Deleted scene “%s”').replace('%s', () => name),
      offer,
    )
  }

  /** {@link RoutineRemoveHost} — a used routine stays; its page lists where. */
  reportRoutineInUse(name: string, count: number): void {
    this._toasts.showToast(
      ngettext('“%s” is still used in %d place.', '“%s” is still used in %d places.', count)
        .replace('%d', String(count))
        .replace('%s', () => name),
    )
  }

  /** {@link TaskRemoveHost} — a task was deleted; Undo puts it back. */
  reportTaskRemoved(title: string, offer: UndoOffer): void {
    this._toasts.showDeleted(
      _('Deleted “%s”').replace('%s', () => title),
      offer,
    )
  }

  /** {@link ItemRemoveHost} — an item was removed; Undo puts it back. */
  reportItemRemoved(name: string, offer: UndoOffer): void {
    this._toasts.showDeleted(
      _('Deleted item “%s”').replace('%s', () => name),
      offer,
    )
  }

  /** {@link ItemRemoveHost} — a used item stays; the Items list says where. */
  reportItemInUse(name: string, count: number): void {
    this._toasts.showToast(
      ngettext(
        '“%s” is still used in %d place. See Game › Items.',
        '“%s” is still used in %d places. See Game › Items.',
        count,
      )
        .replace('%d', String(count))
        .replace('%s', () => name),
    )
  }

  /** {@link CreditRemoveHost} — a used flag stays; the Flags list says where. */
  reportFlagNameTaken(name: string): void {
    this._toasts.showToast(_('There is already one called “%s”.').replace('%s', () => name))
  }

  reportFlagInUse(name: string, count: number): void {
    this._toasts.showToast(
      ngettext(
        '“%s” is still used in %d place. See Game › What it remembers.',
        '“%s” is still used in %d places. See Game › What it remembers.',
        count,
      )
        .replace('%d', String(count))
        .replace('%s', () => name),
    )
  }

  /** On a map the Undo of such an edit goes with the page of the thing: the arrow has it after that. */
  private _reportEditToUndo(words: string, offer: UndoOffer): void {
    this._toasts.showDeleted(words, offer, undefined, UndoLife.Page)
  }

  /** {@link AnimationChangeHost}: Undo restores the pictures of the animation. */
  reportAnimationChange(change: AnimationChange, animationId: string, offer: UndoOffer): void {
    const words = { added: _('Added “%s”'), changed: _('Changed “%s”'), cleared: _('Cleared “%s”') }
    const message = words[change].replace('%s', () => animationTitle(animationId))
    if (change === 'cleared') this._toasts.showDeleted(message, offer)
    // What was changed is on the page and can be changed back there: this Undo needs no longer than others.
    else this._toasts.showUndoToast(message, offer, UndoLife.Page)
  }

  /** Where the open game is; `null` while none is open. */
  get openGamePath(): string | null {
    return this._loadedProject?.projectPath ?? null
  }

  /** {@link FigureDoorHost}: what an assistant asks for is done here, where the game is, and can be taken back here. */
  async doForFigure(deed: FigureDeed): Promise<FigureOutcome> {
    const outcome = await doForFigure(this._projectStore, deed)
    if ('step' in outcome && outcome.step) this._reportNewPictures(outcome.step)
    return outcome
  }

  private _reportNewPictures(step: KeptStep): void {
    const sheet = () => this._projectStore.resource?.spriteSets.get(step.spriteSetId)?.data
    const name = spriteSetLabel(step.spriteSetId, sheet())
    this._toasts.showDeleted(
      _('An assistant drew new pictures for “%s”').replace('%s', () => name),
      {
        undo: () => {
          const problem = takeFromFigure(this._projectStore, step)
          if (problem?.kind === 'used') this._toasts.showToast(_('The new pictures are still needed, so they stay.'))
          if (problem?.kind === 'changed')
            this._toasts.showToast(_('The new pictures were changed since, so they stay.'))
        },
        left: () => JSON.stringify(stepNow({ animations: sheet()?.characterAnimations ?? [] }, step)),
      },
    )
  }

  /** Bump the engine camera zoom and mirror the new value into the OSD. */
  private _stepZoom(delta: number): void {
    this._engineCtl.stepZoom(delta)
    const next = this._engineCtl.getCameraZoom()
    if (next != null) this._scene_editor_view.setZoom(next)
  }

  /**
   * Set the engine camera to an absolute zoom value and mirror into the
   * OSD. Returns `false` when there is no live engine (nothing changed) —
   * the Control plane reports that as a typed error instead of success.
   */
  private _applyZoom(zoom: number): boolean {
    if (!this._engineCtl.applyZoom(zoom)) return false
    this._scene_editor_view.setZoom(this._engineCtl.getCameraZoom() ?? zoom)
    return true
  }

  /**
   * Read-only snapshot of the editor's live state for external tooling
   * (the `org.pixelrpg.maker.Control` D-Bus interface → MCP bridge).
   */
  getDebugStatus(): DebugStatus {
    const engine = this._engineCtl.engine
    const ex = engine?.excalibur ?? null
    const stamp = ex?.getActiveStamp() ?? null
    const scenes = this._scenes.scenes
    return {
      view: this._router.currentView,
      projectName: this._loadedProject ? gameName(this._loadedProject) : null,
      projectPath: this._loadedProject?.projectPath ?? null,
      currentSceneId: this._scenes.currentSceneId,
      sceneIds: scenes.map((s) => s.id),
      scenes: scenes.map((s) => ({ id: s.id, name: s.name })),
      enginePresent: engine != null,
      // engineReady = Excalibur actually initialised (vs. just the widget
      // existing). It's null until the window is realised + the GLArea's
      // `onReady` fires — so a tool can tell whether to `present_window`
      // before hosting/painting.
      engineReady: ex != null,
      coachMark: this._scene_editor_view.coachMarkId,
      mapped: this.get_mapped(),
      sceneEditorRooted:
        this._scene_editor_view.get_parent() === this._root_stack &&
        (this._scene_editor_view.get_root() as unknown as ApplicationWindow) === this,
      activeTool: ex?.getActiveTool() ?? null,
      activeTile: ex?.getActiveTile() ?? null,
      activeTerrain: ex?.getActiveTerrain() ?? null,
      activeStamp: stamp ? { columns: stamp.columns, rows: stamp.rows, piece: isPieceStamp(stamp) } : null,
      activeLayer: ex?.getActiveLayer() ?? null,
      zoom: engine?.getCameraZoom() ?? null,
      canUndo: engine?.canUndo() ?? false,
      canRedo: engine?.canRedo() ?? false,
      isPlaying: ex?.isRuntimeMode() ?? false,
      runtime: ex?.getRuntimeSnapshot() ?? null,
      selectedPlacements: engine?.getSelectedPlacements() ?? [],
      inspectorShown: this._scene_editor_view.showInspector,
      sheetOpen: this._scene_editor_view.sheetOpen,
      // Window-level presence OR an engine-side active assistant — the
      // participants bar and this status flag must tell the same story
      // (presence can exist without a live engine, e.g. in the atlas).
      assistantPresent: this._assistantState.present || (ex?.isAssistantActive() ?? false),
      // The AssistantStateService is the single source — the engine's
      // copy is a push-down cache that resets on recreation.
      assistantPaused: this._assistantState.paused,
      rosterChipViews: this._rosterViews().filter((view) => view.hasRosterChip()).length,
      participants: this.getParticipants(),
      followedPeerId: this.followedPeerId,
    }
  }

  /** Set the camera zoom to an absolute value (1 = 100%). Returns `false` without a live engine. */
  setZoom(zoom: number): boolean {
    return this._applyZoom(zoom)
  }

  /**
   * Resize the top-level window to an absolute pixel size — lets external
   * tooling (Control D-Bus → MCP) exercise the adaptive phone / tablet /
   * desktop breakpoints the responsive layouts react to. GTK4 has no
   * synchronous `resize()`, so we unmaximize / unfullscreen (otherwise the
   * request is ignored) and set the default size, which is GTK4's resize
   * path for an already-mapped window. Returns the [width, height] actually
   * requested (clamped to ≥1); the real allocation settles a frame later,
   * so a caller wanting the settled size should re-`GetStatus` after.
   */
  resizeWindow(width: number, height: number): [number, number] {
    const w = Math.max(1, Math.round(width))
    const h = Math.max(1, Math.round(height))
    if (this.is_maximized()) this.unmaximize()
    if (this.is_fullscreen()) this.unfullscreen()
    this.set_default_size(w, h)
    return [w, h]
  }

  /**
   * Paint/erase a tile programmatically (Control → MCP). `layerId` null =
   * active layer; `spriteId` undefined = active tile, `0`/`null` = erase.
   * Goes through the engine's command path, so it undoes + syncs to collab
   * peers. `origin` is the initiating actor id the Control service passes
   * (`ASSISTANT_PEER_ID`) so the op attributes the edit to the AI on
   * remote peers. Returns `false` if it couldn't be applied.
   */
  paintTile(layerId: string | null, tileX: number, tileY: number, spriteId?: number | null, origin?: string): boolean {
    return this._engineCtl.engine?.excalibur?.paintTileAt(layerId, tileX, tileY, spriteId, origin) ?? false
  }

  /**
   * Bucket-fill from a tile programmatically (Control → MCP). Same
   * semantics + attribution as {@link paintTile}, but flood-fills the
   * contiguous region matching the origin tile. Returns `false` if it
   * couldn't be applied.
   */
  fillTile(layerId: string | null, tileX: number, tileY: number, spriteId?: number | null, origin?: string): boolean {
    return this._engineCtl.engine?.excalibur?.fillTileAt(layerId, tileX, tileY, spriteId, origin) ?? false
  }

  /**
   * Paint a terrain brush programmatically (Control → MCP). Same
   * semantics + attribution as {@link paintTile}, but the brush is
   * addressed as `(spriteSetId, terrainId)` and the edit also reshapes
   * the neighbouring cells, as one command. Returns `false` if it
   * couldn't be applied.
   */
  paintTerrain(
    layerId: string | null,
    tileX: number,
    tileY: number,
    spriteSetId: string,
    terrainId: string,
    origin?: string,
  ): boolean {
    return (
      this._engineCtl.engine?.excalibur?.paintTerrainAt(layerId, tileX, tileY, spriteSetId, terrainId, origin) ?? false
    )
  }

  /**
   * Place a library object on the active map programmatically (Control →
   * MCP). `layerId` null = active layer. Goes through the engine command
   * path (undo + collab). `origin` — initiating actor id for peer-side
   * attribution (see {@link paintTile}). Returns the new placement's id,
   * or `null` if it couldn't be applied.
   */
  placeObject(defId: string, layerId: string | null, tileX: number, tileY: number, origin?: string): string | null {
    return this._engineCtl.engine?.excalibur?.placeObjectAt(defId, layerId, tileX, tileY, origin) ?? null
  }

  /**
   * Undo / redo programmatically (Control → MCP) with attribution: the
   * `win.undo` / `win.redo` GActions have no parameter channel for an
   * initiator, so the Control service calls this instead and passes
   * `ASSISTANT_PEER_ID` as `origin` — the resulting revert/apply op
   * attributes to the AI on remote peers (see {@link paintTile}). The
   * human's keyboard/menu path keeps using the GActions (origin-less).
   * Returns `false` if there's no engine or nothing to undo/redo.
   */
  undoRedo(which: 'undo' | 'redo', origin?: string): boolean {
    const engine = this._engineCtl.engine?.excalibur
    if (!engine) return false
    const done = this._step(which, () => (which === 'undo' ? engine.undo(origin) : engine.redo(origin)), origin)
    if (done) this._scene_editor_view.refreshSelectedPlacement()
    return done
  }

  /** Whether the user has paused the assistant (read by the Control plane's pause guard). */
  isAssistantPaused(): boolean {
    return this._collabPresenceCtl.isAssistantPaused()
  }

  /** Show/move the AI-assistant collaborator cursor at tile (x, y). Returns false without an engine. */
  setAssistantCursor(tileX: number, tileY: number): boolean {
    return this._collabPresenceCtl.setAssistantCursor(tileX, tileY)
  }

  /**
   * Mark the AI assistant present without moving its cursor. The Control
   * D-Bus surface calls this on every mutating method, so ANY external
   * driver (MCP bridge, scripts) shows up in the participants bar the
   * moment it starts acting.
   */
  ensureAssistantPresence(): void {
    this._collabPresenceCtl.ensureAssistantPresence()
  }

  /** Set the AI-assistant cursor's display name + colour. */
  setAssistantInfo(displayName: string, color: string): void {
    this._collabPresenceCtl.setAssistantInfo(displayName, color)
  }

  /** Remove the AI-assistant cursor/presence. */
  hideAssistant(): void {
    this._collabPresenceCtl.hideAssistant()
  }

  /** The live participant roster (collaborators bar + `getDebugStatus`). */
  getParticipants(): CollaboratorEntry[] {
    return this._collabPresenceCtl.getParticipants()
  }

  /**
   * Follow `peerId` with the camera (pass `null` to stop). Public so the
   * Control interface can drive it too.
   */
  followParticipant(peerId: string | null): void {
    this._collabPresenceCtl.followParticipant(peerId)
  }

  /** The currently-followed participant peerId, or null. */
  get followedPeerId(): string | null {
    return this._collabPresenceCtl.followedPeerId
  }

  /**
   * Capture the editor to PNG bytes for external tooling. `scope:
   * 'window'` renders the whole top-level (chrome + sidebars + canvas)
   * via the GSK renderer; `scope: 'canvas'` renders just the engine
   * widget. Returns `null` when nothing renderable is available (e.g.
   * the scene editor isn't open for `'canvas'`, or the window isn't
   * realised yet).
   */
  async captureScreenshot(scope: 'window' | 'canvas'): Promise<Uint8Array | null> {
    if (scope === 'canvas') {
      const engine = this._engineCtl.engine
      // Framebuffer first: read during the next frame (postdraw), so
      // it returns real content even when the window is occluded —
      // the WidgetPaintable snapshot comes back empty then. Widget
      // snapshot stays as the fallback for engines without a GL
      // context yet (or with a paused frame clock: minimised).
      const fromGl = (await engine?.captureCanvasPng()) ?? null
      if (fromGl) return fromGl
      if (engine) return captureWidgetPng(engine)
    }
    return captureWidgetPng(this)
  }

  /**
   * Agent-oriented projection of a loaded map (walkability grid,
   * placements, spawn points, teleport targets) — see the engine's
   * `buildAgentMapData`. Works with no open scene and no engine:
   * resolved purely from the loaded project data. Returns `null`
   * when no project is open or the map id is unknown.
   */
  agentMapData(mapId: string): AgentMapData | null {
    const resource = this._projectStore.resource
    const mapResource = resource?.maps.get(mapId)
    if (!resource || !mapResource?.mapData) return null
    // What was painted a moment ago belongs in the answer.
    this.saveEdits()
    const sets = new Map<string, SpriteSetData>()
    for (const [id, setResource] of resource.spriteSets) {
      if (setResource.data) sets.set(id, setResource.data)
    }
    return buildAgentMapData(mapResource.mapData, sets, resource.data?.entityLibrary ?? [])
  }

  /**
   * Load a project from a `game-project.json` path — the headless
   * equivalent of the welcome view's file picker, for external tooling
   * (Control D-Bus → MCP). Validates the path exists (throws → D-Bus
   * error otherwise), then kicks off the async load; callers poll
   * {@link getDebugStatus} for completion.
   */
  openProject(path: string): void {
    if (!Gio.File.new_for_path(path).query_exists(null)) {
      throw new Error(`Project file not found: ${path}`)
    }
    void this._projects.load(path)
  }

  /**
   * Start hosting a collaboration session — the headless equivalent of
   * the Share dialog's "Share" button (Control D-Bus → MCP). Requires a
   * loaded project; resolves with the room id joiners use.
   */
  async startSession(): Promise<string> {
    if (!this._session.isReady) throw new Error('Session service not ready (window not mapped yet)')
    const project = this._loadedProject
    if (!project) throw new Error('Open a project before hosting a session')
    return this._session.startHosting()
  }

  /**
   * Join a collaboration session by room id (the headless equivalent of
   * the Welcome view's "Join by code"). The window must be browsing
   * (i.e. on the welcome view) for the LAN path to find the host. The
   * copy of the host's game opens by itself.
   */
  async joinSession(roomId: string): Promise<void> {
    await this._session.join(roomId)
  }

  /** JSON-safe snapshot of the current collaboration session state. */
  getSessionState(): SessionSnapshot {
    return toSessionSnapshot(this._session.getState())
  }

  /**
   * Enumerate the `app.*` and `win.*` actions for external tooling
   * (Control D-Bus → MCP bridge).
   */
  listActions(): ActionList {
    return { app: describeActions(this._actionGroup('app')), win: describeActions(this._actionGroup('win')) }
  }

  /**
   * Activate an action by scope + name, optionally with a parameter.
   * The parameter `GLib.Variant` is built from the action's declared
   * parameter type, so a plain JS value is enough.
   *
   * Also how the window reaches its own actions: `this.activate_action`
   * is the `Gio.ActionGroup` method here, which silently finds no `win.…`
   * name.
   */
  activateAction(scope: ActionScope, name: string, value?: unknown): void {
    const group = requireActionGroup(this._actionGroup(scope), scope, name)
    const paramType = group.get_action_parameter_type(name)
    const param = value === undefined || value === null ? null : buildVariant(paramType, value)
    group.activate_action(name, param)
  }

  /**
   * Set a stateful action's state by scope + name. Used for idempotent
   * toggles (e.g. `win.toggle-grid`, `win.play`, `win.set-tool`) where
   * activation alone would only flip the current value.
   */
  changeActionState(scope: ActionScope, name: string, value: unknown): void {
    const group = requireActionGroup(this._actionGroup(scope), scope, name)
    group.change_action_state(name, buildVariant(group.get_action_state_type(name), value))
  }

  private _actionGroup(scope: ActionScope): Gio.ActionGroup | null {
    if (scope === 'app') return this.get_application()
    return this._winActions
  }
}

GObject.type_ensure(ApplicationWindow.$gtype)
