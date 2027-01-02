import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import type Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { effectiveComponentRegistry, SaveRefusal } from '@pixelrpg/engine'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { bindtextdomain, textdomain } from 'gettext'

import packageStyle from '../../index.css'

import { noteInput } from '../../utils/input-kind.ts'
import type { ChromeStage } from './chrome-stages.ts'
import { EditorPages } from './editor-pages.ts'
import { pumpUntil, solidPaintable, solidPaintableRect } from './pixel-probe.ts'
import { RecentTiles } from './recent-tiles.ts'
import { RECENT_TILES_MAX } from './recent-tiles.geometry.ts'
import { SceneEditor } from './scene-editor.ts'
import { SelectedPage } from './selected-page.ts'
import { StateCard } from './state-card.ts'
import type { TileDescriptor } from './tile-palette.ts'
import { detentHeight } from './sheet-detents.ts'
import { sheetGridOf } from './tile-sheet.geometry.ts'

/**
 * Display-backed measurement of the scene editor's chrome, asked of GTK
 * itself — `measure()` and allocations — rather than read off pixels.
 *
 * The phone half builds a real `PixelRpgSceneEditor` in phone layout at
 * the ladder's own floor width, gives the brush page and the recency
 * strip realistic content, and reports what every part asks for. The
 * defect this exists for: the sheet's Brush page pinned six 54 px
 * palette columns, which is 378 px, and `Adw.BottomSheet` keeps its
 * page and its docked bar in one homogeneous `Gtk.Stack` — so the bar,
 * the canvas and every end-aligned pill were allocated 18 px past a
 * 360 px window with the sheet closed. Nothing in the GTK-free tests
 * could see it, and the breakpoint guard only knows the wide pills.
 *
 * The wide half measures the editing pill's natural width at each rung,
 * so `STAGE_EDITING_PILL_PX` is checked against the widget rather than
 * remembered from a screenshot. GTK-only; the spec loads this lazily.
 */

/** One widget's horizontal demand and what it actually got. */
export interface WidthReport {
  name: string
  min: number
  nat: number
  alloc: number
}

export interface PhoneChromeReport {
  /** The ladder's `width-request` — the narrowest window the editor allows. */
  floorPx: number
  /** The bottom sheet's minimum width: everything below the ladder, bars and page included. */
  sheetMinPx: number
  /** What the sheet was actually allocated at the floor — more than `floorPx` is the overflow. */
  sheetAllocPx: number
  /**
   * Natural HEIGHT of the Ground chip row — the only part of this probe
   * measured on the other axis.
   *
   * The Brush page at Half detent is tight above the sheet and this row
   * is new there (TERRAIN.md § 10.6, risk 6): the chips buy a beginner a
   * palette, but every px they take comes off the sheet, so the price is
   * a number here rather than an impression from a screenshot.
   */
  terrainRowHeightPx: number
  parts: WidthReport[]
  /** Least width of Tiles · Things · Zones in German, the longest words the app ships. */
  germanModeTogglePx: number
  recent: {
    /** Natural width of one swatch button — CSS and `RECENT_BUTTON_PX` must agree. */
    buttonPx: number
    shown: number
    /** Every shown swatch lies inside the strip; a sliced one fails this. */
    allWhole: boolean
  }
}

/** The sentence beside the badge that `STAGE_EDITING_PILL_PX` was measured with. */
const BRUSH_SENTENCE = 'Paint · Ground'
/** A typical map name: the back button carries it, so the pill table is measured with one. */
const MAP_NAME = 'Silver Forest'

const TILE = { r: 60, g: 140, b: 80 }
const OBJECT = { r: 200, g: 120, b: 40 }
/** A sheet wider than a phone: the point is that it pans, not that it fits. */
const SHEET = { columns: 10, rows: 6, spriteWidth: 16, spriteHeight: 16 }
const TILE_COUNT = SHEET.columns * SHEET.rows
const OBJECT_COUNT = 6

/**
 * The UI font every measurement is taken in: GNOME's default since 47
 * (`adwaita-sans-fonts`), which is what the app runs under on the
 * platform the design targets. Pinned because GTK otherwise takes it
 * from the session — a workstation says "Adwaita Sans 11" through the
 * portal, a bare container says "Sans 10" with whatever fontconfig
 * substitutes, and a container with no fonts at all measured the
 * labelled rungs 52 px narrower than the table. With the pin the same
 * widget measures the same everywhere the font is installed (CI
 * installs it), and a missing font shows up as a wrong number rather
 * than as a run that quietly measured something else.
 */
const PROBE_FONT = 'Adwaita Sans 11'

/** One for all calls: a display takes the same one only once. */
let packageStyles: Gtk.CssProvider | null = null

/**
 * Install the package stylesheet, as the app does: without it every
 * button measures at Adwaita's defaults, and the numbers this probe
 * exists for — the 44 px targets, the pill table — are the CSS's doing.
 * After each spec the screen is put back, so every measurement asks for it.
 */
export function loadPackageStyles(): void {
  Adw.init()
  const display = Gdk.Display.get_default()
  if (!display) throw new Error('no display for the package stylesheet')
  Gtk.Settings.get_for_display(display).gtk_font_name = PROBE_FONT
  if (!packageStyles) {
    packageStyles = new Gtk.CssProvider()
    packageStyles.load_from_string(packageStyle)
  }
  Gtk.StyleContext.add_provider_for_display(display, packageStyles, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
}

function report(name: string, widget: Gtk.Widget): WidthReport {
  const [min, nat] = widget.measure(Gtk.Orientation.HORIZONTAL, -1)
  return { name, min, nat, alloc: widget.get_width() }
}

/** `child`'s bounds in `ancestor`'s coordinates, or `null` when not laid out. */
function boundsIn(child: Gtk.Widget, ancestor: Gtk.Widget): Graphene.Rect | null {
  const [ok, rect] = child.compute_bounds(ancestor)
  return ok ? rect : null
}

/**
 * The pages the editor hosts, with realistic content: a full tileset and
 * a few object brushes with a wide sprite.
 *
 * The app owns the page instances and hands them to a layout; the probe
 * does the same so the sheet measures what the app puts in it.
 */
function populate(editor: SceneEditor): EditorPages {
  const pages = new EditorPages()
  pages.host(editor.pageSlots)
  const tile = solidPaintable(16, TILE)
  const tiles: TileDescriptor[] = Array.from({ length: TILE_COUNT }, (_, id) => ({
    id,
    name: `Tile ${id}`,
    paintable: tile,
  }))
  const sheetWidth = SHEET.columns * SHEET.spriteWidth
  const sheetHeight = SHEET.rows * SHEET.spriteHeight
  const pictures = { columns: SHEET.columns, sprites: [{ id: 0, col: 0, row: 0, tags: ['tree'] }] }
  pages.brush.setTilesets([{ id: 'probe', name: 'Probe tiles', pictures }], 'probe')
  pages.brush.setSheet(solidPaintableRect(sheetWidth, sheetHeight, TILE), sheetGridOf(SHEET, sheetWidth, sheetHeight))
  const wide = solidPaintableRect(32, 16, OBJECT)
  pages.brush.setObjectBrushes(
    Array.from({ length: OBJECT_COUNT }, (_, i) => ({ id: `thing-${i}`, name: `Thing ${i}`, paintable: wide })),
  )
  pages.brush.setActivePlane('ground', ['ground', 'hero', 'overlay'])
  // Three brushes with the longest names a starter pack ships, so the
  // row is measured at the width it will really have.
  const patch = Array.from({ length: 9 }, () => tile)
  pages.brush.setTerrains(
    ['Path', 'Water', 'Sand'].map((name) => ({ id: name.toLowerCase(), name, tiles: patch, tilePx: 16 })),
    'path',
  )
  editor.recentTiles.setBrushes([
    { kind: 'terrain', key: 'terrain:path', name: 'Path', tiles: patch, tilePx: 16 },
    ...tiles.slice(0, RECENT_TILES_MAX - 1).map((tile) => ({ kind: 'tile', key: `tile:${tile.id}`, tile }) as const),
  ])
  editor.recentTiles.setActive('terrain:path')
  return pages
}

/** Build the editor in phone layout at its floor width and measure everything below the ladder. */
export function probePhoneChrome(): PhoneChromeReport {
  // The template names libadwaita types, which only `Adw.init()` registers
  // in a bare test process (the app gets it from `Adw.Application`).
  loadPackageStyles()
  const editor = new SceneEditor()
  const floorPx = editor._ladder.width_request
  const window = new Gtk.Window({ default_width: floorPx, default_height: 780, decorated: false })
  window.set_child(editor)
  editor.setLayout('phone')
  const pages = populate(editor)
  window.present()
  pumpUntil(() => editor.get_mapped() && editor._tools_bar.get_width() > 0, 'phone chrome window')

  // The recent tiles are the first row of the sheet, and only an open one lays them out.
  editor.openSheet()
  pumpUntil(() => editor.recentTiles.get_width() > 0, 'the row of recent tiles')
  const page = pages.brush
  const parts: WidthReport[] = [
    report('bottom sheet', editor._bottom_sheet),
    report('tools bar', editor._tools_bar),
    report('  tool group', editor.toolGroup),
    report('  badge button', editor._badge_button),
    report('recent tiles', editor.recentTiles),
    report('brush page', page),
    report('  plane chips and magnifier', page.head),
    report('  layer row', page._layers_button.get_parent() ?? page._layers_button),
    report('  mode toggle', page._mode_toggle),
    report('  tileset chips', page._tileset_row),
    report('  terrain chips', page._terrain_row),
    report('  tile sheet', page._sheet_scroller),
    report('  object palette', page._things._palette),
  ]

  const strip = editor.recentTiles
  const buttons = strip.tileButtons
  const shownButtons = buttons.filter((button) => button.get_child_visible())
  const stripBounds = boundsIn(strip, strip)
  const allWhole =
    stripBounds !== null &&
    shownButtons.every((button) => {
      const b = boundsIn(button, strip)
      return b !== null && b.get_x() >= 0 && b.get_x() + b.get_width() <= stripBounds.get_width()
    })
  for (const [name, label] of Object.entries({ tiles: 'Kacheln', things: 'Dinge', zones: 'Zonen' })) {
    const toggle = page._mode_toggle.get_toggle_by_name(name)
    if (!toggle) throw new Error(`no ${name} toggle on the Brush page`)
    toggle.label = label
  }
  const germanModeTogglePx = page._mode_toggle.measure(Gtk.Orientation.HORIZONTAL, -1)[0]

  const result: PhoneChromeReport = {
    germanModeTogglePx,
    floorPx,
    sheetMinPx: editor._bottom_sheet.measure(Gtk.Orientation.HORIZONTAL, -1)[0],
    sheetAllocPx: editor._bottom_sheet.get_width(),
    // At the floor width, which is where the chips wrap least and the
    // row is tallest.
    terrainRowHeightPx: page._terrain_row.measure(Gtk.Orientation.VERTICAL, floorPx)[1],
    parts,
    recent: {
      buttonPx: buttons[0]?.measure(Gtk.Orientation.HORIZONTAL, -1)[1] ?? 0,
      shown: shownButtons.length,
      allWhole,
    },
  }
  window.destroy()
  return result
}

/** Natural widths of the two wide-layout pills: the editing pill per rung, the context pill solo. */
export interface PillWidths {
  /** `_editing_pill` itself — the box the table names; its handle's margin is `PILL_MARGINS_PX`. */
  editing: Record<ChromeStage, number>
  /** `_context_pill` with nobody else here — `CONTEXT_PILL_PX`. */
  contextSolo: number
}

/**
 * Measure both pills in the wide layout. The window's size does not
 * matter — `measureEditingPillWidths` applies each rung's flags itself,
 * so a display too small for the `roomy` canvas still
 * yields every rung; the widget only has to be rooted for its CSS.
 */
export function probePillWidths(): PillWidths {
  loadPackageStyles()
  // Window controls take their width from the session's decoration layout;
  // pin one close button (the GNOME default) so the measurement is the same everywhere.
  Gtk.Settings.get_default()?.set_property('gtk-decoration-layout', ':close')
  const editor = new SceneEditor()
  editor.brushLabel = BRUSH_SENTENCE
  editor.mapName = MAP_NAME
  const window = new Gtk.Window({ default_width: 1000, default_height: 700, decorated: false })
  window.set_child(editor)
  editor.setLayout('wide')
  populate(editor)
  window.present()
  pumpUntil(() => editor.get_mapped(), 'wide chrome window')

  const editing = editor.measureEditingPillWidths()
  const contextSolo = editor._context_pill.measure(Gtk.Orientation.HORIZONTAL, -1)[1]
  window.destroy()
  return { editing, contextSolo }
}

/** What the sheet asks of a 360 px window once the Selected page holds a gate with a condition and a counter action. */
export interface ConditionWidthReport {
  floorPx: number
  sheetMinPx: number
  sheetAllocPx: number
  /** Every descendant whose own minimum exceeds `floorPx`, outermost first. */
  offenders: WidthReport[]
  /** How many state cards the selected gate showed, and the widest minimum among them. */
  stateCards: number
  stateCardMinPx: number
  /** Game memory's scroll offset after the sheet left it scrolled down and came back; must be 0. */
  scrollAfterSwitchPx?: number
}

function collectStateCards(widget: Gtk.Widget, out: StateCard[]): void {
  if (widget instanceof StateCard) out.push(widget)
  for (let c = widget.get_first_child(); c; c = c.get_next_sibling()) collectStateCards(c, out)
}

function scan(widget: Gtk.Widget, floorPx: number, depth: number, out: WidthReport[]): void {
  // Unseen pages cost nothing; a scroller pans; the recent strip drops swatches that do not fit.
  if (!widget.get_mapped() || widget instanceof RecentTiles) return
  const r = report(
    `${'  '.repeat(depth)}${widget.constructor.name}${widget.get_name() && widget.get_name() !== widget.constructor.name ? `#${widget.get_name()}` : ''}`,
    widget,
  )
  if (r.min > floorPx) {
    const chain: string[] = []
    for (let a = widget.get_parent(); a; a = a.get_parent()) chain.push(a.constructor.name)
    out.push({ ...r, name: `${r.name.trim()} < ${chain.slice(0, 8).join(' < ')} visible=${widget.get_mapped()}` })
  }
  if (widget instanceof Gtk.ScrolledWindow) return
  for (let c = widget.get_first_child(); c; c = c.get_next_sibling()) scan(c, floorPx, depth + 1, out)
}

/** Longest honest content: a counter flag with a long name, a counter action, a state condition. */
export function probeConditionEditor(): ConditionWidthReport {
  const dir = GLib.getenv('GJSIFY_LOCALE_DIR')
  if (dir) {
    bindtextdomain('org.pixelrpg.maker', dir)
    textdomain('org.pixelrpg.maker')
  }
  loadPackageStyles()
  const editor = new SceneEditor()
  const floorPx = editor._ladder.width_request
  const window = new Gtk.Window({ default_width: floorPx, default_height: 780, decorated: false })
  window.set_child(editor)
  editor.setLayout('phone')
  const pages = populate(editor)
  pages.selected.setComponentRegistry(effectiveComponentRegistry({} as never))
  pages.selected.setRefOptions({
    flags: [{ value: 'coins', label: 'Coins collected in the whole village', kind: 'number' }],
  } as never)
  pages.selected.setPlacement({
    placementId: 'p-gate',
    defId: null,
    kind: 'Gate',
    tileX: 3,
    tileY: 4,
    layerName: 'Objects',
    paintable: null,
    baseComponentTypes: [],
    doorTarget: null,
    round: null,
    definition: {
      id: 'gate',
      name: 'Gate',
      components: [
        { type: 'trigger', on: 'walk-onto' },
        { type: 'actions', actions: [{ id: 'a1', type: 'change-counter', flag: 'coins', amount: 1 }] },
      ],
      states: [
        { id: 'open', when: { type: 'counter', flag: 'coins', op: '≥', value: 3 }, components: [] },
        { id: 'shut', components: [] },
      ],
    },
  } as never)
  editor.setPlacementSelected('Gate')
  // A run: the sheet carries the Game memory tab next to Selected, and the resolved state's badge shows.
  editor.memoryMode = true
  pages.selected.setRuntimeStates({ 'p-gate': 'shut' })
  pages.memory.setSections({ game: [], things: [] })
  editor.sheetPage = 'selected'
  window.present()
  pumpUntil(() => editor.get_mapped() && editor._tools_bar.get_width() > 0, 'condition sheet window')
  const offenders: WidthReport[] = []
  scan(editor._bottom_sheet, floorPx, 0, offenders)
  const cards: StateCard[] = []
  collectStateCards(editor._bottom_sheet, cards)
  const result = {
    floorPx,
    stateCards: cards.length,
    stateCardMinPx: Math.max(0, ...cards.map((c) => c.measure(Gtk.Orientation.HORIZONTAL, -1)[0])),
    sheetMinPx: editor._bottom_sheet.measure(Gtk.Orientation.HORIZONTAL, -1)[0],
    sheetAllocPx: editor._bottom_sheet.get_width(),
    offenders,
  }
  window.destroy()
  return result
}

/** The Game memory page at the floor: every kind of row, the longest honest names, the experts group open. */
export function probeGameMemory(): ConditionWidthReport {
  const dir = GLib.getenv('GJSIFY_LOCALE_DIR')
  if (dir) {
    bindtextdomain('org.pixelrpg.maker', dir)
    textdomain('org.pixelrpg.maker')
  }
  loadPackageStyles()
  const editor = new SceneEditor()
  const floorPx = editor._ladder.width_request
  const window = new Gtk.Window({ default_width: floorPx, default_height: 780, decorated: false })
  window.set_child(editor)
  editor.setLayout('phone')
  const pages = populate(editor)
  const long = 'Coins collected in the whole village'
  pages.memory.setSections({
    game: [
      { key: 'coins', flag: 'coins', name: long, kind: 'number', thing: null, value: 12 },
      {
        key: 'met',
        flag: 'met',
        name: 'Has talked to the old fisherman by the lake',
        kind: 'yes-no',
        thing: null,
        value: true,
      },
      {
        key: 'nick',
        flag: 'nick',
        name: 'What the hero is called',
        kind: 'text',
        thing: null,
        value: 'Link of the Lake',
      },
    ],
    things: [
      {
        placementId: 'p1',
        name: 'Treasure chest behind the waterfall',
        tileX: 12,
        tileY: 34,
        rows: [{ key: 'p1/open', flag: 'open', name: 'Opened already', kind: 'yes-no', thing: 'p1', value: false }],
      },
      ...Array.from({ length: 10 }, (_, i) => ({
        placementId: `x${i}`,
        name: `Chest ${i}`,
        tileX: i,
        tileY: 1,
        rows: [
          { key: `x${i}/open`, flag: 'open', name: 'Opened', kind: 'yes-no' as const, thing: `x${i}`, value: false },
        ],
      })),
    ],
  })
  const save = {
    mapName: long,
    playTimeMs: 45_240_000,
    savedAt: '2026-12-23T18:17:00.000Z',
    newer: false,
    failure: null,
  }
  pages.memory.setSaves({
    slots: [
      { ...save, slotId: '1', kind: 'ok', newer: true, failure: SaveRefusal.Busy },
      { ...save, slotId: '2', kind: 'damaged' },
      { ...save, slotId: '3', kind: 'empty' },
      { ...save, slotId: 'auto', kind: 'ok' },
    ],
    target: { slotId: '3', isFree: true },
  })
  editor.setPlaying(true)
  editor.memoryMode = true
  window.present()
  pumpUntil(() => editor.get_mapped(), 'game memory window')
  editor.openSheet()
  pumpUntil(() => editor._bottom_sheet.get_width() > 0, 'game memory sheet')
  const offenders: WidthReport[] = []
  scan(editor._bottom_sheet, floorPx, 0, offenders)
  // Scroll the page down, leave for Selected and come back: the rows must be at the top again.
  const adj = editor._sheet_scroller.get_vadjustment()
  adj.set_value(adj.get_upper())
  editor.sheetPage = 'selected'
  editor.sheetPage = 'memory'
  const result = {
    floorPx,
    sheetMinPx: editor._bottom_sheet.measure(Gtk.Orientation.HORIZONTAL, -1)[0],
    sheetAllocPx: editor._bottom_sheet.get_width(),
    offenders,
    stateCards: 0,
    stateCardMinPx: 0,
    scrollAfterSwitchPx: adj.get_value(),
  }
  window.destroy()
  return result
}

/** The Selected page's natural height with a thing on it, and after that thing is gone. */
export function probeSelectedEmpty(): { filled: number; empty: number } {
  loadPackageStyles()
  const page = new SelectedPage()
  page.setComponentRegistry(effectiveComponentRegistry(undefined))
  const height = () => page.measure(Gtk.Orientation.VERTICAL, 360)[1]
  page.setPlacement({
    placementId: 'p-sign',
    defId: null,
    kind: 'Sign',
    tileX: 1,
    tileY: 2,
    layerName: 'Objects',
    paintable: null,
    baseComponentTypes: [],
    doorTarget: null,
    round: null,
    definition: { id: 'sign', name: 'Sign', components: [{ type: 'trigger', on: 'walk-onto' }] },
  } as never)
  const filled = height()
  page.setPlacement(null)
  return { filled, empty: height() }
}

/** How far down the sheet stands on one thing of the map, on another after it, there after an edit, and on the first again. */
export function probeNextThing(): number[] {
  loadPackageStyles()
  const editor = new SceneEditor()
  const window = new Gtk.Window({ default_width: 360, default_height: 640, decorated: false })
  window.set_child(editor)
  editor.setLayout('phone')
  const pages = populate(editor)
  const page = pages.selected
  page.setComponentRegistry(effectiveComponentRegistry(undefined))
  const show = (id: string | null) =>
    page.setPlacement(
      id === null
        ? null
        : ({
            placementId: id,
            defId: null,
            kind: 'Sign',
            tileX: 1,
            tileY: 2,
            layerName: 'Objects',
            paintable: null,
            baseComponentTypes: [],
            doorTarget: null,
            round: null,
            definition: {
              id,
              name: id,
              components: [
                { type: 'dialogue', lines: ['One', 'Two', 'Three'] },
                { type: 'trigger', on: 'action-button' },
                { type: 'collision' },
              ],
            },
          } as never),
    )
  show('emil')
  editor.sheetPage = 'selected'
  window.present()
  editor.openSheet()
  const adj = editor._sheet_scroller.get_vadjustment()
  pumpUntil(() => page.get_mapped() && adj.get_upper() > adj.get_page_size() + 60, 'the page of a thing')
  adj.set_value(60)
  const places = [adj.get_value()]
  // The same one after an edit, and after nothing was chosen for a while.
  show('emil')
  places.push(adj.get_value())
  show(null)
  show('emil')
  places.push(adj.get_value())
  show('frieda')
  places.push(adj.get_value())
  window.destroy()
  return places
}

/** Whether "Tiles | Things | Zones" stay in sight when the sheet is scrolled down, with each of them open. */
export function probeModesStay(): boolean[] {
  loadPackageStyles()
  const editor = new SceneEditor()
  const window = new Gtk.Window({ default_width: 360, default_height: 640, decorated: false })
  window.set_child(editor)
  editor.setLayout('phone')
  const { brush } = populate(editor)
  window.present()
  editor.openSheet()
  pumpUntil(() => brush.get_mapped() && editor._sheet_scroller.get_height() > 0, 'the brush page')
  const stays = (['tiles', 'things', 'zones'] as const).map((mode) => {
    brush.mode = mode
    return brush._mode_toggle.get_mapped() && brush._mode_toggle.get_ancestor(Gtk.ScrolledWindow.$gtype) === null
  })
  window.destroy()
  return stays
}

/** Whether the Selected page says that nobody sees the way: a path, the same with a picture, a sign. */
export function probeUnseenWay(): boolean[] {
  const page = new SelectedPage()
  page.setComponentRegistry(effectiveComponentRegistry(undefined))
  const step = { type: 'trigger', on: 'walk-onto' }
  const way = { type: 'teleport', targetMapId: 'cave', targetTileX: 1, targetTileY: 1 }
  const picture = { type: 'visual', spriteSetId: 'tiles', spriteId: 3 }
  return [[step, way], [step, way, picture], [step]].map((components) => {
    page.setPlacement({
      placementId: 'p-way',
      defId: null,
      kind: 'Path',
      tileX: 1,
      tileY: 2,
      layerName: 'Objects',
      paintable: null,
      baseComponentTypes: [],
      doorTarget: null,
      round: null,
      definition: { id: 'way', name: 'Path', components },
    } as never)
    return page._unseen_row.visible
  })
}

/** The words of the empty Selected page while the map waits for a thing, for the hero, and for nothing. */
export function probeSelectedAsks(): string[] {
  const page = new SelectedPage()
  const words = () => {
    const found: string[] = []
    const visit = (widget: Gtk.Widget | null): void => {
      if (widget instanceof Adw.StatusPage) found.push(`${widget.get_title()} ${widget.get_description()}`)
      else for (let child = widget?.get_first_child() ?? null; child; child = child.get_next_sibling()) visit(child)
    }
    visit(page)
    return found.join()
  }
  const said: string[] = []
  for (const ask of [{ kind: 'place', name: 'Cat & <dog>' }, { kind: 'arrival' }, { kind: 'marked' }, null] as const) {
    page.setMapAsk(ask)
    said.push(words())
  }
  return said
}

/** What the camera is told the pick bar hides, at the phone floor. */
export function probePickBanner(): { round: number; withNote: number; door: number; pills: number } {
  loadPackageStyles()
  const editor = new SceneEditor()
  const window = new Gtk.Window({ default_width: 360, default_height: 640, decorated: false })
  window.set_child(editor)
  editor.setLayout('phone')
  window.present()
  pumpUntil(() => editor.get_width() > 0, 'pick banner window')
  editor.setPicking('round')
  const round = editor.topInset
  editor.setMissedStops(1)
  const withNote = editor.topInset
  editor.setPicking('arrival')
  const door = editor.topInset
  editor.setPicking(null)
  const pills = editor.topInset
  window.destroy()
  return { round, withNote, door, pills }
}

/**
 * The entries of the "⋯" over a map, how many of them bring their own (empty) keys,
 * and those that are there only while they can do something.
 */
export function overflowMenu(
  finger: boolean,
  music: string,
  layout: 'phone' | 'wide' = 'wide',
): { entries: string[]; noKeys: number; nowAndThen: string[] } {
  noteInput(finger)
  const editor = new SceneEditor()
  editor.setLayout(layout)
  editor.fullView = true
  editor.setMusicName(music)
  const entries: string[] = []
  const nowAndThen: string[] = []
  let noKeys = 0
  const read = (model: Gio.MenuModel | null): void => {
    for (let i = 0; model && i < model.get_n_items(); i++) {
      const label = model.get_item_attribute_value(i, 'label', null)
      if (label) entries.push(label.get_string()[0])
      if (label && model.get_item_attribute_value(i, 'hidden-when', null)) nowAndThen.push(label.get_string()[0])
      if (model.get_item_attribute_value(i, 'accel', null)?.get_string()[0] === '') noKeys++
      read(model.get_item_link(i, 'section'))
    }
  }
  read(editor._overflow_button.get_menu_model())
  return { entries, noKeys, nowAndThen }
}

/**
 * Where the "⋯" of a phone ends when it has all it can have: a list of maps, two who can play and a
 * proposal that waits, and the same for somebody who builds while friends play on, in letters `scale`
 * times as large. GTK makes it higher than the window where it has to, so nobody would see it scroll here.
 */
export function phoneMenuEnd(scale: number): { usual: number; whileOneWaits: number; withFriends: number } {
  const settings = Gtk.Settings.get_default()
  if (!settings) throw new Error('No screen')
  const usualLetters = settings.gtk_xft_dpi
  settings.gtk_xft_dpi = Math.round(96 * Pango.SCALE * scale)
  noteInput(true)
  const { editor, window } = phoneEditor()
  editor.setMaps(
    ['Village', 'Forest'].map((name) => ({ id: name, name })),
    'Village',
    null,
  )
  // As in a bar too narrow for the name: the maps are in the menu then.
  editor._mapSwitcher.visible = false
  editor.players = 2
  const button = editor._overflow_button
  const proposals = new Gio.SimpleAction({ name: 'show-proposals' })
  const actions = new Gio.SimpleActionGroup()
  actions.add_action(proposals)
  const beginning = new Gio.SimpleAction({ name: 'show-beginning', enabled: false })
  actions.add_action(beginning)
  window.insert_action_group('win', actions)
  const endWith = (isWaiting: boolean): number => {
    proposals.enabled = isWaiting
    button.popup()
    const menu = button.get_popover()
    pumpUntil(() => (menu?.get_height() ?? 0) > 0, 'the menu of a phone')
    const at = boundsIn(button, editor)
    const end = (at?.get_y() ?? 0) + (at?.get_height() ?? 0) + (menu?.measure(Gtk.Orientation.VERTICAL, -1)[1] ?? 0)
    button.popdown()
    return end
  }
  const before = { usual: endWith(false), whileOneWaits: endWith(true) }
  editor.setBuiltInRun('with-friends')
  beginning.enabled = true
  const ends = { ...before, withFriends: endWith(true) }
  window.destroy()
  settings.gtk_xft_dpi = usualLetters
  return ends
}

/** The phone sheet's page height on the empty Selected page, beside the room the sheet at half height has. */
export function probeEmptySelectedInSheet(): { page: number; room: number } {
  loadPackageStyles()
  const editor = new SceneEditor()
  const window = new Gtk.Window({ default_width: 360, default_height: 640, decorated: false })
  window.set_child(editor)
  editor.setLayout('phone')
  const pages = populate(editor)
  pages.selected.setPlacement(null)
  editor.sheetPage = 'selected'
  window.present()
  pumpUntil(() => editor.get_width() > 0, 'empty sheet window')
  editor.openSheet()
  const half = detentHeight('half', { windowHeight: 640 })
  pumpUntil(() => editor._sheet_view.get_height() >= half, 'the empty sheet at half height')
  const page = editor._sheet_stack.measure(Gtk.Orientation.VERTICAL, 360)[1]
  const room = editor._sheet_scroller.get_height()
  window.destroy()
  return { page, room }
}

/** What one can do with a chosen thing, above the tools, at the floor, with the German words; `of` a marked house there is less. */
export function probeSelectionRow(of: 'thing' | 'door' | 'house' = 'thing'): {
  floorPx: number
  sheetAllocPx: number
  /** How high the row is as one sees it, and the tools below it. */
  height: number
  toolsHeight: number
  /** Which verbs read short. */
  cut: boolean[]
  /** What the buttons do, in their order. */
  actions: string[]
} {
  const { editor, window, floorPx } = phoneEditor()
  if (of === 'house') editor.setHouseMarked(true)
  else editor.setPlacementSelected('A name far too long for the bar', of === 'door')
  const words: Record<string, string> = {
    Delete: 'Löschen',
    Edit: 'Bearbeiten',
    Copy: 'Kopieren',
    'Where to?': 'Wohin?',
    Move: 'Verschieben',
  }
  const worded: Gtk.Label[] = []
  const actions: string[] = []
  for (let child = editor._selection_verbs.get_first_child(); child; child = child.get_next_sibling()) {
    if (!(child instanceof Gtk.Button) || !child.get_visible()) continue
    actions.push(child.get_action_name() ?? '')
    const word = child.get_child()?.get_last_child()
    if (!(word instanceof Gtk.Label)) continue
    word.set_label(words[word.get_label()])
    worded.push(word)
  }
  pumpUntil(() => worded.length > 0 && worded.every((word) => word.get_width() > 0), 'selection row')
  const result = {
    floorPx,
    sheetAllocPx: editor._bottom_sheet.get_width(),
    height: editor._selection_verbs.get_height(),
    toolsHeight: editor._tools_bar.get_height(),
    cut: worded.map((word) => word.get_layout().is_ellipsized()),
    actions,
  }
  window.destroy()
  return result
}

/** What ends the game of friends who play on, when whoever leads has the tools in their run. */
const ENDS_FOR_ALL: readonly string[] = ['win.stop-for-all', 'window.close', 'app.quit', 'win.close-project']

/** A control that {@link ENDS_FOR_ALL}, and whether it lies on the place Stop had. */
export interface Ender {
  action: string
  onStop: boolean
}

/** Every control below `widget` that is on the screen and bound to one of `actions`. */
function boundTo(widget: Gtk.Widget, actions: readonly string[], out: Gtk.Widget[] = []): Gtk.Widget[] {
  if (!widget.get_mapped()) return out
  const action = (widget as Partial<Gtk.Actionable>).get_action_name?.()
  if (action && actions.includes(action)) out.push(widget)
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) boundTo(child, actions, out)
  return out
}

/** The action of whatever lies at a point of `editor`; `null` = nothing to press. */
function actionAt(editor: SceneEditor, x: number, y: number): string | null {
  for (let at = editor.pick(x, y, Gtk.PickFlags.DEFAULT); at && at !== editor; at = at.get_parent()) {
    const action = (at as Partial<Gtk.Actionable>).get_action_name?.()
    if (action) return action
  }
  return null
}

/**
 * Somebody plays with friends in, presses Stop and has the tools in the run. Reports where Stop
 * lay, every control that would end the game of the friends and whether it lies there now,
 * what a second tap in the same place would press, and what else says and ends the run.
 */
export function afterStopWithFriends(layout: 'phone' | 'wide'): {
  stop: { x: number; y: number; width: number; height: number }
  enders: Ender[]
  secondTap: string | null
  inMenu: boolean
  /** The entries about the map itself. */
  ofTheMap: string[]
  frame: boolean
} {
  loadPackageStyles()
  // One close button, as GNOME has it: it is in the pill of the editor, and it ends the game, too.
  Gtk.Settings.get_default()?.set_property('gtk-decoration-layout', ':close')
  const editor = new SceneEditor()
  const [width, height] = layout === 'phone' ? [editor._ladder.width_request, 640] : [1000, 700]
  const window = new Gtk.Window({ default_width: width, default_height: height, decorated: false })
  window.set_child(editor)
  editor.setLayout(layout)
  populate(editor)
  window.present()
  pumpUntil(() => editor.get_mapped() && editor.get_width() > 0, 'run chrome window')
  editor.setPlaying(true)
  // The stop of a run: in the pill of a phone, the FAB itself on a wide screen.
  const stopButton = boundTo(editor, ['win.play'])[0]
  pumpUntil(() => (stopButton?.get_width() ?? 0) > 0, 'the stop of a run')
  const stop = boundsIn(stopButton, editor)
  if (!stop) throw new Error('The stop of a run has no place')
  // As the page does it when Stop is pressed with friends in.
  editor.setBuiltInRun('with-friends')
  editor.setPlaying(false)
  pumpUntil(() => editor._editing_handle.get_mapped() && editor._overflow_button.get_width() > 0, 'the tools in a run')
  const enders = boundTo(editor, ENDS_FOR_ALL).map((ender) => {
    const at = boundsIn(ender, editor)
    return { action: (ender as unknown as Gtk.Actionable).get_action_name() ?? '', onStop: !!at?.intersection(stop)[0] }
  })
  const entries: string[] = []
  const read = (model: Gio.MenuModel | null): void => {
    for (let i = 0; model && i < model.get_n_items(); i++) {
      const action = model.get_item_attribute_value(i, 'action', null)?.get_string()[0]
      if (action) entries.push(action)
      read(model.get_item_link(i, 'section'))
    }
  }
  read(editor._overflow_button.get_menu_model())
  const result = {
    stop: { x: stop.get_x(), y: stop.get_y(), width: stop.get_width(), height: stop.get_height() },
    enders,
    secondTap: actionAt(editor, stop.get_x() + stop.get_width() / 2, stop.get_y() + stop.get_height() / 2),
    inMenu: entries.includes('win.stop-for-all'),
    ofTheMap: entries.filter((action) => action.startsWith('win.map-')),
    frame: editor._run_frame.get_visible(),
  }
  window.destroy()
  return result
}

/** Where the button lies that holds the world while somebody builds alone, and which of its neighbours it covers. */
export function whereHoldLies(layout: 'phone' | 'wide'): { width: number; covers: string[] } {
  loadPackageStyles()
  const editor = new SceneEditor()
  const [width, height] = layout === 'phone' ? [editor._ladder.width_request, 640] : [1000, 700]
  const window = new Gtk.Window({ default_width: width, default_height: height, decorated: false })
  const actions = new Gio.SimpleActionGroup()
  actions.add_action(new Gio.SimpleAction({ name: 'undo' }))
  window.insert_action_group('win', actions)
  window.set_child(editor)
  editor.setLayout(layout)
  populate(editor)
  window.present()
  // The widest Play has: with the arrow of its menu.
  editor.fullView = true
  editor.setBuiltInRun('alone')
  // On a phone what one can do with a chosen thing stands between it and Play, in longer words from edge to edge.
  editor.setPlacementSelected('Pumpkin')
  editor._selection_verbs.set_size_request(width - 2 * editor._selection_verbs.get_margin_start(), -1)
  const held = () => boundTo(editor, ['win.hold-world'])[0]
  pumpUntil(
    () => (held()?.get_width() ?? 0) > 0 && editor._history_bar.get_width() > 0,
    'the button that holds the world',
  )
  const at = boundsIn(held(), editor)
  const beside = {
    tools: editor._tools_bar,
    undo: editor._history_bar,
    verbs: editor._selection_verbs,
    play: boundTo(editor, ['win.play'])[0],
  }
  const covers = Object.entries(beside).flatMap(([name, widget]) => {
    const other = boundsIn(widget, editor)
    return at && other?.intersection(at)[0] ? [name] : []
  })
  window.destroy()
  return { width: at?.get_width() ?? 0, covers }
}

function phoneEditor(width?: number): { editor: SceneEditor; window: Gtk.Window; floorPx: number } {
  loadPackageStyles()
  const editor = new SceneEditor()
  const floorPx = editor._ladder.width_request
  const window = new Gtk.Window({ default_width: width ?? floorPx, default_height: 640, decorated: false })
  window.set_child(editor)
  editor.setLayout('phone')
  populate(editor)
  window.present()
  pumpUntil(() => editor._tools_bar.get_width() > 0, 'phone editor window')
  return { editor, window, floorPx }
}

/** How often the name of a selected thing came and went in a second of frames, and whether it is there in the end. */
export function probeSelectionName(name: string, width: number): { changes: number; isShown: boolean } {
  const { editor, window } = phoneEditor(width)
  const label = editor._selection_label
  let changes = 0
  label.connect('notify::visible', () => changes++)
  editor.setPlacementSelected(name)
  const clock = editor.get_frame_clock()
  if (!clock) throw new Error('the editor has no frame clock')
  const from = clock.get_frame_time()
  const frames = editor.add_tick_callback(() => GLib.SOURCE_CONTINUE)
  pumpUntil(() => clock.get_frame_time() - from > 1_000_000, 'a second of frames')
  editor.remove_tick_callback(frames)
  const result = { changes, isShown: label.get_visible() }
  window.destroy()
  return result
}

/**
 * Where the tools begin and end with nothing to undo, with something, after an undo and
 * with nothing again, and which of the two buttons are there.
 */
export function probeHistoryComes(
  layout: 'phone' | 'wide',
  width: number,
  low = false,
): { tools: number[][]; seen: string[] } {
  loadPackageStyles()
  const editor = new SceneEditor()
  const actions = new Gio.SimpleActionGroup()
  const [undo, redo] = ['undo', 'redo'].map((name) => {
    const action = new Gio.SimpleAction({ name, enabled: false })
    actions.add_action(action)
    return action
  })
  const window = new Gtk.Window({ default_width: width, default_height: 640, decorated: false })
  window.insert_action_group('win', actions)
  window.set_child(editor)
  editor.setLayout(layout)
  if (low) editor.setLow(true, null)
  populate(editor)
  window.present()
  pumpUntil(() => editor._tools_bar.get_width() > 0, 'history window')
  const tools: number[][] = []
  const seen: string[] = []
  for (const [canUndo, canRedo] of [
    [false, false],
    [true, false],
    [false, true],
    [false, false],
  ]) {
    undo.set_enabled(canUndo)
    redo.set_enabled(canRedo)
    pumpUntil(() => (canUndo || canRedo ? editor._history_bar.get_width() > 0 : true), 'undo and redo')
    const settled = editor.get_frame_clock()?.get_frame_counter() ?? 0
    const frames = editor.add_tick_callback(() => GLib.SOURCE_CONTINUE)
    pumpUntil(() => (editor.get_frame_clock()?.get_frame_counter() ?? 0) > settled + 2, 'two frames')
    editor.remove_tick_callback(frames)
    const bounds = boundsIn(editor._tools_bar, editor)
    tools.push([bounds?.get_x() ?? -1, bounds?.get_width() ?? -1])
    seen.push(
      [editor._undo_button, editor._redo_button]
        .filter((button) => button.get_mapped())
        .map((button) => `${button.get_action_name()}${button.get_sensitive() ? '' : ' (dim)'}`)
        .join(' '),
    )
  }
  window.destroy()
  return { tools, seen }
}
