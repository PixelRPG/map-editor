import Adw from '@girs/adw-1'
import Gio from '@girs/gio-2.0'
import Gtk from '@girs/gtk-4.0'
import { SKIN_SHEET_SIZE } from '@pixelrpg/engine'
import { discardWhenClosed, openWhereLast, rememberFolder } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'
import { readBinaryFile, writeBinaryFile } from './file-io.ts'
import type { SkinFileProblem } from './skin-import.ts'

/**
 * `Gtk.FileDialog` reports a user-cancelled dialog by throwing; only a
 * real failure is worth a log line.
 */
function warnUnlessDismissed(context: string, error: unknown): void {
  if (error instanceof Error && !error.message.includes('Dismissed')) {
    console.warn(`[project-dialogs] ${context}:`, error)
  }
}

/**
 * "Open Project" — pick any project file in the workspace (the starter
 * templates included). `onChosen` runs only on a real selection.
 */
export function chooseProjectFile(parent: Gtk.Window, onChosen: (path: string) => void): void {
  const dialog = new Gtk.FileDialog({ title: _('Open Project'), modal: true })

  const filter = new Gtk.FileFilter()
  filter.set_name(_('PixelRPG Project (game-project.json)'))
  filter.add_pattern('game-project.json')
  filter.add_pattern('*.json')
  const filters = new Gio.ListStore({ item_type: Gtk.FileFilter.$gtype })
  filters.append(filter)
  dialog.set_filters(filters)
  dialog.set_default_filter(filter)
  openWhereLast(dialog, 'games')

  dialog.open(parent, null, (_d, result) => {
    try {
      const file = dialog.open_finish(result)
      rememberFolder(file, 'games')
      const path = file?.get_path()
      if (path) onChosen(path)
    } catch (error) {
      warnUnlessDismissed('Open dialog failed', error)
    }
  })
}

/** Pick a PNG for the windows of the game. `onChosen` gets the bytes, or nothing when the file cannot be read. */
export function chooseSkinFile(parent: Gtk.Window, onChosen: (bytes: Uint8Array | null) => void): void {
  choosePictureFile(parent, _('Pictures (PNG)'), 'image/png', (path) => onChosen(readBinaryFile(path)))
}

/** Pick a picture file of the kind `mime`, which people read as `kind`. */
export function choosePictureFile(
  parent: Gtk.Window | null,
  kind: string,
  mime: string,
  onChosen: (path: string) => void,
): void {
  const dialog = new Gtk.FileDialog({ title: _('Choose a picture'), modal: true })
  const filter = new Gtk.FileFilter()
  filter.set_name(kind)
  filter.add_mime_type(mime)
  const filters = new Gio.ListStore({ item_type: Gtk.FileFilter.$gtype })
  filters.append(filter)
  dialog.set_filters(filters)
  openWhereLast(dialog, 'pictures')
  dialog.open(parent, null, (_d, result) => {
    try {
      const file = dialog.open_finish(result)
      rememberFolder(file, 'pictures')
      const path = file?.get_path()
      if (path) onChosen(path)
    } catch (error) {
      warnUnlessDismissed('Choosing a picture failed', error)
    }
  })
}

/** Save the picture to paint on. `onSaved` tells whether it was written. */
export function saveSkinTemplate(parent: Gtk.Window, bytes: Uint8Array, onSaved: (ok: boolean) => void): void {
  const dialog = new Gtk.FileDialog({ title: _('Save the template'), modal: true, initialName: `${_('windows')}.png` })
  openWhereLast(dialog, 'pictures')
  dialog.save(parent, null, (_d, result) => {
    try {
      const file = dialog.save_finish(result)
      rememberFolder(file, 'pictures')
      const path = file?.get_path()
      if (path) onSaved(writeBinaryFile(path, bytes))
    } catch (error) {
      warnUnlessDismissed('Saving the template failed', error)
    }
  })
}

/** Say why a picked file cannot be drawn from, with the template as the way out. */
export function explainSkinFile(parent: Gtk.Widget, problem: SkinFileProblem, onTemplate: () => void): void {
  const { width, height } = SKIN_SHEET_SIZE
  const dialog = new Adw.AlertDialog(
    problem.kind === 'wrong-size'
      ? {
          heading: _('This picture does not fit'),
          body: _('It is %s pixels large, but it has to be %t. Save the template and paint on it, then it fits.')
            .replace('%s', () => `${problem.width} × ${problem.height}`)
            .replace('%t', () => `${width} × ${height}`),
        }
      : {
          heading: _('This file does not work here'),
          body: _('It has to be a PNG file. The template is one: save it and paint on it.'),
        },
  )
  dialog.add_response('close', _('Close'))
  dialog.add_response('template', _('Save the template'))
  dialog.set_response_appearance('template', Adw.ResponseAppearance.SUGGESTED)
  dialog.set_default_response('template')
  dialog.set_close_response('close')
  dialog.connect('response', (_d: Adw.AlertDialog, response: string) => {
    if (response === 'template') onTemplate()
  })
  discardWhenClosed(dialog).present(parent)
}

/** How somebody is about to leave the open game: by closing it, or for another one. */
export type WayOut = 'close' | 'other-game'

/**
 * Leaving the game now would lose what `what` says. The way back is the
 * default: to the thing that is the cause (`onOpen`), or just to the game.
 */
export function askBeforeLeaving(
  parent: Gtk.Widget,
  what: string,
  way: WayOut,
  { onLeave, onStay, onOpen }: { onLeave: () => void; onStay?: () => void; onOpen?: () => void },
): Adw.AlertDialog {
  const closing = way === 'close'
  const warning = closing
    ? _('If you close now, that change is lost.')
    : _('If you open another game now, that change is lost.')
  const dialog = new Adw.AlertDialog({ heading: _('Not everything is saved'), body: `${what} ${warning}` })
  dialog.add_response('keep', onOpen ? _('Open it') : _('Keep open'))
  dialog.add_response('leave', closing ? _('Close anyway') : _('Go on anyway'))
  dialog.set_response_appearance('leave', Adw.ResponseAppearance.DESTRUCTIVE)
  dialog.set_default_response('keep')
  dialog.set_close_response('back')
  dialog.connect('response', (_d: Adw.AlertDialog, response: string) => {
    if (response === 'leave') {
      onLeave()
      return
    }
    onStay?.()
    if (response === 'keep') onOpen?.()
  })
  discardWhenClosed(dialog).present(parent)
  return dialog
}
