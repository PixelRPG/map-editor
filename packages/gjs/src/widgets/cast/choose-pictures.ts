import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

/** Where the last picture came from: the next one lies beside it. */
let lastFolder: Gio.File | null = null

/**
 * Ask for picture files. Answers their paths by name, "2" before "10", because
 * drawings are the steps of a walk in that order; none when nobody chose one.
 */
export async function choosePictures(
  parent: Gtk.Window | null,
  { title, isMany }: { title: string; isMany: boolean },
): Promise<string[]> {
  const dialog = new Gtk.FileDialog({ title, modal: true })
  const filter = new Gtk.FileFilter()
  filter.set_name(_('Images'))
  filter.add_mime_type('image/png')
  filter.add_mime_type('image/*')
  filter.add_pattern('*.png')
  const filters = new Gio.ListStore({ item_type: Gtk.FileFilter.$gtype })
  filters.append(filter)
  dialog.set_filters(filters)
  dialog.set_default_filter(filter)
  if (lastFolder) dialog.set_initial_folder(lastFolder)
  const files = await (isMany ? openMany(dialog, parent) : openOne(dialog, parent))
  lastFolder = files[0]?.get_parent() ?? lastFolder
  const key = (path: string) => GLib.utf8_collate_key_for_filename(GLib.path_get_basename(path), -1)
  return files
    .map((file) => file.get_path())
    .filter((path) => path !== null)
    .sort((a, b) => (key(a) < key(b) ? -1 : 1))
}

function openOne(dialog: Gtk.FileDialog, parent: Gtk.Window | null): Promise<Gio.File[]> {
  return new Promise((resolve) => {
    dialog.open(parent, null, (_d, result) => {
      resolve(chosen(() => [dialog.open_finish(result)]))
    })
  })
}

function openMany(dialog: Gtk.FileDialog, parent: Gtk.Window | null): Promise<Gio.File[]> {
  return new Promise((resolve) => {
    dialog.open_multiple(parent, null, (_d, result) => {
      resolve(
        chosen(() => {
          const list = dialog.open_multiple_finish(result)
          return Array.from({ length: list?.get_n_items() ?? 0 }, (_, i) => list?.get_item(i) as Gio.File)
        }),
      )
    })
  })
}

function chosen(finish: () => (Gio.File | null)[]): Gio.File[] {
  try {
    return finish().filter((file) => file !== null)
  } catch (error) {
    // Closed without a choice.
    if (error instanceof Error && !error.message.includes('Dismissed')) {
      console.warn('[choosePictures] file pick failed:', error)
    }
    return []
  }
}
