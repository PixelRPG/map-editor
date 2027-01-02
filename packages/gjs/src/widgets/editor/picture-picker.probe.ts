/** The widget half of `picture-picker.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'

import packageStyle from '../../index.css'
import type { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { presentPicturePicker } from './picture-picker-dialog.ts'
import { type SheetSpan, spanOfIndex } from './tile-sheet.geometry.ts'
import { TileSheet } from './tile-sheet.ts'

const TILE = 16

/** A sheet of `rows` rows; the cells in `drawn` have a picture, in each of them. */
function sheetOf(columns: number, drawn: readonly number[], rows = 1): GdkSpriteSetResource {
  const [width, height] = [columns * TILE, rows * TILE]
  const pixels = new Uint8Array(width * height * 4)
  for (let row = 0; row < rows; row++) {
    for (const cell of drawn) pixels[((row * TILE + 5) * width + cell * TILE + 5) * 4 + 3] = 255
  }
  const texture = Gdk.MemoryTexture.new(width, height, Gdk.MemoryFormat.R8G8B8A8, new GLib.Bytes(pixels), width * 4)
  const sprites = Array.from({ length: columns * rows }, (_cell, id) => ({
    id,
    col: id % columns,
    row: Math.floor(id / columns),
  }))
  const data = { columns, rows, spriteWidth: TILE, spriteHeight: TILE, margin: 0, spacing: 0, sprites }
  return { data, imageTexture: { texture } } as unknown as GdkSpriteSetResource
}

function find(widget: Gtk.Widget): TileSheet | null {
  if (widget instanceof TileSheet) return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const hit = find(child)
    if (hit) return hit
  }
  return null
}

type SheetInternals = {
  _onKey(keyval: number): boolean
  _onDragEnd(dx: number, dy: number): void
  _anchor: number | null
}

/** Open the picker on a sheet of four cells of which 0 and 3 are drawn. */
export async function openPicker() {
  Adw.init()
  const window = new Adw.Window({ content: new Adw.Bin(), defaultWidth: 360, defaultHeight: 640 })
  window.present()
  const picked: number[] = []
  await presentPicturePicker(window, {
    sets: [{ value: 'set', label: 'Set' }],
    load: async () => sheetOf(4, [0, 3]),
    current: { setId: 'set', data: { type: 'visual', spriteId: 0 } },
    isFor: 'thing',
    onPick: ({ spriteId }) => picked.push(spriteId),
  })
  const dialog = window.get_visible_dialog() as Adw.Dialog
  const sheet = find(dialog) as unknown as SheetInternals
  return {
    picked,
    sheet: dialog as Gtk.Widget,
    leave: () => dialog.force_close(),
    press(cell: number) {
      sheet._anchor = cell
      sheet._onDragEnd(0, 0)
    },
    right: () => sheet._onKey(Gdk.KEY_Right),
    enter: () => sheet._onKey(Gdk.KEY_Return),
    close: () => window.destroy(),
  }
}

/** Bring a picture of one's own, or draw one, instead of a pick; the project has `sets` sets by then. */
export async function bringOwnPicture(sets: number, button = 'Picture from a file…') {
  Adw.init()
  const window = new Adw.Window({ content: new Adw.Bin(), defaultWidth: 360, defaultHeight: 640 })
  window.present()
  const picked: string[] = []
  await presentPicturePicker(window, {
    sets: Array.from({ length: sets }, (_set, i) => ({ value: `set-${i}`, label: 'Set' })),
    load: async () => sheetOf(4, [0, 3]),
    current: { setId: '', data: { type: 'visual', spriteId: 0 } },
    isFor: 'thing',
    importPicture: (_parent, onImported) => onImported({ spriteSetId: 'dragon', spriteId: 0 }, sheetOf(1, [0])),
    drawPicture: (_parent, onDrawn) => onDrawn({ spriteSetId: 'teapot', spriteId: 0 }, sheetOf(1, [0])),
    onPick: ({ spriteSetId }) => picked.push(spriteSetId),
  })
  const own = buttonCalled(window.get_visible_dialog() as Adw.Dialog, button)
  own?.emit('clicked')
  window.destroy()
  return picked
}

function buttonCalled(widget: Gtk.Widget, label: string): Gtk.Button | null {
  const content = widget instanceof Gtk.Button ? widget.get_child() : null
  if (content instanceof Adw.ButtonContent && content.get_label() === label) return widget as Gtk.Button
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const hit = buttonCalled(child, label)
    if (hit) return hit
  }
  return null
}

/** Two sets, a tree in the second: which set is shown and what is on the page after each of `typed`. */
export async function searchFor(...typed: string[]) {
  Adw.init()
  const window = new Adw.Window({ content: new Adw.Bin(), defaultWidth: 360, defaultHeight: 640 })
  window.present()
  await presentPicturePicker(window, {
    sets: [
      { value: 'people', label: 'People' },
      { value: 'nature', label: 'Nature' },
    ],
    load: async (id) => {
      const sheet = sheetOf(4, [0, 3])
      if (id === 'nature') Object.assign(sheet.data.sprites[3], { name: 'Tree', tags: ['tree'] })
      return sheet
    },
    current: { setId: 'people', data: { type: 'visual', spriteId: 0 } },
    isFor: 'thing',
    onPick: () => {},
  })
  const dialog = window.get_visible_dialog() as Adw.Dialog
  // The drop-down has a search field of its own.
  const entry = findA(dialog, Gtk.SearchEntry, (widget) => widget.placeholderText === 'Search')
  const sets = findA(dialog, Gtk.DropDown)
  const stack = findA(dialog, Gtk.Stack, (widget) => widget.get_child_by_name('sheet') !== null)
  const seen = typed.map((words) => {
    entry?.set_text(words)
    entry?.emit('search-changed')
    return [sets?.get_selected(), stack?.get_visible_child_name()]
  })
  window.destroy()
  return seen
}

/** Which of a hero, a meadow and a bag of keys the pictures open with, for something that has none yet. */
export async function opensWith(isFor: 'thing' | 'somebody', setId = '') {
  Adw.init()
  const window = new Adw.Window({ content: new Adw.Bin(), defaultWidth: 360, defaultHeight: 640 })
  window.present()
  await presentPicturePicker(window, {
    sets: ['hero', 'meadow', 'bag'].map((value) => ({ value, label: value })),
    load: async (id) => {
      const sheet = sheetOf(4, [0, 3])
      if (id === 'hero') Object.assign(sheet.data, { characterAnimations: [{ id: 'idle-down', frames: [] }] })
      if (id === 'bag') Object.assign(sheet.data.sprites[3], { tags: ['key-gold'] })
      return sheet
    },
    current: { setId, data: { type: 'visual', spriteId: 0 } },
    isFor,
    onPick: () => {},
  })
  const sets = findA(window.get_visible_dialog() as Adw.Dialog, Gtk.DropDown)
  const open = sets?.get_selected()
  window.destroy()
  return open
}

/** Two trees of one tile each. */
const smallTrees = () => treesOn(sheetOf(4, [0, 1, 3]), [1, 3])

/**
 * Three trees of several tiles. Both tiles of the first have the word, of the second only the one below on the right,
 * and of the third only one with nothing in it. An empty tile with the word belongs to none.
 */
export const largeTrees = () =>
  treesOn(
    sheetOf(7, [0, 1, 3, 5], 2),
    [1, 8, 10, 4, 6],
    [
      { col: 1, row: 0, columns: 1, rows: 2 },
      { col: 2, row: 0, columns: 2, rows: 2 },
      { col: 4, row: 0, columns: 2, rows: 2 },
    ],
  )

function treesOn(sheet: GdkSpriteSetResource, tiles: readonly number[], pieces?: SheetSpan[]): GdkSpriteSetResource {
  for (const at of tiles) Object.assign(sheet.data.sprites[at], { name: 'Tree', tags: ['tree'] })
  Object.assign(sheet.data, { pieces })
  return sheet
}

/** Trees among the pictures: what the field says and which tile has the mark, after each Enter. */
export async function stepThroughTrees(enters: number, trees = smallTrees) {
  Adw.init()
  const window = new Adw.Window({ content: new Adw.Bin(), defaultWidth: 360, defaultHeight: 640 })
  window.present()
  const picked: number[] = []
  await presentPicturePicker(window, {
    sets: [{ value: 'nature', label: 'Nature' }],
    load: async () => trees(),
    current: { setId: 'nature', data: { type: 'visual', spriteId: 0 } },
    isFor: 'thing',
    onPick: ({ spriteId }) => picked.push(spriteId),
  })
  const dialog = window.get_visible_dialog() as Adw.Dialog
  const entry = findA(dialog, Gtk.SearchEntry, (widget) => widget.placeholderText === 'Search')
  const sheet = findA(dialog, TileSheet)
  entry?.set_text('tree')
  entry?.emit('search-changed')
  const count = () => findA(dialog, Gtk.Label, (widget) => widget.has_css_class('numeric'))?.get_label()
  const seen: unknown[] = [count()]
  for (let i = 0; i < enters; i++) {
    entry?.emit('activate')
    seen.push([count(), sheet?.selectedSpan?.col, sheet?.selectedSpan?.row])
  }
  window.destroy()
  return { seen, picked }
}

function findA<T extends Gtk.Widget>(
  widget: Gtk.Widget,
  type: new (...args: never[]) => T,
  fits: (widget: T) => boolean = () => true,
): T | null {
  if (widget instanceof type && fits(widget)) return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const hit = findA(child, type, fits)
    if (hit) return hit
  }
  return null
}

/** What the row above the sheet offers for something in a bag, by its tooltips, and what a tap on the second one takes. */
export async function carriedOffers(isCarried: boolean) {
  Adw.init()
  const window = new Adw.Window({ content: new Adw.Bin(), defaultWidth: 360, defaultHeight: 640 })
  window.present()
  const picked: number[] = []
  const sheet = sheetOf(4, [0, 1, 2, 3])
  const tags = [['wall'], ['gem'], ['book', 'shelf'], ['key']]
  const data = { ...sheet.data, sprites: sheet.data.sprites.map((sprite, i) => ({ ...sprite, tags: tags[i] })) }
  await presentPicturePicker(window, {
    sets: [{ value: 'set', label: 'Set' }],
    load: async () => ({ ...sheet, data, getSprite: () => null }) as unknown as GdkSpriteSetResource,
    current: { setId: '', data: { type: 'visual' } },
    isFor: 'thing',
    isCarried,
    onPick: ({ spriteId }) => picked.push(spriteId),
  })
  const dialog = window.get_visible_dialog() as Adw.Dialog
  const offers: Gtk.Button[] = []
  const collect = (widget: Gtk.Widget) => {
    if (widget instanceof Gtk.Button && widget.get_child()?.width_request === 32) offers.push(widget)
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) collect(child)
  }
  collect(dialog)
  offers[1]?.emit('clicked')
  window.destroy()
  return { count: offers.length, picked }
}

/**
 * Three sets, the first and the last of them one entry, with a tree on each of these: what the list of sets offers, and
 * what one sees and takes of it.
 */
export async function openGrouped(setId = 'small') {
  Adw.init()
  const window = new Adw.Window({ content: new Adw.Bin(), defaultWidth: 360, defaultHeight: 340 })
  window.present()
  const picked: string[] = []
  await presentPicturePicker(window, {
    sets: [
      { value: 'small', label: 'My things', group: 'My things' },
      { value: 'town', label: 'Town' },
      { value: 'large', label: 'Tree', group: 'My things' },
    ],
    load: async (id) => {
      const sheet = sheetOf(4, [0, 1, 2, 3], 12)
      const at = id === 'town' ? null : id === 'small' ? 1 : sheet.data.sprites.length - 1
      if (at !== null) Object.assign(sheet.data.sprites[at], { name: 'Oak', tags: ['tree'] })
      return sheet
    },
    current: { setId, data: { type: 'visual', spriteId: 20 } },
    isFor: 'thing',
    onPick: ({ spriteSetId, spriteId }) => picked.push(`${spriteSetId} ${spriteId}`),
  })
  const dialog = window.get_visible_dialog() as Adw.Dialog
  const sets = findA(dialog, Gtk.DropDown)
  const names = sets?.model as Gtk.StringList
  const entry = findA(dialog, Gtk.SearchEntry, (widget) => widget.placeholderText === 'Search')
  const way = findA(dialog, Gtk.ScrolledWindow, (widget) => widget.has_css_class('pictures'))?.vadjustment
  const sheets = () => {
    const found: TileSheet[] = []
    let next = findA(dialog, TileSheet)
    for (; next; next = next.get_next_sibling() as TileSheet | null) found.push(next)
    return found
  }
  const marks = () => sheets().map(({ selectedSpan }) => (selectedSpan ? [selectedSpan.col, selectedSpan.row] : null))
  return {
    picked,
    entries: Array.from({ length: names.get_n_items() }, (_name, at) => names.get_string(at)),
    shown: () => [sets?.get_selected(), sheets().length],
    marks,
    /** Whether the marked picture is in sight, once it got there. */
    async isMarkSeen() {
      const at = marks().findIndex((mark) => mark !== null)
      const isSeen = () => {
        const sheet = sheets()[at]
        const rect = sheet?.rectOfSpan(sheet.selectedSpan)
        const box = sheet?.get_parent()
        const [ok, bounds] = box ? sheet.compute_bounds(box) : [false, null]
        if (!way || !rect || !ok || !bounds) return false
        const top = bounds.get_y() + rect.y
        return top >= way.value && top + rect.height <= way.value + way.pageSize
      }
      await until(isSeen)
      return isSeen()
    },
    open: (at: number) => sets?.set_selected(at),
    search: (words: string) => {
      entry?.set_text(words)
      entry?.emit('search-changed')
    },
    enter: () => entry?.emit('activate'),
    tap: (sheet: number, cell: number) => sheets()[sheet].emit('tile-selected', cell),
    close: () => window.destroy(),
  }
}

/** What the keyboard of a phone leaves of it: on its side, and upright. */
export const ABOVE_KEYBOARD = { 'on its side': { width: 640, height: 180 }, upright: { width: 360, height: 340 } }

/** Somebody looks for the last picture of a high sheet, with the keyboard up. */
export async function lookWithKeyboard(phone: keyof typeof ABOVE_KEYBOARD) {
  Adw.init()
  const { width, height } = ABOVE_KEYBOARD[phone]
  const window = new Adw.Window({
    content: new Adw.Bin(),
    widthRequest: 300,
    heightRequest: 150,
    defaultWidth: width,
    defaultHeight: height,
  })
  const style = new Gtk.CssProvider()
  style.load_from_string(packageStyle)
  const display = window.get_display()
  Gtk.StyleContext.add_provider_for_display(display, style, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
  window.present()
  const sheet = sheetOf(4, [0, 1, 2, 3], 12)
  const last = sheet.data.sprites.length - 1
  Object.assign(sheet.data.sprites[last], { name: 'Tree', tags: ['tree'] })
  Object.assign(sheet.data.sprites[0], { tags: ['gem'] })
  await presentPicturePicker(window, {
    sets: [{ value: 'nature', label: 'All that grows and stands in the wood behind the house' }],
    load: async () => ({ ...sheet, getSprite: () => null }) as unknown as GdkSpriteSetResource,
    current: { setId: 'nature', data: { type: 'visual', spriteId: 20 } },
    isFor: 'thing',
    isCarried: true,
    importPicture: () => {},
    drawPicture: () => {},
    onPick: () => {},
  })
  const dialog = window.get_visible_dialog() as Adw.Dialog
  const entry = findA(dialog, Gtk.SearchEntry, (widget) => widget.placeholderText === 'Search')
  const pictures = findA(dialog, TileSheet)
  const own = () => {
    const button = findA(dialog, Gtk.Button, (widget) => widget.get_child() instanceof Adw.ButtonContent)
    return {
      isInHeader: button?.get_ancestor(Adw.HeaderBar.$gtype) != null,
      says: (button?.get_child() as Adw.ButtonContent | undefined)?.get_label() || button?.get_tooltip_text(),
    }
  }
  const isSeen = (widget: Gtk.Widget | null, inside = { x: 0, y: 0, width: 0, height: 0 }) => {
    const [ok, { origin }] = widget?.compute_bounds(window) ?? [false, { origin: { x: 0, y: 0 } }]
    const [x, y] = [origin.x + inside.x, origin.y + inside.y]
    const [w, h] = [inside.width || (widget?.get_width() ?? 0), inside.height || (widget?.get_height() ?? 0)]
    return ok && x >= 0 && y >= 0 && x + w <= window.get_width() && y + h <= window.get_height()
  }
  try {
    // It opens on the picture the thing has now, in the sixth row.
    const way = (pictures?.get_ancestor(Gtk.Viewport.$gtype) as Gtk.Viewport | null)?.vadjustment
    await until(() => window.get_height() === height && (way?.value ?? 0) > 0)
    await until(() => own().isInHeader)
    entry?.set_text('tree')
    entry?.emit('search-changed')
    const found = pictures?.grid ? pictures.rectOfSpan(spanOfIndex(pictures.grid, last)) : null
    const isFound = () => found !== null && isSeen(pictures, found)
    await until(isFound)
    const low = { isFieldSeen: isSeen(entry), isFoundSeen: isFound(), own: own() }
    // The keyboard goes down again, on a phone held upright.
    window.set_default_size(360, 640)
    await until(() => !own().isInHeader)
    return { low, high: own() }
  } finally {
    Gtk.StyleContext.remove_provider_for_display(display, style)
    window.destroy()
  }
}
