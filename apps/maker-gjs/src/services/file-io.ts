import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { isProjectRelativePath } from '@pixelrpg/engine'

/**
 * Write `contents` to an absolute filesystem path via
 * `Gio.File.replace_contents`. Creates parent directories on demand
 * (mirrors `mkdir -p`). Returns `true` on success.
 *
 * Best-effort: failures are logged via `console.warn` and surface as
 * `false`; callers decide whether to toast / retry. The error policy
 * is "the in-memory state is authoritative — disk is a write-through
 * cache" everywhere this helper is used today.
 */
export function writeTextFile(path: string, contents: string, flags = Gio.FileCreateFlags.NONE): boolean {
  try {
    const dir = GLib.path_get_dirname(path)
    const dirFile = Gio.File.new_for_path(dir)
    if (!dirFile.query_exists(null)) {
      dirFile.make_directory_with_parents(null)
    }
    const file = Gio.File.new_for_path(path)
    const [ok] = file.replace_contents(new TextEncoder().encode(contents), null, false, flags, null)
    return ok
  } catch (error) {
    console.warn(`[file-io] write failed for ${path}:`, error)
    return false
  }
}

/**
 * Pretty-print `value` as JSON (2-space indent, trailing newline) and
 * write it to `path`. See {@link writeTextFile} for error semantics.
 */
export function writeJsonFile(path: string, value: unknown): boolean {
  return writeTextFile(path, `${JSON.stringify(value, null, 2)}\n`)
}

/** The same in a file that nobody but this user can read. */
export function writePrivateJsonFile(path: string, value: unknown): boolean {
  return writeTextFile(path, `${JSON.stringify(value, null, 2)}\n`, Gio.FileCreateFlags.PRIVATE)
}

/**
 * Write raw binary bytes to an absolute filesystem path via
 * `Gio.File.replace_contents`. Creates parent directories on
 * demand. Returns `true` on success.
 *
 * Companion to {@link writeTextFile} — used by the snapshot
 * sandbox path to land sprite-set PNGs alongside their JSON
 * descriptors when the host bundles them into the wire snapshot.
 *
 * Failures are logged via `console.warn` and surface as `false`
 * (same policy as text writes); callers decide whether to toast
 * / retry.
 */
export function writeBinaryFile(path: string, bytes: Uint8Array): boolean {
  try {
    const dir = GLib.path_get_dirname(path)
    const dirFile = Gio.File.new_for_path(dir)
    if (!dirFile.query_exists(null)) {
      dirFile.make_directory_with_parents(null)
    }
    const file = Gio.File.new_for_path(path)
    const [ok] = file.replace_contents(bytes, null, false, Gio.FileCreateFlags.NONE, null)
    return ok
  } catch (error) {
    console.warn(`[file-io] binary write failed for ${path}:`, error)
    return false
  }
}

/**
 * Copy a file from `srcPath` to `destPath`, creating the destination's
 * parent directories on demand and overwriting any existing file.
 * Returns `true` on success.
 *
 * Used by the sprite-set import path to land the user-picked image
 * inside the project's `spritesets/` directory. Same best-effort error
 * policy as {@link writeTextFile}.
 */
export function copyFile(srcPath: string, destPath: string): boolean {
  try {
    const dirFile = Gio.File.new_for_path(GLib.path_get_dirname(destPath))
    if (!dirFile.query_exists(null)) {
      dirFile.make_directory_with_parents(null)
    }
    const src = Gio.File.new_for_path(srcPath)
    const dest = Gio.File.new_for_path(destPath)
    return src.copy(dest, Gio.FileCopyFlags.OVERWRITE, null, null)
  } catch (error) {
    console.warn(`[file-io] copy failed ${srcPath} → ${destPath}:`, error)
    return false
  }
}

/**
 * Read a file's raw bytes via `Gio.File.load_contents`. Returns the
 * `Uint8Array` on success, or `null` on failure (logged). Used by the
 * collab sprite-set-import broadcast to base64-encode an image for the
 * wire. Companion to {@link writeBinaryFile}.
 */
export function readBinaryFile(path: string): Uint8Array | null {
  try {
    const [ok, bytes] = Gio.File.new_for_path(path).load_contents(null)
    return ok ? bytes : null
  } catch (error) {
    console.warn(`[file-io] read failed for ${path}:`, error)
    return null
  }
}

/** The names of what lies in the folder `dir`; none when it is not there. */
export function namesIn(dir: string): string[] {
  if (!GLib.file_test(dir, GLib.FileTest.IS_DIR)) return []
  const list = Gio.File.new_for_path(dir).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null)
  const names: string[] = []
  for (let info = list.next_file(null); info; info = list.next_file(null)) names.push(info.get_name())
  list.close(null)
  return names
}

export function fileExists(path: string): boolean {
  return Gio.File.new_for_path(path).query_exists(null)
}

/**
 * Delete a file at an absolute path. Returns `true` when the file was
 * removed OR was already absent (a missing file is the desired
 * end-state, so it's treated as success). Used by the sprite-set delete
 * path to clean up the `<id>.png` + `<id>.json` pair. Same best-effort
 * policy as {@link writeTextFile} — a real failure logs + returns
 * `false`.
 */
export function deleteFile(path: string): boolean {
  try {
    const file = Gio.File.new_for_path(path)
    if (!file.query_exists(null)) return true
    return file.delete(null)
  } catch (error) {
    console.warn(`[file-io] delete failed for ${path}:`, error)
    return false
  }
}

/**
 * The absolute path of `path` in the project folder, or `null` when a link
 * leads there: what it points to is somewhere else on this disk. The folder
 * itself may be reached through one.
 */
export function pathInFolder(folder: string, path: string): string | null {
  if (!isProjectRelativePath(path)) return null
  let at = folder
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue
    at = GLib.build_filenamev([at, segment])
    if (GLib.file_test(at, GLib.FileTest.IS_SYMLINK)) return null
  }
  return at
}

/** The bytes of an ordinary file in the project folder, no larger than `maxBytes`, or `null`. Asks for the size before it reads. */
export function readFileInFolder(folder: string, path: string, maxBytes: number): Uint8Array | null {
  const file = pathInFolder(folder, path)
  if (!file) return null
  try {
    const info = Gio.File.new_for_path(file).query_info(
      'standard::type,standard::size',
      Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
      null,
    )
    if (info.get_file_type() !== Gio.FileType.REGULAR || info.get_size() > maxBytes) return null
  } catch {
    return null
  }
  return readBinaryFile(file)
}

/** Store a file in the project folder that is not there yet. Never through a link, never over another file. */
export function addFileInFolder(folder: string, path: string, bytes: Uint8Array): boolean {
  const file = pathInFolder(folder, path)
  return !!file && !fileExists(file) && writeBinaryFile(file, bytes)
}
