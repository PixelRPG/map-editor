import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

/**
 * The steps on the disk a save is made of. Each may fail, and they are apart
 * from the store so that a spec can cut a write off after every one of them.
 * All but the making of a folder run off the main loop. Unlike the helpers
 * in `file-io.ts` they reject.
 */
export interface SaveFileOps {
  /** The text of a file, `null` when there is none. Rejects for anything that is not a file of UTF-8 text. */
  read(path: string): Promise<string | null>
  /** Write a new file, folders included, and return once its bytes are on the disk. `isPrivate`: only this user can read it. */
  writeFlushed(path: string, text: string, isPrivate?: boolean): Promise<void>
  /** Put a file in the place of another of the same folder, in one step. */
  rename(from: string, to: string): Promise<void>
  /** Delete a file; one that is not there is no error. */
  remove(path: string): Promise<void>
}

/** The callback form as a promise. Not `Gio._promisify`, which would change the class for the whole app. */
function settle<T>(start: (done: (result: Gio.AsyncResult) => void) => void, finish: (result: Gio.AsyncResult) => T) {
  return new Promise<T>((resolve, reject) => {
    start((result) => {
      try {
        resolve(finish(result))
      } catch (error) {
        reject(error)
      }
    })
  })
}

function isNotFound(error: unknown): boolean {
  return error instanceof GLib.Error && error.matches(Gio.io_error_quark(), Gio.IOErrorEnum.NOT_FOUND)
}

const PRIORITY = GLib.PRIORITY_DEFAULT

export const saveFileOps: SaveFileOps = {
  async read(path) {
    const file = Gio.File.new_for_path(path)
    try {
      const info = await settle(
        (done) =>
          file.query_info_async('standard::type', Gio.FileQueryInfoFlags.NONE, PRIORITY, null, (_, r) => done(r)),
        (result) => file.query_info_finish(result),
      )
      // Reading a pipe would wait for ever.
      if (info.get_file_type() !== Gio.FileType.REGULAR) throw new Error(`${path} is not a file`)
      const [, bytes] = await settle(
        (done) => file.load_contents_async(null, (_, r) => done(r)),
        (result) => file.load_contents_finish(result),
      )
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch (error) {
      if (isNotFound(error)) return null
      throw error
    }
  },

  async writeFlushed(path, text, isPrivate = false) {
    const flags = isPrivate ? Gio.FileCreateFlags.PRIVATE : Gio.FileCreateFlags.NONE
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700)
    const file = Gio.File.new_for_path(path)
    // GIO flushes a file only when it replaces one, so there has to be one first.
    const created = await settle(
      (done) => file.create_async(flags, PRIORITY, null, (_, r) => done(r)),
      (result) => file.create_finish(result),
    )
    await settle(
      (done) => created.close_async(PRIORITY, null, (_, r) => done(r)),
      (result) => created.close_finish(result),
    )
    const bytes = new GLib.Bytes(new TextEncoder().encode(text))
    await settle(
      (done) => file.replace_contents_bytes_async(bytes, null, false, flags, null, (_, r) => done(r)),
      (result) => file.replace_contents_finish(result),
    )
  },

  async rename(from, to) {
    const source = Gio.File.new_for_path(from)
    const flags = Gio.FileCopyFlags.OVERWRITE | Gio.FileCopyFlags.NO_FALLBACK_FOR_MOVE
    await settle(
      (done) => source.move_async(Gio.File.new_for_path(to), flags, PRIORITY, null, null, (_, r) => done(r)),
      (result) => source.move_finish(result),
    )
  },

  async remove(path) {
    const file = Gio.File.new_for_path(path)
    try {
      await settle(
        (done) => file.delete_async(PRIORITY, null, (_, r) => done(r)),
        (result) => file.delete_finish(result),
      )
    } catch (error) {
      if (!isNotFound(error)) throw error
    }
  },
}
