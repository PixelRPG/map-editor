import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

/**
 * Recursively copy a starter-template project directory into a new,
 * user-chosen target directory — the "New Project" scaffold. Kept
 * separate from the window so the (headless-testable) file logic doesn't
 * pull the widget in.
 *
 * Before this, "New Project" opened the `blank-starter` template *in
 * place*, so painting on a fresh project silently overwrote the repo's
 * template files. Scaffolding a fresh copy first is the fix.
 */

/** Whether `dir` already holds a project (so we don't scaffold over one). */
export function hasProjectFile(dir: string): boolean {
  return Gio.File.new_for_path(GLib.build_filenamev([dir, 'game-project.json'])).query_exists(null)
}

/**
 * The names of the folders in `dir`, hidden ones left out: a copy that is not
 * complete yet has such a name. Real folders come before links to one. Empty
 * when `dir` is not there or cannot be read.
 */
export function foldersIn(dir: string): string[] {
  const real: string[] = []
  const links: string[] = []
  try {
    const enumerator = Gio.File.new_for_path(dir).enumerate_children(
      'standard::name,standard::type,standard::is-symlink',
      Gio.FileQueryInfoFlags.NONE,
      null,
    )
    for (let info = enumerator.next_file(null); info !== null; info = enumerator.next_file(null)) {
      const name = info.get_name()
      if (info.get_file_type() !== Gio.FileType.DIRECTORY || name.startsWith('.')) continue
      ;(info.get_is_symlink() ? links : real).push(name)
    }
    enumerator.close(null)
  } catch (error) {
    if (!(error instanceof GLib.Error && error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))) {
      console.warn(`[ProjectScaffold] Could not list ${dir}:`, error)
    }
  }
  return [...real, ...links]
}

/**
 * Copy every file + subdirectory of `templateDir` into `targetDir`
 * (created if missing). Returns `false` on any I/O failure. The caller
 * should have confirmed `targetDir` doesn't already contain a project
 * (see {@link hasProjectFile}).
 */
export function scaffoldProjectFrom(templateDir: string, targetDir: string): boolean {
  try {
    copyTree(Gio.File.new_for_path(templateDir), Gio.File.new_for_path(targetDir))
    return true
  } catch (error) {
    console.warn(`[ProjectScaffold] Failed to scaffold ${targetDir} from ${templateDir}:`, error)
    return false
  }
}

function copyTree(src: Gio.File, dest: Gio.File): void {
  ensureDir(dest)
  const enumerator = src.enumerate_children('standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null)
  try {
    let info = enumerator.next_file(null)
    while (info !== null) {
      const child = src.get_child(info.get_name())
      const destChild = dest.get_child(info.get_name())
      if (info.get_file_type() === Gio.FileType.DIRECTORY) {
        copyTree(child, destChild)
      } else {
        // The source may be installed read-only; the copy is there to be edited.
        child.copy(destChild, Gio.FileCopyFlags.TARGET_DEFAULT_PERMS, null, null)
      }
      info = enumerator.next_file(null)
    }
  } finally {
    enumerator.close(null)
  }
}

/** Delete `dir` and all in it, without following links. Best effort: errors are only logged. */
export function removeTree(dir: string): void {
  const remove = (file: Gio.File): void => {
    if (file.query_file_type(Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null) === Gio.FileType.DIRECTORY) {
      const enumerator = file.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)
      for (let info = enumerator.next_file(null); info !== null; info = enumerator.next_file(null)) {
        remove(file.get_child(info.get_name()))
      }
      enumerator.close(null)
    }
    file.delete(null)
  }
  try {
    const root = Gio.File.new_for_path(dir)
    if (root.query_exists(null)) remove(root)
  } catch (error) {
    console.warn(`[ProjectScaffold] Failed to remove ${dir}:`, error)
  }
}

/** Create `dir` (with parents), treating "already exists" as success. */
function ensureDir(dir: Gio.File): void {
  try {
    dir.make_directory_with_parents(null)
  } catch (error) {
    if (error instanceof GLib.Error && error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS)) return
    throw error
  }
}
