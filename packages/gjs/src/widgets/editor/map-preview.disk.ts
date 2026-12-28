import Gdk from '@girs/gdk-4.0'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import type { FileStates } from './map-preview.files.ts'

/** Count it up when the same files give another picture than before. */
const VERSION = 2

/** Games whose picture is kept; the ones not made anew for longest go first. */
const KEPT = 48

/** The picture of a whole game, and the files it was made from. */
export interface KeptPicture {
  readonly texture: Gdk.Texture
  readonly mapWidth: number
  readonly mapHeight: number
  /** Drawn, not made of tiles. */
  readonly isTitle?: boolean
  readonly files: FileStates
}

/** A folder of its own: what is too much in it is deleted. */
const folder = () => GLib.build_filenamev([GLib.get_user_cache_dir(), 'pixelrpg-maker', 'game-pictures'])

function pathsOf(projectPath: string): { picture: string; facts: string } {
  const name = GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, projectPath, -1) ?? 'game'
  const path = GLib.build_filenamev([folder(), name])
  return { picture: `${path}.png`, facts: `${path}.json` }
}

/** The picture kept for the game at `projectPath`, or `null`. Whether its files are still as they were is for the caller. */
export function keptPicture(projectPath: string): KeptPicture | null {
  const { picture, facts } = pathsOf(projectPath)
  if (!GLib.file_test(facts, GLib.FileTest.EXISTS)) return null
  try {
    const [, bytes] = GLib.file_get_contents(facts)
    const { version, mapWidth, mapHeight, isTitle, files } = JSON.parse(new TextDecoder().decode(bytes))
    if (version !== VERSION || !(mapWidth > 0) || !(mapHeight > 0)) return null
    return { texture: Gdk.Texture.new_from_filename(picture), mapWidth, mapHeight, isTitle, files: new Map(files) }
  } catch {
    // Half written, or by another version: it is made again.
    return null
  }
}

/** Keep `kept` for the next start. Without room for it the picture is made again then. */
export function keepPicture(projectPath: string, { texture, files, ...size }: KeptPicture): void {
  const { picture, facts } = pathsOf(projectPath)
  try {
    GLib.mkdir_with_parents(folder(), 0o700)
    // The facts of the one before must not vouch for this picture.
    GLib.unlink(facts)
    if (!texture.save_to_png(picture)) return
    GLib.file_set_contents(facts, JSON.stringify({ version: VERSION, ...size, files: [...files] }))
    dropOldest()
  } catch (error) {
    console.warn('[MapPreview] Could not keep the picture of a game:', error)
  }
}

function dropOldest(): void {
  const dir = Gio.File.new_for_path(folder())
  const found: { name: string; at: number }[] = []
  const list = dir.enumerate_children(
    'standard::name,time::modified,time::modified-usec',
    Gio.FileQueryInfoFlags.NONE,
    null,
  )
  for (let info = list.next_file(null); info; info = list.next_file(null)) {
    const name = info.get_name()
    const seconds = info.get_attribute_uint64('time::modified')
    const at = seconds + info.get_attribute_uint32('time::modified-usec') / 1e6
    if (name.endsWith('.png')) found.push({ name, at })
  }
  list.close(null)
  for (const { name } of found.sort((a, b) => b.at - a.at).slice(KEPT)) {
    const path = GLib.build_filenamev([folder(), name])
    GLib.unlink(path)
    GLib.unlink(path.replace(/\.png$/, '.json'))
  }
}
