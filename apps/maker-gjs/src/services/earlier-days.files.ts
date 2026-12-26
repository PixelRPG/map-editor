/** The files of `earlier-days.ts`: each content once, named after what is in it. */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

/** A file of a game as it was on some day. */
export interface KeptFile {
  /** Relative to the folder of the game. */
  path: string
  /** SHA-256 of what is in it. */
  mark: string
  size: number
  /** µs of the last write: the same path, size and time as last time need no second look. */
  writtenAt: number
  /** How many bytes it takes here. */
  stored: number
}

/** A file of the game as it lies there now. */
export type FoundFile = Pick<KeptFile, 'path' | 'size' | 'writtenAt'>

const ATTRIBUTES = 'standard::name,standard::type,standard::size,time::modified,time::modified-usec'

const join = (...parts: string[]) => GLib.build_filenamev(parts)

/** The ordinary files below `dir`: no hidden ones, and nothing behind a link. */
export function filesIn(dir: string, inside = ''): FoundFile[] {
  const list = Gio.File.new_for_path(dir).enumerate_children(ATTRIBUTES, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)
  const found: FoundFile[] = []
  try {
    for (let info = list.next_file(null); info; info = list.next_file(null)) {
      const name = info.get_name()
      if (name.startsWith('.')) continue
      if (info.get_file_type() === Gio.FileType.DIRECTORY) found.push(...filesIn(join(dir, name), `${inside}${name}/`))
      if (info.get_file_type() !== Gio.FileType.REGULAR) continue
      const writtenAt =
        info.get_attribute_uint64('time::modified') * 1e6 + info.get_attribute_uint32('time::modified-usec')
      found.push({ path: inside + name, size: info.get_size(), writtenAt })
    }
  } finally {
    list.close(null)
  }
  return found
}

/** The names in `dir` with their sizes; empty when there is no such folder. */
export function sizesIn(dir: string): Map<string, number> {
  if (!GLib.file_test(dir, GLib.FileTest.IS_DIR)) return new Map()
  const list = Gio.File.new_for_path(dir).enumerate_children(
    'standard::name,standard::size',
    Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
    null,
  )
  const sizes = new Map<string, number>()
  for (let info = list.next_file(null); info; info = list.next_file(null)) sizes.set(info.get_name(), info.get_size())
  list.close(null)
  return sizes
}

export const markOf = (bytes: Uint8Array) => GLib.compute_checksum_for_data(GLib.ChecksumType.SHA256, bytes) ?? ''

export const isText = (path: string) => path.endsWith('.json')

/** The name under which a file is kept. Maps are packed, to a twentieth; pictures and sounds are packed already. */
export const nameOf = ({ path, mark }: Pick<KeptFile, 'path' | 'mark'>) => (isText(path) ? `${mark}.gz` : mark)

function convert(bytes: Uint8Array, converter: Gio.Converter): Uint8Array {
  const memory = Gio.MemoryOutputStream.new_resizable()
  const stream = Gio.ConverterOutputStream.new(memory, converter)
  stream.write_all(bytes, null)
  stream.close(null)
  return memory.steal_as_bytes().get_data() ?? new Uint8Array()
}

const GZIP = Gio.ZlibCompressorFormat?.GZIP

export const pack = (path: string, bytes: Uint8Array) =>
  isText(path) ? convert(bytes, Gio.ZlibCompressor.new(GZIP, -1)) : bytes

const unpack = (path: string, bytes: Uint8Array) =>
  isText(path) ? convert(bytes, Gio.ZlibDecompressor.new(GZIP)) : bytes

/** Under its name only once it is complete: a program that is killed leaves nothing that looks like it. Throws. */
export function putWhole(path: string, bytes: Uint8Array): void {
  GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700)
  GLib.file_set_contents(path, bytes)
}

/** What was kept, or `null` when it is not what it was. */
export function readKept(dir: string, file: KeptFile): Uint8Array | null {
  try {
    const bytes = unpack(file.path, GLib.file_get_contents(join(dir, nameOf(file)))[1])
    return markOf(bytes) === file.mark ? bytes : null
  } catch {
    return null
  }
}
