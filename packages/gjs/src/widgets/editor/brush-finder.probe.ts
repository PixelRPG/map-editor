/** The widget half of `brush-finder.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import type Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'

import type { TerrainChipDescriptor, TilesetChipDescriptor } from './brush-page.ts'
import { EditorPages } from './editor-pages.ts'
import { loadPackageStyles } from './phone-chrome.probe.ts'
import { pumpUntil, solidPaintableRect } from './pixel-probe.ts'
import { SceneEditor } from './scene-editor.ts'
import { type SheetStampPick, sheetGridOf } from './tile-sheet.geometry.ts'

export { hasDisplay } from './pixel-probe.ts'

const SHEET = { columns: 30, rows: 30, spriteWidth: 16, spriteHeight: 16 }
const SIDE = SHEET.columns * SHEET.spriteWidth
/** Where the tree of the first tileset is: far from the corner, both ways. */
const TREE = 20 * SHEET.columns + 12

const cell = (id: number, tag?: string) => ({
  id,
  col: id % SHEET.columns,
  row: Math.floor(id / SHEET.columns),
  ...(tag ? { tags: [tag] } : {}),
})

const TILESETS: TilesetChipDescriptor[] = [
  {
    id: 'outside',
    name: 'Outside',
    pictures: { columns: SHEET.columns, sprites: [cell(0), cell(3, 'water'), cell(TREE, 'tree')] },
    grounds: [
      { id: 'path', name: 'Path' },
      { id: 'water', name: 'Water' },
    ],
  },
  { id: 'inside', name: 'Inside', pictures: { columns: SHEET.columns, sprites: [cell(7, 'chair')] } },
]

/** With the letters `scale` times as large as usual. */
export function withLetters(scale: number, run: () => void): void {
  const settings = Gtk.Settings.get_default()
  const usual = settings?.gtk_xft_dpi ?? 0
  if (settings) settings.gtk_xft_dpi = Math.round((usual > 0 ? usual : 96 * 1024) * scale)
  try {
    run()
  } finally {
    if (settings) settings.gtk_xft_dpi = usual
  }
}

/** The sheet swings a few pixels past its height and back, and a slow machine measures it on the way. */
function withoutSliding(run: () => void): void {
  const settings = Gtk.Settings.get_default()
  const usual = settings?.gtk_enable_animations ?? true
  if (settings) settings.gtk_enable_animations = false
  try {
    run()
  } finally {
    if (settings) settings.gtk_enable_animations = usual
  }
}

/** A phone with the Brush page on show, and what the page says to the app. */
export function openPhone(tilesets: TilesetChipDescriptor[] = TILESETS) {
  loadPackageStyles()
  const editor = new SceneEditor()
  const window = new Gtk.Window({ default_width: 360, default_height: 640, decorated: false })
  window.set_child(editor)
  editor.setLayout('phone')
  const pages = new EditorPages()
  pages.host(editor.pageSlots)
  const page = pages.brush
  const picture = solidPaintableRect(SIDE, SIDE, { r: 60, g: 140, b: 80 })
  const heard: string[] = []
  const load = (id: string) => {
    const tileset = tilesets.find((one) => one.id === id)
    page.setSheet(picture, sheetGridOf(SHEET, SIDE, SIDE))
    page.selectTileset(id)
    const grounds = tileset?.grounds ?? []
    page.setTerrains(
      grounds.map((ground): TerrainChipDescriptor => ({ ...ground, tiles: [] })),
      null,
    )
  }
  page.setTilesets(tilesets, null)
  load('outside')
  page.connect('tile-selected', (_p: unknown, id: number) => void heard.push(`tile ${id}`))
  page.connect('stamp-selected', (_p: unknown, { indices }: SheetStampPick) => void heard.push(indices.join('+')))
  page.connect('ready-made-selected', (_p: unknown, id: string) => void heard.push(`ready ${id}`))
  page.connect(
    'building-colour-selected',
    (_p: unknown, part: string, colour: number) => void heard.push(`${part} ${colour}`),
  )
  page.connect('terrain-selected', (_p: unknown, id: string) => void heard.push(`ground ${id}`))
  page.connect('tileset-selected', (_p: unknown, id: string) => {
    heard.push(`tileset ${id}`)
    load(id)
  })
  editor.sheetPage = 'brush'
  page.setLow(true)
  window.present()
  pumpUntil(() => editor.get_width() > 0, 'editor window')
  withoutSliding(() => editor.openSheet())
  pumpUntil(() => page._sheet.get_height() > 0, 'tile sheet')
  pumpUntil(() => editor._sheet_view.get_height() === editor._sheet_view.height_request, 'the open sheet')

  const finder = (page as unknown as { _finder: import('./brush-finder.ts').BrushFinder })._finder
  const outer = editor._sheet_scroller
  const buttonsIn = (part: '_examplesRow' | '_readyRow') => {
    const row = (finder as unknown as Record<typeof part, Gtk.Box>)[part]
    const buttons: Gtk.Button[] = []
    for (let one = row.get_first_child(); one; one = one.get_next_sibling()) buttons.push(one as Gtk.Button)
    return row.get_visible() ? buttons : []
  }
  const strip = (page as unknown as { _buildings: import('./building-strip.ts').BuildingStrip })._buildings
  const colourGroups = () => {
    const groups: Adw.ToggleGroup[] = []
    for (let box = strip.colours.get_first_child(); box; box = box.get_next_sibling())
      groups.push(box.get_last_child() as Adw.ToggleGroup)
    return groups
  }
  const all = strip as unknown as { _more: Gtk.MenuButton; _all: Gtk.FlowBox }
  const allCards = () => {
    const cards: Gtk.Button[] = []
    for (let cell = all._all.get_first_child(); cell; cell = cell.get_next_sibling())
      cards.push(cell.get_first_child() as Gtk.Button)
    return cards
  }
  const exampleButtons = () => buttonsIn('_examplesRow')
  const labelIn = (button: Gtk.Button) => (button.get_child()?.get_last_child() as Gtk.Label).get_label()
  const chips = () => {
    const names: string[] = []
    for (let i = 0; i < page._terrain_chips.get_n_toggles(); i++)
      names.push(page._terrain_chips.get_toggle(i)?.get_name() ?? '')
    return names
  }
  return {
    page,
    finder,
    heard,
    chips,
    /** How much of the tiles is to be seen before anybody scrolls. */
    tilesInSight() {
      outer.get_vadjustment().set_value(0)
      const [, bounds] = page._sheet_scroller.compute_bounds(outer)
      return Math.round(outer.get_height() - bounds.get_y())
    },
    /** How many rows of tiles that is, without the part of one. */
    rowsInSight(): number {
      const tile = page._sheet.rectOfSpan({ col: 0, row: 0, columns: 1, rows: 1 })?.height ?? 1
      return Math.floor(this.tilesInSight() / tile)
    },
    /** The chips of the buildings while they are there, whether they stand before the ground brushes, how many of these are whole in sight or by half, and whether the button to draw one is. */
    buildings() {
      const { chips } = strip
      const names = Array.from({ length: chips.get_n_toggles() }, (_, i) => chips.get_toggle(i)?.get_name())
      const order: Gtk.Widget[] = []
      for (let one = page._terrain_box.get_first_child(); one; one = one.get_next_sibling()) order.push(one)
      const grounds = Array.from({ length: page._terrain_chips.get_n_toggles() }, (_, i) =>
        page._terrain_chips.get_toggle(i)?.get_child(),
      )
      /** Up to which part of it, from its left edge. */
      const isInSight = (one: Gtk.Widget | null | undefined, part = 1) => {
        const [isKnown, bounds] = one?.compute_bounds(page._terrain_row) ?? [false]
        return Boolean(isKnown && bounds && bounds.get_x() + bounds.get_width() * part <= page._terrain_row.get_width())
      }
      return {
        names: chips.get_height() > 0 ? names : [],
        beforeGrounds: order.indexOf(strip.row) < order.indexOf(page._terrain_chips),
        groundsInSight: grounds.filter((chip) => isInSight(chip)).length,
        groundsToTap: grounds.filter((chip) => isInSight(chip, 0.5)).length,
        canDrawOne: isInSight(page._own_ground_button),
      }
    },
    tapBuilding: (id: string) => strip.chips.set_active_name(id),
    chosenBuilding: () => strip.chips.get_active_name(),
    /** What the button for all of them opens, and a tap on one of these. */
    allBuildings: {
      open: () => all._more.popup(),
      names: () => allCards().map((card) => labelIn(card)),
      tap: (name: string) =>
        allCards()
          .find((card) => labelIn(card) === name)
          ?.emit('clicked'),
    },
    /** The colours on show, part by part: how many, and which is chosen. */
    colours: () =>
      strip.colours.get_height() > 0 ? colourGroups().map((one) => [one.get_n_toggles(), one.get_active()]) : [],
    tapColour: (part: number, colour: number) => colourGroups()[part].set_active(colour),
    /** How wide all of it is: more than the screen of 360 px, and its right edge is cut off. */
    wide: () => editor.measure(Gtk.Orientation.HORIZONTAL, -1)[0],
    /** What a phone pays for the planes, or for the colours in their place. */
    planesHeight: () => (finder as unknown as { _planesRow: Gtk.Box })._planesRow.get_height(),
    planesShown: () => page.planeChips.get_mapped(),
    layerNamed: () => page._layers_button.get_mapped(),
    saysHow: () => page._sheet_hint.get_mapped(),
    type(word: string) {
      finder.field.set_text(word)
      finder.field.emit('search-changed')
    },
    /** The words to tap. */
    examples: () => exampleButtons().map((button) => labelIn(button)),
    /** The whole houses that were found. */
    ready: () => buttonsIn('_readyRow').map((button) => labelIn(button)),
    tapReady: (at: number) => buttonsIn('_readyRow')[at].emit('clicked'),
    /** Whether the words need more room than the phone has. */
    isCutOff: () =>
      exampleButtons().reduce((sum, one) => sum + one.measure(Gtk.Orientation.HORIZONTAL, -1)[1], 0) >
      finder.head.get_width(),
    tapExample: (at: number) => exampleButtons()[at].emit('clicked'),
    word: () => finder.field.get_text(),
    escape: () => finder.field.emit('stop-search'),
    enter: () => finder.field.emit('activate'),
    tap(index: number) {
      page._sheet.emit('tile-selected', index)
    },
    /** What is pale and what is not, as the sheet was told. */
    found: () => {
      const found = (page._sheet as unknown as { _found: ReadonlySet<number> | null })._found
      return found && [...found]
    },
    /** The sentence below the field, while there is one. */
    tip: () => {
      const tip = (finder as unknown as { _tip: Gtk.Label })._tip
      return tip.get_visible() ? tip.get_label() : null
    },
    /** What the line below the field says about the brush in the hand, and whether it has the picture of a wall. */
    reach: () => {
      const { _reach, _reachIcon, _reachWords } = finder as unknown as {
        _reach: Gtk.Box
        _reachIcon: Gtk.Image
        _reachWords: Gtk.Label
      }
      return _reach.get_visible() && _reach.get_opacity() === 1
        ? [_reachWords.get_label(), _reachIcon.get_visible()]
        : null
    },
    /** The height of what stands above the rows of the page, on a phone of 360 px. */
    headHeight: () => page.head.measure(Gtk.Orientation.VERTICAL, 336)[1],
    /** What the stripes over the walls mean, once "Walls" is on. */
    legend(on: boolean) {
      page._walls_toggle.set_active(on)
      return page._walls_legend.get_visible() ? page._walls_legend.get_label() : null
    },
    /** A tap on a tile as a finger does it: a picture of several is taken whole. */
    tapSheet(cell: number) {
      const sheet = page._sheet as unknown as { _take(span: null, cell: number, isTap: boolean): void }
      sheet._take(null, cell, true)
      return page._sheet.selectedSpan
    },
    count: () => finder.steps.label.get_label(),
    /** Look at the top of the sheet of tiles, where the tree is not. */
    scrollAway() {
      page._sheet_scroller.get_hadjustment().set_value(0)
      outer.get_vadjustment().set_value(0)
    },
    /** How far down the page and how far right the sheet is scrolled. */
    place: () =>
      [outer.get_vadjustment(), page._sheet_scroller.get_hadjustment()].map((adj) => Math.round(adj.get_value())),
    scrollTo(down: number, right: number) {
      outer.get_vadjustment().set_value(down)
      page._sheet_scroller.get_hadjustment().set_value(right)
    },
    /** The page goes, everything rolls to its top, and the page comes back, as around a test run. */
    leaveAndComeBack() {
      editor.sheetPage = 'layers'
      pumpUntil(() => !page.get_mapped(), 'the page to go')
      outer.get_vadjustment().set_value(0)
      page._sheet_scroller.get_hadjustment().set_value(0)
      editor.sheetPage = 'brush'
      pumpUntil(() => page.get_mapped(), 'the page to come back')
    },
    waitFor: (holds: () => boolean, what: string) => pumpUntil(holds, what),
    /** What `read` answers once ten pictures in a row did not change it: the rows are laid out in several. */
    settled<T>(read: () => T): T {
      let [now, same] = [JSON.stringify(read()), 0]
      const tick = editor.add_tick_callback(() => {
        const next = JSON.stringify(read())
        same = next === now ? same + 1 : 0
        now = next
        return GLib.SOURCE_CONTINUE
      })
      pumpUntil(() => same >= 10, 'the rows to settle')
      editor.remove_tick_callback(tick)
      return read()
    },
    isTyping: () => window.get_focus()?.is_ancestor(finder.field) ?? false,
    raise: () => editor.fillWithSheet(),
    height: () => editor.detent,
    /** The rows around the tiles that are there. */
    rows: () =>
      [page._layer_row, page._mode_toggle, page._tileset_row, page._sheet_hint].map((row) => row.get_visible()),
    /** How far below the top of what scrolls the tree is, and how far from its left edge, once that has settled. */
    treeAt() {
      const rect = page._sheet.rectOfSpan({ col: 12, row: 20, columns: 1, rows: 1 })
      const at = (around: Gtk.Widget) =>
        page._sheet.compute_point(around, new Graphene.Point({ x: rect?.x ?? 0, y: rect?.y ?? 0 }))[1]
      const seen = () => at(outer).y >= 0 && at(outer).y < outer.get_height()
      pumpUntil(seen, 'the tree to come into view')
      return { below: at(outer).y, across: at(page._sheet_scroller).x, tile: rect?.height ?? 0 }
    },
    hint: () => (finder.answer.get_first_child() as Adw.StatusPage).get_description() ?? '',
    /** Height of all that stands above the tiles, with the page at its start. */
    aboveTiles() {
      const above = (widget: Gtk.Widget) => {
        let sum = 0
        for (let one = widget.get_prev_sibling(); one; one = one.get_prev_sibling())
          if (one.get_visible()) sum += one.measure(Gtk.Orientation.VERTICAL, 336)[1] + 12
        return sum
      }
      const head = page.head.measure(Gtk.Orientation.VERTICAL, 360)[1]
      return head + above(page._mode_stack) + above(page._sheet_scroller)
    },
    close: () => window.destroy(),
  }
}

/** What the page gets of a map with houses, and the first of them in the hand. */
export function houses() {
  const paintable = solidPaintableRect(64, 64, { r: 180, g: 90, b: 60 })
  const card = (id: string, name: string) => ({ id, name, words: 'House home', paintable, isBuilding: true })
  const colours = ['Sand', 'Grey', 'Light blue', 'Brown'].map((name) => ({ name, paintable }))
  const parts = [
    { id: 'wall', name: 'Wall', colours, chosen: 0 },
    { id: 'roof', name: 'Roof', colours, chosen: 2 },
  ]
  return {
    cards: [card('house', 'House'), card('gable', 'Gable house'), card('castle', 'Castle')],
    held: { id: 'house', parts },
  }
}

/** A map whose tiles and brushes nobody named. */
export const NAMELESS: TilesetChipDescriptor[] = [
  {
    id: 'outside',
    name: 'Outside',
    pictures: { columns: SHEET.columns, sprites: [cell(0)] },
    grounds: [{ id: 'own', name: 'Path' }],
  },
]

/** Words that do not fit side by side on a phone. */
export const LONG_WORDS: TilesetChipDescriptor[] = [
  {
    id: 'outside',
    name: 'Outside',
    pictures: {
      columns: SHEET.columns,
      sprites: ['The first secret hideout', 'The second secret hideout', 'The third secret hideout', 'Den'].map(
        (word, id) => cell(id, word),
      ),
    },
  },
]

/** Three houses on one sheet. */
export const HOUSES: TilesetChipDescriptor[] = [
  {
    id: 'outside',
    name: 'Outside',
    pictures: { columns: SHEET.columns, sprites: [cell(4, 'house'), cell(2, 'house'), cell(9, 'house')] },
  },
]

/** Three tiles of a house, two of them one tall picture. */
export const TALL_HOUSE: TilesetChipDescriptor[] = [
  {
    id: 'outside',
    name: 'Outside',
    pictures: {
      columns: SHEET.columns,
      sprites: [cell(2, 'house'), cell(9, 'house'), cell(32, 'house')],
      pieces: [{ col: 2, row: 0, columns: 1, rows: 2 }],
    },
  },
]

/** A floor of stones above some rocks. */
export const ROCKS: TilesetChipDescriptor[] = [
  {
    id: 'outside',
    name: 'Outside',
    pictures: { columns: SHEET.columns, sprites: [cell(2, 'stone'), cell(5, 'rock'), cell(9, 'rock')] },
    grounds: [{ id: 'stone', name: 'Stone' }],
  },
]

/** What a house is made of: bits of wall, one whole wall below them, a roof. */
export const HOUSE_IN_PARTS: TilesetChipDescriptor[] = [
  {
    id: 'outside',
    name: 'Outside',
    pictures: {
      columns: SHEET.columns,
      sprites: [
        cell(2, 'wall'),
        cell(5, 'wall'),
        ...[600, 601, 630, 631].map((id) => cell(id, 'wall')),
        cell(660, 'roof'),
      ],
      pieces: [{ col: 0, row: 20, columns: 2, rows: 2 }],
    },
  },
]

export { TREE }
