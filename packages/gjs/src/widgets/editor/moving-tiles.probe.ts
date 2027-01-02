/** The widget half of `moving-tiles.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'

import { stepsClock } from '../../sprite/moving/clock.ts'
import { GdkSprite } from '../../sprite/objects/GdkSprite.ts'
import type { GdkSpritePaintable } from '../../sprite/objects/GdkSpritePaintable.ts'
import { textureOf } from '../cast/drawing-picture.ts'
import { readerFor } from './pixel-probe.ts'
import { sheetGridOf } from './tile-sheet.geometry.ts'
import { TilePalette } from './tile-palette.ts'
import { TileSheet } from './tile-sheet.ts'

export { hasDisplay } from './pixel-probe.ts'

const TILE = 16
const COLUMNS = 10
/** How long a step of these pictures is. */
const STEP_MS = 100

type Colour = readonly [number, number, number, number]
const BLUE: Colour = [0, 0, 255, 255]
const RED: Colour = [255, 0, 0, 255]
const CLEAR: Colour = [0, 0, 0, 0]

function filled(width: number, height: number, colour: Colour) {
  const data = new Uint8Array(width * height * 4)
  for (let at = 0; at < data.length; at += 4) data.set(colour, at)
  return textureOf({ data, width, height })
}

/** A blue sheet; each tile of `moving` is red in one step and clear in the next. */
function blueSheet(rows: number, moving: readonly number[]) {
  const [width, height] = [COLUMNS * TILE, rows * TILE]
  const texture = filled(width, height, BLUE)
  const steps = [filled(TILE, TILE, RED), filled(TILE, TILE, CLEAR)]
  const asked: number[] = []
  const sprites = Array.from({ length: COLUMNS * rows }, (_, index) => {
    const sprite = new GdkSprite(texture, (index % COLUMNS) * TILE, Math.floor(index / COLUMNS) * TILE, TILE, TILE)
    if (moving.includes(index)) {
      sprite.letMove(() => {
        asked.push(index)
        return {
          at: (ms) => steps[Math.floor(ms / STEP_MS) % steps.length],
          untilNext: (ms) => STEP_MS - (ms % STEP_MS),
        }
      })
    }
    return sprite
  })
  const grid = sheetGridOf({ columns: COLUMNS, rows, spriteWidth: TILE, spriteHeight: TILE }, width, height)
  return { texture, grid, sprites, asked }
}

const settings = () => Gtk.Settings.get_default() as Gtk.Settings

/** The colour a widget draws at a place, `null` between two frames, when it has nothing to show. */
function looker(widget: Gtk.Widget, window: Gtk.Window) {
  return (x: number, y: number) => {
    const snapshot = new Gtk.Snapshot()
    Gtk.WidgetPaintable.new(widget).snapshot(snapshot, widget.get_width(), widget.get_height())
    const node = snapshot.to_node()
    const area = new Graphene.Rect()
    area.init(0, 0, widget.get_width(), widget.get_height())
    const texture = node && window.get_renderer()?.render_texture(node, area)
    if (!texture) return null
    const { r, b } = readerFor(texture).at(x, y)
    // A pale blue is bright in every channel, or dark in all of them: neither counts as blue.
    return b > 200 ? (r < 100 ? 'blue' : 'clear') : r > 200 ? 'red' : 'clear'
  }
}

/** All that is seen of a picture within some of its steps: what it shows at first may still be the one that stands still. */
async function coloursOf(look: () => string | null): Promise<string[]> {
  const colours = new Set<string>()
  const end = Date.now() + 15 * STEP_MS
  await until(() => {
    const colour = look()
    if (colour) colours.add(colour)
    return Date.now() > end
  })
  return [...colours].toSorted()
}

/** A page for one test, which is gone afterwards also when the test fails: what stays would keep the clock going. */
export async function withPage<P extends { close(): void }>(page: Promise<P>, test: (page: P) => Promise<void>) {
  const open = await page
  try {
    await test(open)
  } finally {
    open.close()
  }
}

/** A sheet of `rows` rows in a page that scrolls, in a window with a second page. */
export async function openSheet(moving: readonly number[], rows = 4) {
  Adw.init()
  const animations = settings().gtk_enable_animations
  settings().gtk_enable_animations = true
  const { texture, grid, sprites, asked } = blueSheet(rows, moving)
  const sheet = new TileSheet()
  sheet.setSheet(texture, grid)
  sheet.setPictures(texture, grid, sprites)
  const scroller = new Gtk.ScrolledWindow({ child: sheet, widthRequest: 320, heightRequest: 200 })
  const pages = new Gtk.Stack()
  pages.add_named(scroller, 'sheet')
  pages.add_named(new Gtk.Label({ label: 'Else' }), 'else')
  const window = new Adw.Window({ content: pages, defaultWidth: 320, defaultHeight: 200 })
  window.present()
  await until(() => sheet.get_width() > 0 && sheet.get_mapped())
  const look = looker(sheet, window)
  /** What is in the middle of the tile. */
  const tile = (index: number) => {
    const side = TILE * sheet.scale
    return look((index % COLUMNS) * side + side / 2, Math.floor(index / COLUMNS) * side + side / 2)
  }
  return {
    sheet,
    asked,
    tile,
    seen: (index: number) => coloursOf(() => tile(index)),
    /** Once it shows something of this kind. */
    shows: (index: number, isIt: (colour: string) => boolean) =>
      until(() => isIt(tile(index) ?? '')).then(() => isIt(tile(index) ?? '')),
    isGoing: () => stepsClock.isGoing,
    sleeps: () => until(() => !stepsClock.isGoing).then(() => !stepsClock.isGoing),
    goes: () => until(() => stepsClock.isGoing).then(() => stepsClock.isGoing),
    goTo: (page: 'sheet' | 'else') => pages.set_visible_child_name(page),
    scrollTo: (y: number) => scroller.get_vadjustment().set_value(y),
    lessMotion: (isWanted: boolean) => {
      settings().gtk_enable_animations = !isWanted
    },
    openDialog() {
      const dialog = new Adw.Dialog({ child: new Gtk.Label({ label: 'Over it' }) })
      dialog.present(window)
      return () => dialog.force_close()
    },
    /** The same sheet with other pictures on it. */
    drawnOn: () => sheet.setPictures(texture, grid, sprites),
    close() {
      window.destroy()
      settings().gtk_enable_animations = animations
    },
  }
}

/** Two swatches of a palette, the first of which moves, and the same picture in another place that nobody asked to move. */
export async function openPalette() {
  Adw.init()
  const animations = settings().gtk_enable_animations
  settings().gtk_enable_animations = true
  const { sprites } = blueSheet(1, [0])
  const palette = new TilePalette({ tileSize: 32 })
  const tiles = [0, 1].map((id) => ({ id, name: `Thing ${id}`, paintable: sprites[id].createPaintable() }))
  palette.setTiles(tiles)
  const elsewhere = new Gtk.Picture({ paintable: tiles[0].paintable, widthRequest: 32, heightRequest: 32 })
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL })
  box.append(palette)
  box.append(elsewhere)
  const window = new Adw.Window({ content: box })
  window.present()
  await until(() => elsewhere.get_width() > 0)
  const flow = palette.get_first_child() as Gtk.FlowBox
  const pictureAt = (at: number) => flow.get_child_at_index(at)?.get_child() as Gtk.Picture
  const given = tiles[0].paintable as GdkSpritePaintable
  return {
    seen(at: number) {
      const look = looker(pictureAt(at), window)
      return coloursOf(() => look(8, 8))
    },
    /** Once it has begun. */
    moves(at: number) {
      const look = looker(pictureAt(at), window)
      return until(() => ['red', 'clear'].includes(look(8, 8) ?? ''))
    },
    /** How often the picture somebody else shows, too, was drawn anew. */
    changesElsewhere: () => given.contentChanges,
    fillAgain: () => palette.setTiles([tiles[1]]),
    sleeps: () => until(() => !stepsClock.isGoing).then(() => !stepsClock.isGoing),
    close() {
      window.destroy()
      settings().gtk_enable_animations = animations
    },
  }
}
