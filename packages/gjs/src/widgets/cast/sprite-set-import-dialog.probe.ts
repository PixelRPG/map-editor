import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GdkPixbuf from '@girs/gdkpixbuf-2.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { type CharacterAnimation, pngSize, type SpriteSetData, type SpriteSetKind } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { pixelsOf, textureOf } from './drawing-picture.ts'
import type { SheetPicture } from './sheet-profile.ts'

import { SpriteSetImportDialog, type SpriteSetImportResult } from './sprite-set-import-dialog.ts'

interface Inside {
  _loadImages(paths: readonly string[], isMore?: boolean): boolean
  _width_row: Adw.SpinRow
  _height_row: Adw.SpinRow
  _spacing_row: Adw.SpinRow
  _margin_row: Adw.SpinRow
  _collider_h_row: Adw.SpinRow
  _hand_row: Adw.ExpanderRow
  _size_row: Adw.ComboRow
  _paper_row: Gtk.Widget & { goes: boolean; _switch: Gtk.Switch }
  _collision_group: Gtk.Widget
  _turn_button: Gtk.Button
  _settings_column: Gtk.Box
  _unreadable_label: Gtk.Label
  _summary_label: Gtk.Label
  _import_button: Gtk.Button
  _takeNumber(focus: Gtk.Widget): boolean
  _others_row: Gtk.Box
  _buildResult(): SpriteSetImportResult | null
}

/** Load `paths` one after another into one dialog and read its fields after each. */
export function runImport(
  kind: SpriteSetKind,
  paths: readonly string[],
  typedWidth?: number,
): Array<{ slicing: number[]; colliderHeight: number; byHandOpen: boolean }> {
  Adw.init()
  const dialog = new SpriteSetImportDialog()
  dialog.kind = kind
  // `map` wires the fields; the picture comes past the native file chooser.
  dialog.vfunc_map()
  const inside = dialog as unknown as Inside
  if (typedWidth !== undefined) inside._width_row.set_value(typedWidth)
  const seen = paths.map((path) => {
    inside._loadImages([path])
    const rows = [inside._width_row, inside._height_row, inside._spacing_row, inside._margin_row]
    return {
      slicing: rows.map((row) => row.get_value()),
      colliderHeight: inside._collider_h_row.get_value(),
      byHandOpen: inside._hand_row.get_expanded(),
    }
  })
  dialog.vfunc_unmap()
  return seen
}

/** What "Import" hands out for a figure, after "It looks the wrong way" was pressed `turns` times. */
export function importFigure(path: string, turns = 0): CharacterAnimation[] {
  Adw.init()
  const dialog = new SpriteSetImportDialog()
  dialog.kind = 'character'
  dialog.vfunc_map()
  const inside = dialog as unknown as Inside
  inside._loadImages([path])
  for (let i = 0; i < turns; i++) inside._turn_button.emit('clicked')
  const animations = inside._buildResult()?.data.characterAnimations ?? []
  dialog.vfunc_unmap()
  return animations
}

/** The path of `picture`, written into a new temp folder. */
export function pictureFile({ data, width, height }: SheetPicture): string {
  const path = `${GLib.Dir.make_tmp('sheet-XXXXXX')}/sheet.png`
  const bytes = GLib.Bytes.new(Uint8Array.from(data))
  Gdk.MemoryTexture.new(width, height, Gdk.MemoryFormat.R8G8B8A8, bytes, width * 4).save_to_png(path)
  return path
}

/** What "Import" hands out for a picture painted in a spec, as it was guessed. */
export function importPicture(kind: SpriteSetKind, picture: SheetPicture): SpriteSetData | undefined {
  Adw.init()
  const path = pictureFile(picture)
  const dialog = new SpriteSetImportDialog()
  dialog.kind = kind
  dialog.vfunc_map()
  const inside = dialog as unknown as Inside
  inside._loadImages([path])
  const result = inside._buildResult()?.data
  dialog.vfunc_unmap()
  GLib.unlink(path)
  GLib.rmdir(GLib.path_get_dirname(path))
  return result
}

/** The most the page asks for in width with a picture of this size, over every way offered to cut it. */
export function importWidth(kind: SpriteSetKind, width: number, height: number): number {
  Adw.init()
  const folder = GLib.Dir.make_tmp('sheet-XXXXXX')
  const path = `${folder}/sheet.png`
  const pixels = new Uint8Array(width * height * 4).fill(255)
  // Something drawn in the middle, or there is nothing to cut.
  for (let y = height >> 2; y < height >> 1; y++) pixels.fill(90, (y * width + 9) * 4, (y * width + (width >> 1)) * 4)
  Gdk.MemoryTexture.new(width, height, Gdk.MemoryFormat.R8G8B8A8, new GLib.Bytes(pixels), width * 4).save_to_png(path)
  const dialog = new SpriteSetImportDialog()
  dialog.kind = kind
  dialog.vfunc_map()
  const inside = dialog as unknown as Inside
  inside._loadImages([path])
  const columns = inside._settings_column.get_parent() as Gtk.Widget
  const asked = [columns.measure(Gtk.Orientation.HORIZONTAL, -1)[0]]
  for (let i = 0; i < 3; i++) {
    const other = inside._others_row.get_last_child()
    if (!(other instanceof Gtk.Button)) break
    other.emit('clicked')
    asked.push(columns.measure(Gtk.Orientation.HORIZONTAL, -1)[0])
  }
  dialog.vfunc_unmap()
  GLib.unlink(path)
  GLib.rmdir(folder)
  return Math.max(...asked)
}

/** What is drawn in the middle of a picture of `width` × `height`, and what "Import" makes of it. */
export function importDrawing(width: number, height: number, size?: number) {
  Adw.init()
  const folder = GLib.Dir.make_tmp('sheet-XXXXXX')
  const path = `${folder}/sheet.png`
  const data = new Uint8Array(width * height * 4)
  for (let y = height >> 2; y < height; y++)
    data.fill(90, (y * width + (width >> 2)) * 4, (y * width + (width >> 1)) * 4)
  Gdk.MemoryTexture.new(width, height, Gdk.MemoryFormat.R8G8B8A8, new GLib.Bytes(data), width * 4).save_to_png(path)
  const dialog = new SpriteSetImportDialog()
  dialog.kind = 'character'
  dialog.vfunc_map()
  const inside = dialog as unknown as Inside
  inside._loadImages([path])
  if (size !== undefined) inside._size_row.set_selected(size)
  const result = inside._buildResult()
  dialog.vfunc_unmap()
  GLib.unlink(path)
  GLib.rmdir(folder)
  const stored = result?.image && Gdk.Texture.new_from_bytes(new GLib.Bytes(result.image))
  const { spriteWidth, spriteHeight, worldHeight, columns, rows, characterAnimations } = result?.data ?? {}
  return {
    asksForSize: inside._size_row.get_visible(),
    asksForCollision: inside._collision_group.get_visible(),
    cell: [spriteWidth, spriteHeight],
    grid: [columns, rows],
    stored: stored ? [stored.get_width(), stored.get_height()] : null,
    worldHeight,
    roles: characterAnimations?.length,
  }
}

/** A picture with white paper around it: is the paper asked about, and what goes into the project? */
export function importOnPaper(kind: SpriteSetKind, { data, width, height }: SheetPicture, answer?: boolean) {
  Adw.init()
  const folder = GLib.Dir.make_tmp('sheet-XXXXXX')
  const path = `${folder}/sheet.png`
  const bytes = GLib.Bytes.new(Uint8Array.from(data))
  Gdk.MemoryTexture.new(width, height, Gdk.MemoryFormat.R8G8B8A8, bytes, width * 4).save_to_png(path)
  const dialog = new SpriteSetImportDialog()
  dialog.kind = kind
  dialog.vfunc_map()
  const inside = dialog as unknown as Inside
  inside._loadImages([path])
  const [asks, goes] = [inside._paper_row.get_visible(), inside._paper_row.goes]
  if (answer !== undefined) inside._paper_row._switch.set_active(answer)
  const result = inside._buildResult()
  dialog.vfunc_unmap()
  GLib.unlink(path)
  GLib.rmdir(folder)
  const stored = result?.image && pixelsOf(Gdk.Texture.new_from_bytes(new GLib.Bytes(result.image)))
  return {
    asks,
    goes,
    cell: [result?.data.spriteWidth, result?.data.spriteHeight],
    worldHeight: result?.data.worldHeight,
    stored: stored ? [stored.width, stored.height] : null,
    cornerIsClear: stored ? stored.data[3] === 0 : null,
  }
}

/** What somebody does with files that were painted in a spec. */
export interface DrawingsImport {
  /** Which files are chosen at first; the others come with "One more picture of this figure…". */
  readonly first?: number
  /** Which of the small pictures under "Or like this" is tapped. */
  readonly other?: number
  /** A cut set by hand. */
  readonly width?: number
}

/** Bring in `pages`, each a file of its own, and tell what is offered and what goes into the project. */
export function importDrawings(pages: readonly SheetPicture[], { first, other, width }: DrawingsImport = {}) {
  Adw.init()
  const folder = GLib.Dir.make_tmp('sheet-XXXXXX')
  const paths = pages.map((page, i) => {
    const path = `${folder}/Dog ${i + 1}.png`
    textureOf(page).save_to_png(path)
    return path
  })
  const dialog = new SpriteSetImportDialog()
  dialog.kind = 'character'
  dialog.vfunc_map()
  const inside = dialog as unknown as Inside
  inside._loadImages(paths.slice(0, first))
  if (first !== undefined) inside._loadImages(paths.slice(first), true)
  const others: Gtk.Button[] = []
  for (let b = inside._others_row.get_first_child(); b; b = b.get_next_sibling()) others.push(b as Gtk.Button)
  if (other !== undefined) others[other].emit('clicked')
  if (width !== undefined) inside._width_row.set_value(width)
  const summary = inside._summary_label.get_label()
  const result = inside._buildResult()
  dialog.vfunc_unmap()
  for (const path of paths) GLib.unlink(path)
  GLib.rmdir(folder)
  const stored = result?.image && pixelsOf(Gdk.Texture.new_from_bytes(new GLib.Bytes(result.image)))
  const { data } = result ?? {}
  return {
    others: others.length,
    summary,
    name: data?.name,
    grid: [data?.columns, data?.rows],
    isSmall: Math.max(data?.spriteWidth ?? 999, data?.spriteHeight ?? 999) <= 192,
    fits: stored?.width === (data?.spriteWidth ?? 0) * (data?.columns ?? 0),
    cornerIsClear: stored ? stored.data[3] === 0 : null,
    walk: data?.characterAnimations?.find(({ id }) => id === 'walk-right')?.frames,
  }
}

/**
 * Type `digits` into "Width" of a drawing, and wait until they count; then type `more` and press
 * Enter. The cut after each, and how often it was imported.
 */
export async function typeWidth(page: SheetPicture, digits: string, more: string) {
  Adw.init()
  const folder = GLib.Dir.make_tmp('sheet-XXXXXX')
  const path = `${folder}/sheet.png`
  textureOf(page).save_to_png(path)
  const dialog = new SpriteSetImportDialog()
  dialog.kind = 'character'
  dialog.vfunc_map()
  const inside = dialog as unknown as Inside
  inside._loadImages([path])
  let imported = 0
  inside._import_button.connect('clicked', () => imported++)
  inside._width_row.set_text(digits)
  const typing = inside._summary_label.get_label()
  await until(() => inside._summary_label.get_label() !== typing)
  const typed = inside._summary_label.get_label()
  inside._width_row.set_text(more)
  const isTaken = inside._takeNumber(inside._width_row.get_delegate() as unknown as Gtk.Widget)
  const entered = inside._summary_label.get_label()
  dialog.vfunc_unmap()
  GLib.unlink(path)
  GLib.rmdir(folder)
  return { typing, typed, isTaken, entered, imported }
}

/** "Turn me a quarter", as a phone writes it into a photo. */
// biome-ignore format: a table of bytes
const LYING_ON_ITS_SIDE = [
  0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0,
  1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0,
]

/** A photo of 40 × 20 px that was taken upright, then a file that is no picture: what comes out after each. */
export function importPhoto(kind: SpriteSetKind) {
  Adw.init()
  const folder = GLib.Dir.make_tmp('sheet-XXXXXX')
  const [photo, nonsense] = [`${folder}/photo.jpg`, `${folder}/nonsense.webp`]
  const pixbuf = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, 40, 20) as GdkPixbuf.Pixbuf
  pixbuf.fill(0x3366ccff)
  const [, jpeg] = pixbuf.save_to_bufferv('jpeg', [], [])
  GLib.file_set_contents(photo, Uint8Array.from([...jpeg.slice(0, 2), ...LYING_ON_ITS_SIDE, ...jpeg.slice(2)]))
  GLib.file_set_contents(nonsense, 'no picture')
  const dialog = new SpriteSetImportDialog()
  dialog.kind = kind
  dialog.vfunc_map()
  const inside = dialog as unknown as Inside
  const seen = [photo, nonsense].map((path) => {
    inside._loadImages([path])
    const result = inside._buildResult()
    const size = result?.image ? pngSize(result.image) : null
    return { png: size && [size.width, size.height], isUnreadable: inside._unreadable_label.get_visible() }
  })
  dialog.vfunc_unmap()
  for (const path of [photo, nonsense]) GLib.unlink(path)
  GLib.rmdir(folder)
  return seen
}
