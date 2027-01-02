import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { SpriteSetKind } from '@pixelrpg/engine'
import {
  confirmDestructive,
  discardWhenClosed,
  type PictureSizes,
  promptRename,
  SpriteSetImportDialog,
  type SpriteSetImportResult,
} from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import { KEPT_DAYS } from '../../services/deleted-parts.ts'
import type { SheetUsers } from '../../services/sheet-users.ts'
import { nameList } from '../name-list.ts'

/**
 * Dialogs the Sheets view presents, with their copy. The view decides
 * WHEN to ask and what to do with the answer; the wording of the question
 * lives here.
 */

/**
 * Present the shared sprite-set import dialog for `kind` — `tileset` for
 * the "New tileset" flow, `character` for "Import appearance". Both route
 * their result through the same host import path. `sizes` knows the hero a
 * drawing is compared with.
 */
export function presentSpriteSetImport(
  parent: Gtk.Widget,
  kind: SpriteSetKind,
  onImported: (result: SpriteSetImportResult) => void,
  sizes?: PictureSizes | null,
): void {
  importDialog(kind, onImported, sizes).present(parent)
}

/** "Picture from a file…": the person chooses a file at once, then sees what becomes of it. */
export function presentOwnPicture(
  parent: Gtk.Widget,
  onImported: (result: SpriteSetImportResult) => void,
  sizes?: PictureSizes | null,
): void {
  importDialog('character', onImported, sizes).chooseFirst(parent)
}

function importDialog(
  kind: SpriteSetKind,
  onImported: (result: SpriteSetImportResult) => void,
  sizes?: PictureSizes | null,
): SpriteSetImportDialog {
  const dialog = new SpriteSetImportDialog()
  dialog.kind = kind
  void sizes?.hero().then((hero) => {
    dialog.hero = hero
  })
  dialog.connect('spriteset-imported', (_d: SpriteSetImportDialog, result: SpriteSetImportResult) => {
    onImported(result)
  })
  return dialog
}

/** Ask for a tileset's new display name; resolves `null` when cancelled or blank. */
export function promptTilesetRename(parent: Gtk.Widget, current: string): Promise<string | null> {
  return promptRename(parent, { heading: _('Rename tileset'), current })
}

/** Confirm deleting a tileset or an appearance nothing is drawn with. */
export function confirmSheetDelete(parent: Gtk.Widget, heading: string, name: string): Promise<boolean> {
  const gone = _('“%s” and its image will be removed from the project.').replace('%s', () => name)
  return confirmDestructive(parent, { heading, body: `${gone}\n${wayBack()}` })
}

/** Confirm deleting all that somebody drew. It is one card, so it says how much that is. */
export function confirmDrawingsDelete(parent: Gtk.Widget, count: number): Promise<boolean> {
  // Translators: asked before all the pictures go that somebody drew themselves in this game.
  const heading = ngettext('Delete the picture you drew?', 'Delete all %d pictures you drew?', count)
  return confirmDestructive(parent, { heading: heading.replace('%d', String(count)), body: wayBack() })
}

// Translators: %d is a number of days, always more than one.
const wayBack = () => _('It can be brought back for %d days.').replace('%d', String(KEPT_DAYS))

/** Say why a sheet stays: what is drawn with it, by name. */
export function presentSheetInUse(parent: Gtk.Widget, name: string, users: SheetUsers): void {
  const { maps, things, items, scenes, grounds = [] } = users
  const line = (sentence: string, names: readonly string[]) =>
    names.length > 0 ? [sentence.replace('%s', () => nameList(names))] : []
  const dialog = new Adw.AlertDialog({
    heading: _('“%s” is still in use').replace('%s', () => name),
    body: [
      // Translators: where a picture is used; %s is a list of map names.
      ...line(_('Maps: %s.'), maps),
      // Translators: who has this picture; %s is a list of names of people and things.
      ...line(_('People and things: %s.'), things),
      // Translators: what has this picture; %s is a list of item names.
      ...line(_('Items: %s.'), items),
      // Translators: which scenes show this picture; %s is a list of their names.
      ...line(_('Scenes: %s.'), scenes),
      // Translators: which ground brushes paint with this picture; %s is a list of their names.
      ...line(_('Ground brushes: %s.'), grounds),
      _('Use another picture there first. Then you can delete this one.'),
    ].join('\n'),
  })
  dialog.add_response('close', _('OK'))
  discardWhenClosed(dialog).present(parent)
}
