import type Gio from '@girs/gio-2.0'
import type Gtk from '@girs/gtk-4.0'

/** What a file is for. Each has its own folder: sounds seldom lie beside pictures. */
export type FileFor = 'pictures' | 'sounds' | 'games'

const lastFolders = new Map<FileFor, Gio.File>()

/** Let `dialog` open in the folder the last file of this kind came from. The first time GTK chooses. */
export function openWhereLast(dialog: Pick<Gtk.FileDialog, 'set_initial_folder'>, what: FileFor): void {
  const folder = lastFolders.get(what)
  if (folder) dialog.set_initial_folder(folder)
}

/** `file` was chosen, so the next one of its kind probably lies beside it. */
export function rememberFolder(file: Gio.File | null, what: FileFor): void {
  const folder = file?.get_parent()
  if (folder) lastFolders.set(what, folder)
}
