import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

/** Something a page may ask for, whole in memory: nobody who asks gets near the disk. */
export interface ServedFile {
  readonly type: string
  readonly bytes: GLib.Bytes
  readonly isGzip: boolean
}

const TYPES: Readonly<Record<string, string>> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json',
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  woff2: 'font/woff2',
  txt: 'text/plain; charset=utf-8',
}

const PACKED = '.gz'

/** By its name. `path` may end in `.gz`: then it goes out packed, as what it is without that. */
export function servedFile(path: string, content: Uint8Array): ServedFile {
  const isGzip = path.endsWith(PACKED)
  const ending = nameOf(path).split('.').pop()?.toLowerCase() ?? ''
  return { type: TYPES[ending] ?? 'application/octet-stream', bytes: new GLib.Bytes(content), isGzip }
}

const nameOf = (path: string): string => (path.endsWith(PACKED) ? path.slice(0, -PACKED.length) : path)

/** Everything in a folder of the app itself, by its path from there. What is not in it now is never served. */
export function readPage(folder: string): Map<string, ServedFile> {
  const files = new Map<string, ServedFile>()
  readInto(files, Gio.File.new_for_path(folder), '')
  return files
}

function readInto(files: Map<string, ServedFile>, folder: Gio.File, before: string): void {
  const entries = folder.enumerate_children('standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null)
  for (let info = entries.next_file(null); info; info = entries.next_file(null)) {
    const path = `${before}${info.get_name()}`
    const file = folder.get_child(info.get_name())
    if (info.get_file_type() === Gio.FileType.DIRECTORY) readInto(files, file, `${path}/`)
    else files.set(nameOf(path), servedFile(path, file.load_contents(null)[1]))
  }
  entries.close(null)
}
