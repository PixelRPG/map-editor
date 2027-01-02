import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Command, GameProjectResource, UiRect } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { BarsStepBack } from '../common/bars-step-back.ts'
import { playAsSeveral, severalCanPlay } from '../common/several-words.ts'
import { BADGE_SIZES } from './brush-badge.geometry.ts'
import {
  type ChromeFlags,
  type ChromeStage,
  CHROME_STAGES,
  type BuiltRun,
  builtInRun,
  chromeFlags,
  CONTEXT_PILL_PX,
  effectiveStage,
  withoutClose,
} from './chrome-stages.ts'
import { BrushBadge } from './brush-badge.ts'
import type { PageSlots } from './editor-pages.ts'
import { FirstStepsCard, type FirstStepsTask } from './first-steps-card.ts'
import { FloatingPlay } from './floating-play.ts'
import { RecentTiles } from './recent-tiles.ts'
import { RosterChip } from './roster-chip.ts'
import { RunFocus } from './run-focus.ts'
import { SheetGrabber } from './sheet-grabber.ts'
import { SheetDetentController } from './sheet-detent-controller.ts'
import type { SheetDetent } from './sheet-detents.ts'
import { ToolGroup } from './tool-group.ts'
import { UNDO_OSD_SENTENCE_MS, UndoOsd } from './undo-osd.ts'
import { type MapCursorHost, MapKeys } from './map-keys.ts'
import { moodItem } from './map-menu.ts'
import { MapSwitcher, type SwitcherMap } from './map-switcher.ts'
import { commandWords } from './undo-words.ts'
import { ZoomOsd } from './zoom-osd.ts'
import { forInput, onInputChanged, usesFinger } from '../../utils/input-kind.ts'
import { withoutKeys } from '../../utils/menu-keys.ts'
import { SignalScope } from '../../utils/signal-scope.ts'
import { hasTouchscreen } from '../engine/touch-seen.ts'

import Template from './scene-editor.blp'

GObject.type_ensure(SheetGrabber.$gtype)
GObject.type_ensure(ZoomOsd.$gtype)
GObject.type_ensure(UndoOsd.$gtype)
GObject.type_ensure(FirstStepsCard.$gtype)
GObject.type_ensure(FloatingPlay.$gtype)
GObject.type_ensure(RecentTiles.$gtype)

/**
 * Where somebody is while nobody can go along: in a run of their own, in this one on another map,
 * or on a page without a map, by its title.
 */
export type FollowedAway = 'playing' | 'elsewhere' | { readonly page: string }

function followLabel(name: string, away: FollowedAway | null): string {
  if (away === null) return _('Following %s').replace('%s', () => name)
  if (away === 'playing') return _('%s is playing now').replace('%s', () => name)
  // Translators: a friend who plays the game went through a door; the map on the screen stays. Keep it short: a phone has room for a few words. %s is a name.
  if (away === 'elsewhere') return _('%s is somewhere else').replace('%s', () => name)
  // Translators: somebody in the same game who left the maps; %1$s is a name, %2$s a page of the app, like “Library”.
  return _('%1$s is in “%2$s”').replace(/%([12])\$s/g, (_all, at) => (at === '1' ? name : away.page))
}

/** The two chrome layouts. `phone` is what `inspector-collapsed` (<768sp) selects. */
export type SceneEditorLayout = 'wide' | 'phone'

/** What a tap on the map may be asked for: where the hero arrives, where the camera looks, the stops of a round or the way of a walk. */
export type PickKind = 'arrival' | 'look' | 'round' | 'way'

/** How the way of a walk that is being drawn stands. */
export interface DrawnWay {
  /** Who walks, as a sentence names them; `null` where nobody can say. */
  readonly who: string | null
  /** The next tap says where the walk starts. */
  readonly needsStart: boolean
  /** Why the last tap changed nothing. */
  readonly problem: 'no-way' | 'too-far' | null
}

/** The least width the canvas is laid out for: a phone held upright, and one on its side with the panel open. */
const CANVAS_FLOOR_PX = 360
const LOW_CANVAS_FLOOR_PX = 300

/**
 * How far above the lower edge the words after an undo stand: above a toast, which
 * itself stands above undo and Play (`scene-editor.css`).
 */
const UNDO_OSD_MARGIN_PX = { phone: 156, wide: 138 } as const

/** The zoom on a phone stands above the tools and the verbs of a picked thing. */
const ZOOM_OSD_MARGIN_PX = { phone: 104, wide: 8 } as const

/** Between the edge of the window and a bar. What is painted of the bar begins 4 px further in. */
const EDGE_PX = 4

/** `win.sheet-page`'s target for every affordance that means "the brush". */
const BRUSH_PAGE_TARGET = GLib.Variant.new_string('brush')
const MEMORY_PAGE_TARGET = GLib.Variant.new_string('memory')

/**
 * Typed view of the signals {@link SceneEditor} registers, layered on
 * the parent's own so inherited signals keep their argument lists.
 */
export interface SceneEditorSignals extends Adw.Bin.SignalSignatures {
  'detent-changed': (detent: SheetDetent) => void
  'pick-cancelled': () => void
  'follow-stopped': () => void
  'covered-areas-changed': () => void
  'sheet-page-changed': () => void
}

/** What `slim-bar.css` leaves before the name of the selected thing. */
const NAME_EDGE_PX = 8
/** Where the first row under the top pills begins, as `scene-editor.blp` has it. */
const UNDER_PILLS_PX = 48
/** The same below the follow banner, which is 44 px high. */
const UNDER_FOLLOW_BANNER_PX = UNDER_PILLS_PX + 44

/** Between the follow banner on a full sheet and the pages under it. */
const SHEET_GAP = 12

/**
 * `Adw.BottomSheet` keeps a button for its bar beside the page of the sheet, also where there is no bar:
 * the keyboard would stop at something without a picture and without a name.
 */
function keepFocusOffEmptyBar(page: Gtk.Widget): void {
  let stack = page.get_parent()
  while (stack && !(stack instanceof Gtk.Stack)) stack = stack.get_parent()
  for (let child = stack?.get_first_child(); child; child = child.get_next_sibling()) {
    if (child instanceof Gtk.Button) child.set_can_focus(false)
  }
}

/**
 * Scene-editor content surface: the striped backdrop, the engine slot,
 * and the floating chrome over it.
 *
 * Three slim bars at the top left (where one is, the tools, undo), one at the top
 * right and Play at the bottom right: nothing else stands between the person and
 * the map, and all of it steps back while they draw. On a phone the tools and undo
 * are the same bars at the lower edge.
 *
 * Tool, tile and layer are one compound {@link BrushBadge} beside the tool
 * chooser, and undo is a button at every width, as long as it can do something.
 *
 * `setLayout` is the whole wide↔phone switch, and it moves exactly two
 * widgets. The engine canvas is not one of them: it tears down in
 * `vfunc_unroot`, so it keeps one parent for the life of the view.
 */
export class SceneEditor extends Adw.Bin {
  declare connect: GObject.SignalMethods<this, SceneEditorSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, SceneEditorSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, SceneEditorSignals>['emit']

  declare _ladder: Adw.BreakpointBin
  declare _bottom_sheet: Adw.BottomSheet
  declare _overlay: Gtk.Overlay
  declare _backdrop: Adw.Bin
  declare _run_frame: Gtk.Box
  declare _engine_holder: Gtk.Box

  declare _editing_handle: Gtk.WindowHandle
  declare _editing_pill: Gtk.Box
  declare _back_button: Gtk.Button
  declare _name_slot: Adw.Bin
  declare _tools_bar: Gtk.Box
  declare _tools_bar_slot_top: Adw.Bin
  declare _tools_bar_slot_phone: Adw.Bin
  declare _tools_slot: Adw.Bin
  declare _badge_slot: Adw.Bin
  declare _history_bar: Gtk.Box
  declare _history_bar_slot_top: Adw.Bin
  declare _history_bar_slot_phone: Adw.Bin
  declare _undo_button: Gtk.Button
  declare _redo_button: Gtk.Button
  declare _badge_button: Gtk.Button
  declare _badge_label: Gtk.Label

  declare _context_handle: Gtk.WindowHandle
  declare _context_pill: Gtk.Box
  declare _roster_slot: Adw.Bin
  declare _stop_button: Gtk.Button
  declare _stop_for_all_button: Gtk.Button
  declare _restart_button: Gtk.Button
  declare _memory_button: Gtk.Button
  declare _window_controls: Gtk.WindowControls
  declare _memory_slot_sheet: Adw.Bin
  declare _overflow_button: Gtk.MenuButton
  declare _inspector_toggle: Gtk.ToggleButton

  declare _pick_banner: Gtk.Box
  declare _pick_cancel: Gtk.Button
  declare _pick_icon: Gtk.Image
  declare _pick_label: Gtk.Label
  declare _pick_note: Gtk.Label
  declare _pick_undo: Gtk.Button

  declare _follow_banner: Gtk.Box
  declare _follow_slot_map: Adw.Bin
  declare _follow_slot_sheet: Adw.Bin
  declare _follow_label: Gtk.Label
  declare _follow_stop: Gtk.Button

  declare _first_steps: FirstStepsCard

  declare _zoom_osd: ZoomOsd
  declare _undo_osd: UndoOsd
  declare _cursor_caption: Gtk.Box
  declare _floating_play: FloatingPlay

  declare _recent_tiles: RecentTiles
  declare _selection_verbs: Gtk.Box
  declare _selection_label: Gtk.Label
  declare _copy_button: Gtk.Button
  declare _delete_button: Gtk.Button
  declare _door_button: Gtk.Button
  declare _edit_button: Gtk.Button
  declare _sheet_view: Gtk.Box
  declare _sheet_grabber: SheetGrabber
  declare _sheet_switcher: Adw.InlineViewSwitcher
  declare _sheet_scroller: Gtk.ScrolledWindow
  declare _sheet_stack: Adw.ViewStack
  declare _brush_slot_sheet: Adw.Bin
  declare _brush_head_sheet: Adw.Bin
  declare _layers_slot_sheet: Adw.Bin
  declare _selected_slot_sheet: Adw.Bin

  private _engineWidget: Gtk.Widget | null = null
  private _layout: SceneEditorLayout = 'wide'
  private _low = false
  private _toolsBeside: Adw.Bin | null = null
  private _stage: ChromeStage = 'tight'
  private _fullView = false
  private _playing = false
  private _builtInRun: BuiltRun | null = null
  private _picking: PickKind | null = null
  /** How far the sheet was out when the question on the map began. */
  private _detentBeforePick: SheetDetent = 'half'
  /** What the follow banner says, while there is somebody to follow — see {@link setFollowing}. */
  private _following: string | null = null
  /** Last context-pill width measured while its roster slot was visible — see {@link _applyVisibility}. */
  private _contextPillPx = 0
  /** Whether the selected placement is a door — see {@link _buildPlacementMenu}. */
  private _selectionIsDoor = false
  private _isHouseMarked = false
  private _selectionName: string | null = null
  private _brushLabel = ''
  private _mapName = ''
  private _cursorText = ''
  private _coveredAreas: readonly UiRect[] = []
  private _signals = new SignalScope()
  /** Gives the keys to the game for as long as {@link setPlaying} says so. */
  private readonly _runFocus = new RunFocus(() => this._engineWidget)
  /** The keys of the map as long as nobody plays. */
  private readonly _mapKeys = new MapKeys(() => this._engineWidget)

  /** The widgets `setLayout` moves, plus the surfaces they move between. */
  private _badge = new BrushBadge({ size: BADGE_SIZES.bar })
  private _toolGroup = new ToolGroup()
  private _musicName = ''
  private _moodName = ''
  private _rosterChip = new RosterChip()
  private _players = 1
  readonly _mapSwitcher = new MapSwitcher()

  /**
   * The context menu a long press on a placement opens, at the finger.
   * Built here rather than in `scene-editor.blp` for the same reason the
   * overflow menu is (`_updateOverflowMenu`): its model is a `Gio.Menu`,
   * and a popover that has to be positioned per press has no sensible
   * declarative parent — a `Gtk.PopoverMenu` is a `GtkNative`, so it
   * takes no part in the overlay's layout and only needs a parent to
   * position against (`set_parent` in {@link showPlacementMenu}).
   */
  private _placementMenu = new Gtk.PopoverMenu({ hasArrow: false })

  /** The same for the ground; what is in it depends on the tile, see {@link showGroundMenu}. */
  private _groundMenu = new Gtk.PopoverMenu({ hasArrow: false })

  /**
   * The sheet's three detents. Built in the constructor because it needs
   * the template's children; everything it decides is in
   * `sheet-detents.ts`, so this widget only forwards the result on.
   */
  private _detents: SheetDetentController
  private _stepBack: BarsStepBack

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgSceneEditor',
        Template,
        Signals: {
          /**
           * The phone sheet settled on a new detent (`peek` | `half` |
           * `full`). The host answers it by reading {@link bottomInset}
           * and ducking the camera, which is why the detent is a signal
           * and not just a getter.
           */
          'detent-changed': { param_types: [GObject.TYPE_STRING] },
          /**
           * Cancel, or Done, was pressed while a pick was armed.
           * The host owns what that means — disarm the engine and take
           * the person back to the door they started from — because the
           * banner knows neither map.
           */
          'pick-cancelled': { param_types: [] },
          /**
           * Stop was pressed on the follow banner. Same division as the
           * pick: the chrome shows that the camera is tied to someone,
           * the host owns the tie and is the only thing that can undo
           * it.
           */
          'follow-stopped': { param_types: [] },
          /** {@link coveredAreas} is another list now. */
          'covered-areas-changed': { param_types: [] },
          /** The sheet shows another page. */
          'sheet-page-changed': { param_types: [] },
        },
        InternalChildren: [
          'ladder',
          'bottom_sheet',
          'overlay',
          'backdrop',
          'run_frame',
          'engine_holder',
          'editing_handle',
          'editing_pill',
          'back_button',
          'name_slot',
          'tools_bar',
          'tools_bar_slot_top',
          'tools_bar_slot_phone',
          'tools_slot',
          'badge_slot',
          'history_bar',
          'history_bar_slot_top',
          'history_bar_slot_phone',
          'undo_button',
          'redo_button',
          'badge_button',
          'badge_label',
          'context_handle',
          'context_pill',
          'roster_slot',
          'stop_button',
          'stop_for_all_button',
          'restart_button',
          'memory_button',
          'window_controls',
          'overflow_button',
          'inspector_toggle',
          'pick_banner',
          'pick_cancel',
          'pick_icon',
          'pick_label',
          'pick_note',
          'pick_undo',
          'follow_banner',
          'follow_slot_map',
          'follow_slot_sheet',
          'follow_label',
          'follow_stop',
          'first_steps',
          'zoom_osd',
          'undo_osd',
          'cursor_caption',
          'floating_play',
          'recent_tiles',
          'selection_verbs',
          'selection_label',
          'copy_button',
          'delete_button',
          'door_button',
          'edit_button',
          'sheet_view',
          'sheet_grabber',
          'sheet_switcher',
          'sheet_scroller',
          'sheet_stack',
          'brush_slot_sheet',
          'brush_head_sheet',
          'layers_slot_sheet',
          'selected_slot_sheet',
          'memory_slot_sheet',
        ],
        Properties: {
          stage: GObject.ParamSpec.string(
            'stage',
            'Stage',
            'Which rung of the disclosure ladder the canvas width is on — written by the BreakpointBin',
            GObject.ParamFlags.READWRITE,
            'tight',
          ),
          'full-view': GObject.ParamSpec.boolean(
            'full-view',
            'Full view',
            'Whether the editor renders the Full-view extras (cursor caption, Play menu, two more "⋯" items)',
            GObject.ParamFlags.READWRITE,
            false,
          ),
          'brush-label': GObject.ParamSpec.string(
            'brush-label',
            'Brush Label',
            'The sentence beside the badge — "<tool> · <layer>"',
            GObject.ParamFlags.READWRITE,
            '',
          ),
          'map-name': GObject.ParamSpec.string(
            'map-name',
            'Map Name',
            'The open map, shown beside the back arrow so the pill says where you are',
            GObject.ParamFlags.READWRITE,
            '',
          ),
          'cursor-text': GObject.ParamSpec.string(
            'cursor-text',
            'Cursor Text',
            'The tile under the pointer, shown in the full-view caption',
            GObject.ParamFlags.READWRITE,
            '',
          ),
        },
      },
      SceneEditor,
    )
  }

  constructor() {
    super()
    this._detents = new SheetDetentController(
      {
        sheet: this._bottom_sheet,
        view: this._sheet_view,
        grabber: this._sheet_grabber,
        scroller: this._sheet_scroller,
        canvas: this,
      },
      (detent) => {
        // Under the sheet the keyboard would still find them.
        this._applyVisibility()
        this._placeFollowBanner()
        this.emit('detent-changed', detent)
      },
    )
    // One scroller serves every page: a page switched to would otherwise open at the
    // offset the previous, longer one was left at, and a shorter page shows empty.
    this._sheet_stack.connect('notify::visible-child', () => this.scrollSheetToTop())
    this._sheet_stack.connect('notify::visible-child', () => {
      this._brush_head_sheet.set_visible(this.sheetPage === 'brush')
      this._applyRecentTiles()
    })
    this._sheet_stack.connect('notify::visible-child', () => this.emit('sheet-page-changed'))
    keepFocusOffEmptyBar(this._sheet_view)
    this._badge_slot.set_child(this._badge)
    this._tools_slot.set_child(this._toolGroup)
    this._name_slot.set_child(this._mapSwitcher)
    this._roster_slot.set_child(this._rosterChip)

    // Blueprint has no GVariant literal, so every `win.sheet-page`
    // target is set here. `check-blp-actions.mjs` only validates the
    // action NAME, which the template still carries.
    this._badge_button.set_action_target_value(BRUSH_PAGE_TARGET)
    this._memory_button.set_action_target_value(MEMORY_PAGE_TARGET)

    // Undo is there only while it can do something, and that is what the action says.
    for (const button of [this._undo_button, this._redo_button])
      button.connect('notify::sensitive', () => this._applyHistory())
    this._recent_tiles.connect('notify::has-brushes', () => this._applyRecentTiles())
    this._stepBack = new BarsStepBack({
      canvas: this._backdrop,
      bars: [
        this._editing_handle,
        this._context_handle,
        this._tools_bar_slot_phone,
        this._history_bar_slot_phone,
        this._selection_verbs,
        this._first_steps,
        this._floating_play,
      ],
      mayStepBack: () => !this._playing && !this._picking,
    })
    // The roster chip's WIDTH is what decides whether the tool group
    // still fits beside it, and that width changes whenever someone
    // joins or leaves — one avatar is narrower than three plus a "+N".
    this._inspector_toggle.connect('notify::active', () => {
      if (this._picking) this._applyVisibility()
    })
    this._pick_cancel.connect('clicked', () => this.emit('pick-cancelled'))
    this._follow_stop.connect('clicked', () => this.emit('follow-stopped'))
    this._rosterChip.connect('notify::roster-size', () => this._applyVisibility())

    this._buildPlacementMenu()
    this._updateOverflowMenu()
    this._applyVisibility()
  }

  /**
   * Open the placement context menu at a canvas position, in the
   * overlay's coordinates — which are the canvas's own: the backdrop,
   * the engine holder and the engine widget all fill the overlay, so
   * the engine's screen origin is the overlay's.
   *
   * Driven by a long press or a right click on a placement (`PLACEMENT_CONTEXT_REQUESTED`);
   * the menu's items act on the current selection, which the engine has
   * already pointed at that placement.
   */
  showPlacementMenu(x: number, y: number): void {
    this._popUp(this._placementMenu, x, y)
  }

  /** As {@link showPlacementMenu}, with what one can do to the tile there. */
  showGroundMenu(x: number, y: number, model: Gio.MenuModel): void {
    this._groundMenu.set_menu_model(model)
    this._popUp(this._groundMenu, x, y)
  }

  private _popUp(menu: Gtk.PopoverMenu, x: number, y: number): void {
    // Parented on first use rather than in the constructor: a popover
    // needs its parent only to position against, and attaching it late
    // keeps the widget out of the overlay for every editor that never
    // sees a long press.
    if (menu.get_parent() !== this._overlay) menu.set_parent(this._overlay)
    menu.set_pointing_to(new Gdk.Rectangle({ x: Math.round(x), y: Math.round(y), width: 1, height: 1 }))
    menu.popup()
  }

  /**
   * Inject the host engine widget into the centred scratchpad slot. The widget
   * already there stays put: removing it, even to add it back, destroys its
   * GL context and the canvas never draws again.
   */
  setEngine(widget: Gtk.Widget | null): void {
    if (widget === this._engineWidget) return
    if (this._engineWidget) {
      this._engine_holder.remove(this._engineWidget)
      this._engineWidget = null
    }
    if (widget) {
      this._engine_holder.append(widget)
      this._engineWidget = widget
    }
    this._runFocus.recheck()
  }

  get brushBadge(): BrushBadge {
    return this._badge
  }

  get toolGroup(): ToolGroup {
    return this._toolGroup
  }

  /** The three bins the shell hands to `EditorPages.host` on phone. */
  get pageSlots(): PageSlots {
    return {
      brush: this._brush_slot_sheet,
      brushHead: this._brush_head_sheet,
      layers: this._layers_slot_sheet,
      selected: this._selected_slot_sheet,
      memory: this._memory_slot_sheet,
      isSmall: true,
    }
  }

  /**
   * Swap the sheet's Brush and Layers for Game memory during a test
   * run, and back. Selected stays: its state cards carry the "active
   * now" badge, which only means something while the game runs.
   */
  set memoryMode(on: boolean) {
    for (const slot of [this._brush_slot_sheet, this._layers_slot_sheet]) {
      this._sheet_stack.get_page(slot).set_visible(!on)
    }
    this._sheet_stack.get_page(this._memory_slot_sheet).set_visible(on)
    if (on) this._sheet_stack.set_visible_child_name('memory')
  }

  get sheetPage(): string {
    return this._sheet_stack.get_visible_child_name() ?? 'brush'
  }

  set sheetPage(name: string) {
    this._sheet_stack.set_visible_child_name(name)
  }

  /**
   * Reveal the sheet over the canvas at Half. No-op on wide, where it
   * can't open — and no-op at Full, so opening the sheet on a page that
   * is already fully showing never shrinks it.
   */
  openSheet(): void {
    if (this._detents.detent === 'peek') this._detents.setDetent('half')
  }

  /** All of the screen for the sheet, where the layout has one. */
  fillWithSheet(): void {
    if (this._layout === 'phone') this._detents.setDetent('full')
  }

  /** The phone sheet's page from its start. */
  scrollSheetToTop(): void {
    this._sheet_scroller.get_vadjustment().set_value(0)
  }

  /** The keyboard onto the sheet's page tabs. */
  focusSheet(): void {
    this.openSheet()
    this._sheet_switcher.child_focus(Gtk.DirectionType.TAB_FORWARD)
  }

  /** Which detent the sheet rests at. `peek` is the docked bar. */
  get detent(): SheetDetent {
    return this._detents.detent
  }

  /**
   * How far, in px, the camera has to lift its focus point so a focused
   * tile is not behind the sheet. Read by the host on `detent-changed`.
   */
  get bottomInset(): number {
    return this._detents.bottomInset
  }

  /**
   * Px of the map's top edge behind the bar there: that of a round being drawn,
   * else the pills. Measured, not read from the allocation: the bar has had no
   * frame yet when the camera asks. A door's question has no thing on the map to
   * keep in view.
   */
  get topInset(): number {
    if (this._picking === 'arrival' || this._picking === 'look') return 0
    if (!this._picking) return this._context_handle.measure(Gtk.Orientation.VERTICAL, -1)[1]
    // Both measures include the margins.
    const [, natural] = this._pick_banner.measure(Gtk.Orientation.HORIZONTAL, -1)
    const room = this.get_width()
    const width = room > 0 ? Math.min(natural, room) : natural
    return this._pick_banner.measure(Gtk.Orientation.VERTICAL, width)[1]
  }

  get rosterChip(): RosterChip {
    return this._rosterChip
  }

  get recentTiles(): RecentTiles {
    return this._recent_tiles
  }

  /**
   * On a phone what one can do with the picked thing stands above the tools while
   * `name` is that of a placement (REDESIGN § 5.4). No sheet opens: the point is
   * that the map stays visible. Elsewhere the inspector says all of it.
   */
  setPlacementSelected(name: string | null, isDoor = false): void {
    this._selectionName = name
    this._selection_label.set_label(name ?? '')
    // There is no room for a fifth button, and of a door one asks more often where it leads.
    this._door_button.set_visible(isDoor)
    const wasDoor = this._selectionIsDoor
    this._selectionIsDoor = isDoor
    this._applySelectionVerbs()
    if (isDoor === wasDoor) return
    this._buildPlacementMenu()
  }

  /** A house on the map has no name and no page: on a phone all of a thing stands above the tools but "Edit". */
  setHouseMarked(isMarked: boolean): void {
    this._isHouseMarked = isMarked
    this._applySelectionVerbs()
  }

  private _applySelectionVerbs(): void {
    const isFree = !this._playing && !this._picking && !this.sheetOpen
    const isThing = this._selectionName !== null
    this._selection_verbs.set_visible(this._layout === 'phone' && isFree && (isThing || this._isHouseMarked))
    this._edit_button.set_visible(isThing)
    this._fitSelection()
    this._stackLowerEdge()
  }

  /**
   * A name cut to a stroke or two says nothing, so it is all or not at all. With large text
   * Copy gives way to the words beside it: it is in the menu of a long press too.
   */
  private _fitSelection(): void {
    const needs = (child: Gtk.Widget): number => {
      const [, natural] = child.measure(Gtk.Orientation.HORIZONTAL, -1)
      return natural
    }
    let room = this._ladder.get_width() - 2 * this._selection_verbs.get_margin_start()
    for (let child = this._selection_verbs.get_first_child(); child; child = child.get_next_sibling()) {
      if (child !== this._selection_label && child !== this._copy_button) room -= needs(child)
    }
    // Not tried by showing it: that asks for the next layout, and each layout comes here.
    const copyNeeds = needs(this._delete_button)
    const isAny = this._selectionName !== null || this._isHouseMarked
    const hasCopy = isAny && !this._selectionIsDoor && room >= copyNeeds
    if (hasCopy) room -= copyNeeds
    if (this._copy_button.get_visible() !== hasCopy) this._copy_button.set_visible(hasCopy)
    // The label itself measures 0 while it is hidden: it would fit, be shown, not fit, and so on for ever.
    const label = this._selection_label
    const [nameWidth] = label.create_pango_layout(this._selectionName ?? '').get_pixel_size()
    const nameNeeds = nameWidth + NAME_EDGE_PX
    const hasName = this._selectionName !== null && room >= nameNeeds
    if (this._selection_label.get_visible() !== hasName) this._selection_label.set_visible(hasName)
  }

  /** Above the tools the verbs, above them undo and the button that holds the world: what each stands on follows the letters. */
  private _stackLowerEdge(): void {
    let bottom = EDGE_PX
    for (const bar of [this._tools_bar_slot_phone, this._selection_verbs, this._history_bar_slot_phone]) {
      if (bar.get_margin_bottom() !== bottom) bar.set_margin_bottom(bottom)
      const [, natural] = bar.measure(Gtk.Orientation.VERTICAL, -1)
      const needs = bar.get_visible() ? Math.max(0, natural - bar.get_margin_bottom()) : 0
      bottom += needs
      if (bar === this._selection_verbs) this._floating_play.holdLift = needs
    }
  }

  /** Undo is gone while it could do nothing; it keeps its place as long as Redo stands beside it. */
  private _applyHistory(): void {
    const canRedo = this._redo_button.get_sensitive()
    this._redo_button.set_visible(canRedo)
    this._history_bar.set_visible(canRedo || this._undo_button.get_sensitive())
  }

  /** The recent tiles are the first row of the sheet's Brush page. */
  private _applyRecentTiles(): void {
    this._recent_tiles.set_visible(this.sheetPage === 'brush' && this._recent_tiles.hasBrushes)
  }

  /** The box the engine canvas fills — what a tip about the map points at. */
  get canvasHolder(): Gtk.Widget {
    return this._engine_holder
  }

  get floatingPlay(): FloatingPlay {
    return this._floating_play
  }

  /**
   * Where the tools, the verbs of the selection, the context pill and the Play / Stop button lie on the canvas, in
   * its pixels; none while unmapped.
   */
  get coveredAreas(): readonly UiRect[] {
    return this._coveredAreas
  }

  private _updateCoveredAreas(): void {
    const bars = [this._tools_bar_slot_phone, this._selection_verbs]
    const shown = this.get_mapped() ? [this._editing_handle, this._context_handle, this._floating_play, ...bars] : []
    const areas = shown.flatMap((widget): UiRect[] => {
      const [known, bounds] = widget.compute_bounds(this._engine_holder)
      if (!known || !widget.get_visible() || bounds.get_width() <= 0) return []
      return [{ x: bounds.get_x(), y: bounds.get_y(), width: bounds.get_width(), height: bounds.get_height() }]
    })
    if (JSON.stringify(areas) === JSON.stringify(this._coveredAreas)) return
    this._coveredAreas = areas
    this.emit('covered-areas-changed')
  }

  /**
   * Whether the phone sheet is expanded over the canvas. Only phone
   * layout can open it (`set_can_open`), so this is `false` at every
   * wider rung — where the brush lives in a popover instead.
   */
  get sheetOpen(): boolean {
    return this._detents.detent !== 'peek'
  }

  /**
   * Collapse the sheet back to its peek bar, and say whether there was
   * anything to collapse. Step 2 of the back order (REDESIGN.md § 3.4).
   *
   * ONE step, straight to Peek, even from Full: back has a pinned order
   * (`resolveBackStep`), and a stepwise Full → Half → Peek would put two
   * back presses where the smoke scenario and the docs count one.
   */
  collapseSheet(): boolean {
    if (this._detents.detent === 'peek') return false
    this._detents.setDetent('peek')
    return true
  }

  get layout(): SceneEditorLayout {
    return this._layout
  }

  get stage(): ChromeStage {
    return this._stage ?? 'tight'
  }

  /**
   * Written by the `Adw.BreakpointBin` in the template, never by hand.
   * One property is the whole ladder contract: `chrome-stages.ts` turns
   * it, the layout and the runtime state into every `visible` flag.
   */
  set stage(value: ChromeStage) {
    if (this._stage === value || !CHROME_STAGES.includes(value)) return
    this._stage = value
    this._applyVisibility()
    this.notify('stage')
  }

  get fullView(): boolean {
    return this._fullView ?? false
  }

  set fullView(value: boolean) {
    if (this._fullView === value) return
    this._fullView = value
    this._updateCursorCaption()
    this._floating_play.showMenu = value
    this._updateOverflowMenu()
    this.notify('full-view')
  }

  /** How many can play the game together. */
  set players(value: number) {
    if (this._players === value) return
    this._players = value
    this._floating_play.players = value
    this._updateOverflowMenu()
  }

  get mapName(): string {
    return this._mapName ?? ''
  }

  set mapName(value: string) {
    if (this._mapName === value) return
    this._mapName = value
    this.notify('map-name')
    this._mapSwitcher.mapName = value
    if (this._ladder) this._applyVisibility()
  }

  /** The project's maps for the name's list, in the order to show them. */
  setMaps(maps: readonly SwitcherMap[], currentId: string, resource: GameProjectResource | null): void {
    this._mapSwitcher.setMaps(maps, currentId, resource)
    this._updateOverflowMenu()
  }

  /** The name of the music the map plays, empty for none: its entry in the "⋯" says it. */
  setMusicName(name: string): void {
    if (name === this._musicName) return
    this._musicName = name
    this._updateOverflowMenu()
  }

  /** What the light of the map is called, for the entry next to the music. */
  setMoodName(name: string): void {
    if (name === this._moodName) return
    this._moodName = name
    this._updateOverflowMenu()
  }

  get brushLabel(): string {
    return this._brushLabel ?? ''
  }

  set brushLabel(value: string) {
    if (this._brushLabel === value) return
    this._brushLabel = value
    // The ladder hides this label at the narrower rungs, so the same
    // sentence is also the badge button's tooltip and the badge's
    // accessible name — the three facts stay reachable at every width and
    // to a screen reader. (`chrome-stages.ts` owns which rungs; naming a
    // width here would be a fifth place for it to drift.)
    this._badge_button.set_tooltip_text(value)
    this._badge.setAccessibleLabel(value)
    this.notify('brush-label')
    // After the notify: the label binding has to carry the new text before
    // the ladder measures the pill, or it reads the previous sentence.
    if (this._ladder) this._applyVisibility()
  }

  get cursorText(): string {
    return this._cursorText ?? ''
  }

  set cursorText(value: string) {
    if (this._cursorText === value) return
    this._cursorText = value
    this._updateCursorCaption()
    this.notify('cursor-text')
  }

  /**
   * The caption and the history pill want the same bottom-left corner.
   * The pill wins there: on phone the corner is the one a thumb owns,
   * and a tile readout needs a hovering pointer, which touch has not
   * got. A stray motion event from a tap would otherwise raise the
   * caption straight on top of Undo.
   */
  private _updateCursorCaption(): void {
    this._cursor_caption.set_visible(this._fullView && this._cursorText !== '' && this._layout !== 'phone')
  }

  get firstSteps(): FirstStepsCard {
    return this._first_steps
  }

  /** The task of the first steps to show, `null` for none. */
  setFirstStepsTask(task: FirstStepsTask | null): void {
    this._first_steps.task = task
    this._applyFirstSteps()
  }

  /** The card gives way to a run, to a pick and to the sheet, which leaves too little map for both. */
  private _applyFirstSteps(): void {
    const { task } = this._first_steps
    this._first_steps.set_visible(task !== null && !this._playing && !this._picking && !this.sheetOpen)
    // The whole width only for words: beside the pill the map stays paintable.
    const wide = this._layout === 'phone' && task !== null && !task.folded
    this._first_steps.set_halign(wide ? Gtk.Align.FILL : Gtk.Align.START)
    this._fitFirstSteps()
  }

  private _fitFirstSteps(): void {
    const room = this._ladder.get_width() - 2 * this._first_steps.get_margin_start()
    if (room > 0 && this._first_steps.get_visible()) this._first_steps.fitInto(room)
  }

  get backButton(): Gtk.Widget {
    return this._back_button
  }

  /** The selection's "Edit" on a phone. */
  get editButton(): Gtk.Widget {
    return this._edit_button
  }

  get inspectorToggle(): Gtk.Widget {
    return this._inspector_toggle
  }

  /** Show `zoom` in the transient bottom-centre readout. */
  setZoom(zoom: number): void {
    this._zoom_osd.setZoom(zoom)
  }

  /** Say what an undo or redo of the person at this screen just did. `who`: the friend it found the work of. */
  showHistoryStep(
    direction: 'undo' | 'redo',
    { command, changed }: { command: Pick<Command, 'kind' | 'payload'>; changed: boolean },
    who: string | null = null,
  ): void {
    if (!changed) {
      const [byFriend, plain] = {
        // Translators: %s is a friend who builds along.
        undo: [_('%s changed this. Nothing was undone.'), _('This is different now. Nothing was undone.')],
        // Translators: %s is a friend who builds along.
        redo: [_('%s changed this. Nothing was redone.'), _('This is different now. Nothing was redone.')],
      }[direction]
      const nothing = who === null ? plain : byFriend.replace('%s', () => who)
      this._undo_osd.say(nothing, UNDO_OSD_SENTENCE_MS)
      return
    }
    const msgid = commandWords(command)
    if (!msgid) return
    const sentence = direction === 'undo' ? _('Undid: %s') : _('Redid: %s')
    this._undo_osd.say(sentence.replace('%s', () => _(msgid)))
  }

  /** Say in a sentence of its own what an undo or redo did, or why it did nothing. */
  sayStep(sentence: string): void {
    this._undo_osd.say(sentence, UNDO_OSD_SENTENCE_MS)
  }

  /** The tile under the pointer; `null, null` clears the caption. */
  setCursorTile(tileX: number | null, tileY: number | null): void {
    this.cursorText = tileX == null || tileY == null ? '' : `${tileX}, ${tileY}`
  }

  /**
   * Reflect the `win.play` state. On phone the bar and the FAB give way
   * to the runtime: the canvas grows to the full window and the context
   * pill becomes Stop · Restart, because during a Live Run the finger is
   * the joystick, not a brush.
   *
   * `true` again is a run that began anew (Restart).
   */
  setPlaying(playing: boolean): void {
    this._playing = playing
    this._floating_play.playing = playing
    // An open sheet rests over the lower half of the canvas — exactly
    // where the run's joystick and action button sit, so a run started
    // from Half had controls drawn behind the brush palette. Collapsing
    // is enough: `bottomBar` then takes the peek bar away too.
    if (playing) {
      this._stepBack.comeBack()
      this.collapseSheet()
      this._zoom_osd.dismiss()
    }
    this._applyVisibility()
    this._applyFollowBanner()
    if (playing) {
      this._mapKeys.end()
      this._runFocus.begin(this._window())
    } else {
      this._runFocus.end()
      this._mapKeys.watch(this._window())
    }
  }

  /**
   * The person here has the tools in a run that goes on, alone or with friends at other
   * devices, or has them no more (`null`). Beside {@link setPlaying}, which is `false` for
   * as long as they build: the chrome is the editor's, with what `builtInRun` adds.
   */
  setBuiltInRun(who: BuiltRun | null): void {
    if (who === this._builtInRun) return
    this._builtInRun = who
    this._applyVisibility()
    this._updateOverflowMenu()
  }

  /** What the arrow keys move on the map, `null` without one. */
  setMapCursor(host: MapCursorHost | null): void {
    this._mapKeys.host = host
  }

  /** The window the editor is shown in; `null` while it is not. */
  private _window(): Gtk.Window | null {
    const root = this.get_mapped() ? this.get_root() : null
    return root instanceof Gtk.Window ? root : null
  }

  /**
   * Say what the next tap on the map means, or `null` when it means what
   * the tool says again: a place (§6.2), a stop of the round or the next
   * piece of the way that is being drawn. Every other affordance goes and the banner
   * is what is left (`chromeFlags`' `picking`).
   *
   * Only the chrome — the tap itself is the engine's (the pending
   * components on this scene, consumed ahead of the tool lookup), which
   * is why this is a plain setter and not a mode the widget could get out
   * of step with: the host arms and clears both together.
   *
   * The sheet collapses for the same reason a run collapses it — it
   * rests over the lower half of the canvas, which is half the tiles the
   * person is being asked to point at.
   */
  setPicking(picking: PickKind | null): void {
    if (this._picking === picking) return
    this._picking = picking
    if (picking) {
      const drawing = picking === 'round' || picking === 'way'
      this._pick_icon.set_from_icon_name(drawing ? 'route-symbolic' : 'map-symbolic')
      this._pick_label.set_label(this._pickWords(picking))
      this._pick_cancel.set_label(drawing ? _('Done') : _('Cancel'))
      this._pick_undo.set_visible(drawing)
      this._setPickNote(null)
      this._detentBeforePick = this._detents.detent
      this.collapseSheet()
    }
    this._applyFollowBanner()
    this._applyVisibility()
  }

  private _pickWords(picking: PickKind): string {
    switch (picking) {
      case 'round':
        return forInput(this, { mouse: _('Click to set or remove a stop.'), finger: _('Tap to set or remove a stop.') })
      case 'way':
        return forInput(this, {
          mouse: _('Click where the walk goes next.'),
          finger: _('Tap where the walk goes next.'),
        })
      case 'look':
        return forInput(this, { mouse: _('Click where the camera looks'), finger: _('Tap where the camera looks') })
      case 'arrival':
        return forInput(this, { mouse: _('Click where the hero arrives'), finger: _('Tap where the hero arrives') })
    }
  }

  /** Pull the sheet out as far as it was before the question on the map covered it up. */
  reopenSheet(): void {
    if (this._layout === 'phone') this._detents.setDetent(this._detentBeforePick)
  }

  /** Whether the next tap on the map answers a question. */
  get picking(): boolean {
    return this._picking !== null
  }

  /** Explain the crosses on the map while a round is drawn: `count` of its stops are out of reach. */
  setMissedStops(count: number): void {
    this._setPickNote(count > 0 ? _('Stops with a cross are blocked.') : null)
  }

  /** Say what the next tap does to the way that is being drawn, and what came of the last one. */
  setWay({ who, needsStart, problem }: DrawnWay): void {
    const named = forInput(this, { mouse: _('Click where %s walks next.'), finger: _('Tap where %s walks next.') })
    const start = forInput(this, { mouse: _('Click where the walk starts.'), finger: _('Tap where the walk starts.') })
    this._pick_label.set_label(
      needsStart ? start : who === null ? this._pickWords('way') : named.replace('%s', () => who),
    )
    const notes = { 'no-way': _('There is no way to that place.'), 'too-far': _('That is too far for one walk.') }
    this._setPickNote(problem && notes[problem])
  }

  private _setPickNote(note: string | null): void {
    this._pick_note.set_visible(note !== null)
    this._pick_note.set_label(note ?? '')
  }

  /**
   * Say whose camera this is, or `null` for the person's own.
   *
   * A name and not a peer id: the banner is the only place that says
   * why the map is moving by itself, and "Following 7f3a-91c2" says
   * nothing. The host resolves the name from the live roster and
   * re-sends it when that roster changes, so a rename follows.
   *
   * `away`: where they are when the camera cannot go along. Without a word
   * the map would just stand still.
   */
  setFollowing(name: string | null, away: FollowedAway | null = null): void {
    const label = name && followLabel(name, away)
    if (this._following === label) return
    this._following = label
    if (label) this._follow_label.set_label(label)
    this._applyFollowBanner()
  }

  /**
   * One slot, two banners: the pick wins.
   *
   * Picking already clears the rest of the chrome, and it is the state
   * with a deadline — the person was sent to this map to point at one
   * tile. Following survives underneath and reappears on the tap.
   */
  private _applyFollowBanner(): void {
    const shown = this._following !== null && !this._picking && !this._playing
    this._follow_banner.set_visible(shown)
    // The card has the same row under the pills: it makes way.
    this._first_steps.set_margin_top(shown ? UNDER_FOLLOW_BANNER_PX : UNDER_PILLS_PX)
  }

  /** A sheet over the whole map covers the banner too, and Stop has to stay in reach. */
  private _placeFollowBanner(): void {
    const isCovered = this._layout === 'phone' && this._detents.detent === 'full'
    reparent(this._follow_banner, isCovered ? this._follow_slot_sheet : this._follow_slot_map)
    // On the banner and not on its place, which must take no room while empty.
    this._follow_banner.set_margin_bottom(isCovered ? SHEET_GAP : 0)
  }

  /**
   * The whole wide↔phone switch. Five steps, two of which move a small,
   * GL-free widget between two slots; the sheet and the canvas never
   * move, so the Excalibur loop never sees an unroot.
   *
   * The three editor pages are NOT moved here — the shell owns that set
   * and hosts it from `inspector-collapsed` (`EditorPages.host`), which
   * is the same signal this method follows.
   */
  setLayout(layout: SceneEditorLayout): void {
    if (this._layout === layout) return
    this._layout = layout
    const phone = layout === 'phone'

    // 1. The tools and undo: at the top beside the name ↔ at the lower edge.
    reparent(this._tools_bar, phone ? this._tools_bar_slot_phone : this._tools_bar_slot_top)
    reparent(this._history_bar, phone ? this._history_bar_slot_phone : this._history_bar_slot_top)
    this._placeTools()
    // 2. On wide the tools stand behind the name of the map, and Play has room for its word.
    this._mapSwitcher.keepsWidth = !phone
    this._floating_play.isNarrow = phone
    // 3. The sheet stops being inert.
    // `can-open` only refuses gestures: an open sheet would stay up, emptied of its pages.
    if (!phone) this.collapseSheet()
    this._bottom_sheet.set_can_open(phone)
    // 4. Which buttons the bars carry, from `chrome-stages.ts`.
    this._applyVisibility()
    this._updateCursorCaption()
    this._updateOverflowMenu()
  }

  /**
   * A window with little height, as a phone on its side. `beside` is the place of the tools in
   * the open panel, `null` while it is shut: the map beside it is too narrow for them.
   */
  setLow(low: boolean, beside: Adw.Bin | null): void {
    this._low = low
    this._toolsBeside = beside
    // Beside the panel a phone on its side has less than one held upright.
    this._ladder.width_request = low ? LOW_CANVAS_FLOOR_PX : CANVAS_FLOOR_PX
    // Beside the open panel the middle is below Play.
    this._zoom_osd.set_halign(low ? Gtk.Align.START : Gtk.Align.CENTER)
    this._zoom_osd.set_margin_start(low ? 12 : 0)
    this._placeTools()
    this._applyVisibility()
  }

  /** The one tool group: in its bar or in the open panel. Four tools where it is small. */
  private _placeTools(): void {
    const phone = this._layout === 'phone'
    reparent(this._toolGroup, phone ? this._tools_slot : (this._toolsBeside ?? this._tools_slot))
    this._toolGroup.phone = phone || this._low
  }

  /** 44 px sideways, too, where fingers are at work. */
  private _applyFinger(): void {
    const isTouched = this._layout === 'phone' || this._low || hasTouchscreen(this)
    if (isTouched) this.add_css_class('by-finger')
    else this.remove_css_class('by-finger')
  }

  private _applyVisibility(): void {
    this._applyFinger()
    const canvas = this._ladder.get_width()
    // The pill's real natural width, not the table's estimate: a roster
    // of three is wider than a roster of one, and the ladder has to know.
    //
    // Measured only while the roster slot is VISIBLE, and remembered:
    // `tight` is the rung that hides the slot, so measuring there would
    // report a pill short of a chip, promote the rung, put the slot
    // back, and widen the pill again — the chrome would flip between
    // two rungs forever instead of settling. `CONTEXT_PILL_PX` is the
    // fallback until the first measurement lands.
    //
    // The price is a reading that can be one roster out of date: if
    // someone leaves while the slot is hidden, the ladder keeps the
    // wider figure until the canvas grows enough to show the slot
    // again. That errs toward the narrower rung, which fits either way.
    if (this._roster_slot.get_visible()) {
      const measured = this._context_pill.get_preferred_size()[1]?.width ?? 0
      if (measured > 0) this._contextPillPx = measured
    }
    const contextPill = this._contextPillPx > 0 ? this._contextPillPx : CONTEXT_PILL_PX
    // The bin proposes a rung from the canvas width, and this demotes
    // further for a wider context pill. Before the first allocation `canvas` is 0, which lands
    // on `tight` — the right floor to start from.
    // The editing pill is measured too, rung by rung: its width follows
    // the language and the brush sentence, which no table can know.
    const livePillPx = (candidate: ChromeStage): number => this._editingPillPx(candidate)
    const editing = !this._playing && !this._picking
    const stage =
      this._layout === 'phone'
        ? this._stage
        : effectiveStage(this._stage, canvas, contextPill, editing ? livePillPx : undefined)
    const flags = chromeFlags(stage, this._layout, this._playing, this._picking !== null)
    this._applyFlags(this._builtInRun && editing ? builtInRun(flags, this._layout, this._builtInRun) : flags)
    // Phone: the map's name ends before the context pill and ellipsizes.
    const reserved = this._context_pill.get_preferred_size()[1]?.width ?? 0
    this._editing_handle.set_margin_end(this._layout === 'phone' ? reserved + 2 * this._context_handle.margin_end : 0)
    if (!this._playing && !this._picking) this._updateOverflowMenu()
  }

  /**
   * The editing pill's natural width at each rung, read off the real
   * widget: each rung's wide-layout flags are applied, the pill measured,
   * and the current state put back. It needs no canvas of any width —
   * only a rooted widget, so its CSS resolves — which is what lets
   * `phone-chrome.probe.spec.ts` check `STAGE_EDITING_PILL_PX` on any
   * display. The ladder itself still reasons with that table; measuring
   * here at startup and dropping the table is tracked in TODO.md.
   */
  measureEditingPillWidths(): Record<ChromeStage, number> {
    const widths = {} as Record<ChromeStage, number>
    for (const stage of CHROME_STAGES) widths[stage] = this._editingPillPx(stage)
    this._applyVisibility()
    return widths
  }

  /** With undo and redo, whether they are there now or not: else the tools would move when they come. */
  private _editingPillPx(stage: ChromeStage): number {
    this._applyFlags(chromeFlags(stage, 'wide', false))
    for (const part of [this._history_bar, this._undo_button, this._redo_button]) part.set_visible(true)
    const [, natural] = this._editing_pill.measure(Gtk.Orientation.HORIZONTAL, -1)
    this._undo_button.set_visible(true)
    this._applyHistory()
    return natural
  }

  /** Make one visible set real — every flag `chromeFlags` names, on its widget. */
  private _applyFlags(f: ChromeFlags): void {
    this._editing_handle.set_visible(f.editingPill)
    this._mapSwitcher.set_visible(f.backLabel)
    this._badge_label.set_visible(f.badgeLabel)
    // Four of them fit at every rung, and with the panel open they are not in the pill at all.
    this._toolGroup.set_visible(f.toolGroup || (this._low && f.editingPill))
    this._toolGroup.showLabels = f.toolLabels
    for (const slot of [this._tools_bar_slot_phone, this._history_bar_slot_phone])
      slot.set_visible(this._layout === 'phone' && f.editingPill && !this.sheetOpen)
    this._applyHistory()

    this._stop_button.set_visible(f.stopButton)
    this._stop_for_all_button.set_visible(f.stopForAllButton)
    this._restart_button.set_visible(f.restartButton)
    this._memory_button.set_visible(f.memoryButton)
    this._window_controls.set_decoration_layout(f.closeButton ? null : withoutClose(sessionDecorationLayout()))
    this._overflow_button.set_visible(f.overflowButton)
    this._inspector_toggle.set_visible(f.inspectorToggle)
    // The chip is always visible in itself (solo it is the invite
    // affordance), so what the ladder takes away at `tight` is its
    // SLOT, not the chip: hiding the chip would make `rosterChip`'s own
    // visibility mean two different things — "nobody is here" and "the
    // canvas is too narrow" — and the smoke driver reads it to prove
    // the template resolved a chip at all.
    // The open panel of a low window leaves the map no room for two whole pills. The badge
    // only opens that panel, and who is here is seen again as soon as it is shut.
    const isBesidePanel = this._toolsBeside !== null
    this._roster_slot.set_visible(f.overflowButton && !isBesidePanel)
    // All that would be left is an empty bar.
    this._tools_bar_slot_top.set_visible(this._layout === 'wide' && !isBesidePanel)
    this._history_bar_slot_top.set_visible(this._layout === 'wide')

    this._pick_banner.set_visible(f.pickBanner)
    // At 360 px the words need its place.
    this._pick_icon.set_visible(this._layout === 'wide')
    // All a pick leaves in the pill is the close button, and that only where the
    // window ends at it. On a phone the banner needs the width.
    const isPillEmpty = this._layout === 'phone' || this._inspector_toggle.get_active()
    this._context_handle.set_visible(!f.pickBanner || !isPillEmpty)

    this._floating_play.set_visible(f.playFab)
    this._floating_play.showsHold = f.holdButton
    // Its own overlay child above the canvas, because GTK draws a
    // widget's border under its children and the engine fills the
    // backdrop — and because a border on the backdrop would shrink the
    // engine's allocation by 4 px at Play, handing the GL area a resize
    // (and the canvas a different whole-pixel zoom) for a decoration.
    this._run_frame.set_visible(f.runBorder)
    this._undo_osd.set_margin_bottom(UNDO_OSD_MARGIN_PX[this._layout])
    this._zoom_osd.set_margin_bottom(ZOOM_OSD_MARGIN_PX[this._layout])
    this._applySelectionVerbs()
    this._applyFirstSteps()
    this._applyToastClearance()
  }

  /**
   * Lift the window's toasts clear of the tools and undo, and in a run clear
   * of the buttons the game draws for the thumb. The class has to
   * sit on the WINDOW: `Adw.ToastOverlay` is this widget's ancestor
   * (`application-window.blp`), so a selector rooted here could never
   * reach a toast. Found the hard way — a toast raised during the
   * measurement round rendered on top of the tool chooser.
   */
  private _applyToastClearance(): void {
    const root = this.get_root()
    // The layout is set before the first map is open, when nothing here is on screen.
    if (!root || !this.get_mapped()) return
    // Follows the bars, not the layout: a pick has none, and a toast lifted clear of
    // nothing floats for no reason.
    // Nor while the sheet is up: it hides that row, and a lifted toast would lie on its controls.
    const wanted = this._layout === 'phone' && !this._playing && !this._picking && !this.sheetOpen
    if (wanted) root.add_css_class('sheet-peeking')
    else root.remove_css_class('sheet-peeking')
    if (this._layout === 'phone' && this._playing) root.add_css_class('phone-run')
    else root.remove_css_class('phone-run')
  }

  vfunc_map(): void {
    super.vfunc_map()
    // The root is only reachable once this widget is in a window, so the
    // class is (re-)applied here rather than only from `setLayout`.
    this._applyToastClearance()
    // Every resize, and every pill that comes, goes or grows, is a layout of the window.
    // GTK did its own part in an earlier handler. `vfunc_size_allocate` would not do:
    // `Adw.Bin` has a layout manager, so GTK never calls it.
    const surface = this.get_native()?.get_surface()
    if (surface) this._signals.connect(surface, 'layout', () => this._onLayout())
    this._onLayout()
    this._signals.onEnd(onInputChanged(() => this._updateOverflowMenu()))
    this._updateOverflowMenu()
    if (this._playing) this._runFocus.watch(this._window())
    else this._mapKeys.watch(this._window())
  }

  private _onLayout(): void {
    this._detents.followCanvas()
    this._updateCoveredAreas()
    this._fitSelection()
    this._fitFirstSteps()
    this._stackLowerEdge()
  }

  vfunc_unmap(): void {
    // Leaving the scene editor must not leave every other view's toasts
    // floating high up.
    this.get_root()?.remove_css_class('sheet-peeking')
    this.get_root()?.remove_css_class('phone-run')
    // A `set_parent`ed popover is a real child of the overlay and has to
    // be taken off again by hand, or the overlay is finalized with
    // children still attached. Symmetric with the lazy attach in
    // `_popUp`, which re-parents it on the next long press.
    for (const menu of [this._placementMenu, this._groundMenu]) {
      if (!menu.get_parent()) continue
      menu.popdown()
      menu.unparent()
    }
    this._signals.disconnectAll()
    this._runFocus.end()
    this._mapKeys.end()
    super.vfunc_unmap()
    this._updateCoveredAreas()
  }

  /**
   * The placement context menu's model. Every action is stateless and
   * reads the current selection, the same contract as `win.undo`: the
   * long press sets the selection before the menu opens, so nothing has
   * to be carried in an action target. The same four verbs make up the
   * phone selection bar ({@link setPlacementSelected}) — one set of
   * actions, two surfaces.
   *
   * Rebuilt whenever the selection changes between a door and anything
   * else, because "Goes to…" (REDESIGN § 5.5) is the one entry that is
   * not always there: a thing with no teleport component has no
   * destination to set, and an entry that answers nothing is worse than
   * an entry that is absent. Five appends, so rebuilding is cheaper
   * than a `Gio.Menu` section swapped in and out.
   */
  private _buildPlacementMenu(): void {
    const model = new Gio.Menu()
    model.append(_('Edit'), 'win.edit-placement')
    model.append(_('Copy'), 'win.copy-placement')
    model.append(_('Move'), 'win.move-placement')
    // No "›": the entry opens a dialog, and §5.5's chevron described a
    // submenu the flow does not use.
    if (this._selectionIsDoor) model.append(_('Goes to…'), 'win.door-target')
    // Whoever hosts this knows whether the chosen thing can be, and switches the action off for one that cannot.
    model.append_item(whenItCan(_('Can be carried'), 'win.carry-placement'))
    model.append(_('Delete'), 'win.delete-placement')
    this._placementMenu.set_menu_model(model)
  }

  /**
   * The "⋯" menu — a fixed list, rebuilt only when the tier or the
   * layout changes. It never contains undo, redo, back or a tool: the bar it
   * replaces rebuilt its menu from button visibility so the two could
   * never disagree, which is machinery this design does not need
   * because the menu's items are never buttons.
   *
   * It also carries the app's primary menu. The map editor shows no
   * shell navigation (REDESIGN.md § 3.3), so the context pill is its
   * only header end, and this is the only door — at every width, not
   * just on phone as it was while the mode rail still existed.
   */
  private _updateOverflowMenu(): void {
    const phone = this._layout === 'phone'
    const finger = usesFinger(this)
    const root = new Gio.Menu()

    if (!this._playing && !this._picking) {
      const find = new Gio.Menu()
      find.append(_('Find in the game…'), 'win.find')
      find.append_item(whenItCan(_('Proposals of the assistant'), 'win.show-proposals'))
      root.append_section(null, find)
    }

    const view = new Gio.Menu()
    view.append(_('Show grid'), 'win.toggle-grid')
    view.append(_('Dim other layers'), 'win.toggle-transparency')
    // Also reachable from the tileset sheet (REDESIGN.md § 6.5); both
    // drive `win.toggle-walls`, so the two controls cannot disagree.
    view.append(_('Show walls'), 'win.toggle-walls')
    // Ungated by the tier: the Layers page no longer carries a Things
    // row, so this is the ONLY way to get hidden Things back — a Simple
    // view that hid the item would hide the things with it.
    view.append(_('Show Things'), 'win.toggle-objects')
    // Translators: a switch for whoever builds in a game that goes on: the map shows everything where it is as the game begins.
    view.append_item(whenItCan(_('Show how it begins'), 'win.show-beginning'))
    root.append_section(null, view)

    const mayEdit = !this._playing && !this._picking
    if (mayEdit) {
      const music = new Gio.Menu()
      const label = this._musicName ? _('Music: %s').replace('%s', () => this._musicName) : _('Music: none yet')
      music.append(label.replaceAll('_', '__'), 'win.map-music')
      // Translators: an entry of a menu that opens the list of moods; %s is the one the map has, like "Night".
      music.append_item(moodItem(this._moodName ? _('Mood: %s').replace('%s', () => this._moodName) : _('Mood…')))
      music.append(_('Ground of the map…'), 'win.map-ground')
      music.append(_('Size of the map…'), 'win.map-size')
      root.append_section(null, music)
    }

    // A canvas too narrow for the name keeps the list of maps here. The run of friends is on this one.
    const maps = this._mapSwitcher.maps
    if (mayEdit && this._builtInRun !== 'with-friends' && !this._mapSwitcher.visible && maps.length > 1) {
      const submenu = new Gio.Menu()
      for (const map of maps) {
        const item = Gio.MenuItem.new(map.name.replaceAll('_', '__'), null)
        item.set_action_and_target_value('win.open-scene-by-id', GLib.Variant.new_string(map.id))
        submenu.append_item(item)
      }
      const section = new Gio.Menu()
      section.append_submenu(_('Go to another map'), submenu)
      root.append_section(null, section)
    }

    const zoom = new Gio.Menu()
    zoom.append(_('Zoom in'), 'win.zoom-in')
    zoom.append(_('Zoom out'), 'win.zoom-out')
    zoom.append(_('Reset zoom'), 'win.zoom-reset')
    // A phone shows a dozen rows: what is about this map stays in sight, the rest is one step further. So is the zoom,
    // for which one has two fingers there.
    const rest = phone ? new Gio.Menu() : root
    rest.append_section(null, zoom)

    const play = new Gio.Menu()
    play.append(_('Play from start'), 'win.play-from-start')
    // With friends in, a phone has no room for it here, and the arrow beside Play has it as well.
    if (severalCanPlay(this._players) && this._builtInRun !== 'with-friends')
      play.append(playAsSeveral(this._players), 'win.play-as-several')
    // Translators: "Make together" is building a game with a friend, in a game that several can also play together.
    play.append(severalCanPlay(this._players) ? _('Make together…') : _('Together…'), 'win.share-session')
    root.append_section(null, play)
    if (this._builtInRun === 'with-friends') {
      // On a phone the only way: a button would lie where Stop was a moment ago (`builtInRun`).
      const end = new Gio.Menu()
      end.append(_('Stop the game for everyone'), 'win.stop-for-all')
      root.append_section(null, end)
    }
    if (phone) {
      const more = new Gio.Menu()
      more.append_submenu(_('More'), rest)
      root.append_section(null, more)
    }

    // The primary menu's own sections, in its order.
    const project = new Gio.Menu()
    project.append(_('All my games'), 'win.open-recent-projects')
    project.append(_('Join a game…'), 'win.join-session')
    project.append(_('Close Project'), 'win.close-project')
    rest.append_section(null, project)

    const tier = new Gio.Menu()
    tier.append(_('Full view'), 'app.full-view')
    rest.append_section(null, tier)

    const help = new Gio.Menu()
    if (this._fullView && !phone && !finger) help.append(_('Keyboard shortcuts'), 'win.show-help-overlay')
    help.append(_('Preferences'), 'app.preferences')
    help.append(_('About PixelRPG Maker'), 'app.about')
    rest.append_section(null, help)

    const quit = new Gio.Menu()
    quit.append(_('Quit'), 'app.quit')
    rest.append_section(null, quit)

    this._overflow_button.set_menu_model(finger ? withoutKeys(root) : root)
  }
}

/** An entry that is only there while its action can do something. */
function whenItCan(label: string, action: string): Gio.MenuItem {
  const item = Gio.MenuItem.new(label, action)
  item.set_attribute_value('hidden-when', GLib.Variant.new_string('action-disabled'))
  return item
}

/** What the person's desktop puts into a title bar. */
function sessionDecorationLayout(): string {
  return Gtk.Settings.get_default()?.gtkDecorationLayout ?? ''
}

/** Move `widget` into `slot`, clearing whichever slot currently holds it. */
function reparent(widget: Gtk.Widget, slot: Adw.Bin): void {
  const parent = widget.get_parent()
  if (parent === slot) return
  if (parent instanceof Adw.Bin) parent.set_child(null)
  else parent?.unparent()
  slot.set_child(widget)
}

GObject.type_ensure(SceneEditor.$gtype)
