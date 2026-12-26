/** The widget half of `mood-picker.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import type { GameProjectResource, MapData, MapMood, MoodColour } from '@pixelrpg/engine'

import { MapPreview } from './map-preview.ts'
import { moodPickerRow } from './mood-picker-row.ts'

export { hasDisplay } from './pixel-probe.ts'

function* within(widget: Gtk.Widget): Iterable<Gtk.Widget> {
  yield widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield* within(child)
}

function place(mood?: MapMood, on = true) {
  const mapData = {
    id: 'm',
    columns: 2,
    rows: 2,
    tileWidth: 16,
    tileHeight: 16,
    layers: [],
    mood,
  } as unknown as MapData
  const data = { gameSystems: { atmosphere: { enabled: on } } }
  const resource = { path: '/p', data, maps: new Map([['m', { mapData }]]), missingPictures: () => [] }
  return { place: { resource: resource as unknown as GameProjectResource, mapId: 'm' }, mapData, data }
}

/** What the row says for a stored mood. */
export function rowSays(options: { ofZone: boolean; stored?: string; map?: MapMood; on?: boolean }): string {
  const { place: at } = place(options.map, options.on)
  return (
    moodPickerRow({ map: () => at, ofZone: options.ofZone, placeName: () => 'Wood', onPick: () => {} }, options.stored)
      .row.subtitle ?? ''
  )
}

/** The row of a zone without a mood, before and after a peer gave its map one. */
export function followsTheMap(): string[] {
  const { place: at, mapData } = place()
  const picker = moodPickerRow({ map: () => at, ofZone: true, placeName: () => 'Wood', onPick: () => {} })
  const before = picker.row.subtitle ?? ''
  mapData.mood = 'fog'
  picker.select('')
  return [before, picker.row.subtitle ?? '']
}

/** msgid → German, straight from the catalogue. */
function german(): Map<string, string> {
  const [, bytes] = GLib.file_get_contents('../translations/de.po')
  const entries = new TextDecoder().decode(bytes).matchAll(/^msgid "(.+)"\nmsgstr "(.+)"$/gm)
  return new Map([...entries].map(([, id, str]) => [id, str]))
}

/** The open list with German words: its entries, the width it asks for, and what a tap on `pick` stores. */
export function openInGerman(pick: number): {
  entries: string[]
  width: number
  picked: (MapMood | null)[]
  title: string
} {
  const words = german()
  const { place: at } = place('night')
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640 })
  const picked: (MapMood | null)[] = []
  const picker = moodPickerRow({
    map: () => at,
    ofZone: true,
    placeName: () => 'Wood',
    onPick: (mood) => picked.push(mood),
  })
  const list = new Gtk.ListBox()
  list.append(picker.row)
  window.set_content(list)
  window.present()
  picker.row.emit('activated')
  const dialog = window.get_visible_dialog()
  const content = dialog?.get_child()
  if (!dialog || !content) throw new Error('the list did not open')
  const rows: Adw.ActionRow[] = []
  for (const widget of within(content)) {
    if (widget instanceof Adw.ActionRow) rows.push(widget)
    if (widget instanceof Gtk.Label) widget.set_label(words.get(widget.get_label()) ?? widget.get_label())
  }
  for (const row of rows) {
    row.title = words.get(row.title) ?? row.title
    row.subtitle = words.get(row.subtitle ?? '') ?? row.subtitle
  }
  // The rows themselves: the page around them scrolls, so it would ask for less than they need.
  const width = Math.max(...rows.map((row) => row.measure(Gtk.Orientation.HORIZONTAL, -1)[0]))
  const entries = rows.map((row) => [row.title, row.subtitle].filter(Boolean).join(': '))
  rows[pick].emit('activated')
  const { title } = dialog
  dialog.force_close()
  window.destroy()
  return { entries, width, picked, title }
}

/** The colours drawn over a baked map of 20 × 20 in a preview of the same size. */
export function drawnOver(tint: MoodColour): { red: number; green: number; blue: number; alpha: number }[] {
  const preview = new MapPreview()
  preview.tint = tint
  const pixels = new GLib.Bytes(new Uint8Array(4))
  const internals = preview as unknown as { _showBaked(baked: object): void }
  const texture = Gdk.MemoryTexture.new(1, 1, Gdk.MemoryFormat.R8G8B8A8, pixels, 4)
  internals._showBaked({ texture, mapWidth: 20, mapHeight: 20 })
  preview.allocate(20, 20, -1, null)
  const snapshot = Gtk.Snapshot.new()
  preview.vfunc_snapshot(snapshot)
  const colours: { red: number; green: number; blue: number; alpha: number }[] = []
  let pictureSeen = false
  const walk = (node: Gsk.RenderNode | null): void => {
    if (node instanceof Gsk.ContainerNode) for (let i = 0; i < node.get_n_children(); i++) walk(node.get_child(i))
    else if (node instanceof Gsk.TextureScaleNode) pictureSeen = true
    else if (node instanceof Gsk.ColorNode && pictureSeen) {
      const { red, green, blue, alpha } = node.get_color()
      colours.push({ red, green, blue, alpha })
    }
  }
  walk(snapshot.to_node())
  return colours
}

/** How often the map is drawn for several previews of it that wait side by side. */
export function bakesFor(previews: number): number {
  interface Internals {
    _cacheKeyBase: string
    _source: object
    _mapWidth: number
    _mapHeight: number
    _bakeTexture(): Generator<void, Gdk.Texture>
    _runBake(): Generator<void, void>
    _baked: Gdk.Texture | null
  }
  let bakes = 0
  const all = Array.from({ length: previews }, () => {
    const preview = new MapPreview() as unknown as Internals
    Object.assign(preview, { _cacheKeyBase: 'map:/probe:m:1:', _source: {}, _mapWidth: 1, _mapHeight: 1 })
    preview._bakeTexture = function* () {
      bakes++
      yield
      return Gdk.MemoryTexture.new(1, 1, Gdk.MemoryFormat.R8G8B8A8, new GLib.Bytes(new Uint8Array(4)), 4)
    }
    return preview
  })
  for (const preview of all) for (const _piece of preview._runBake());
  if (all.some((preview) => !preview._baked)) throw new Error('a preview stayed empty')
  return bakes
}
