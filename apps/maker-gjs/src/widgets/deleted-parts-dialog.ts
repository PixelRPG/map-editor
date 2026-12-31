import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { discardWhenClosed, signalsOf } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import { KEPT_DAYS } from '../services/deleted-parts.ts'
import type { NotMended } from '../services/map-comes-back.ts'
import type { NotReturned } from '../services/part-comes-back.ts'
import { formatRelativeTime } from '../services/recent-time.ts'
import { TIME_WORDS } from './recent-project-row.ts'

/** One deleted thing in the dialog. */
export interface DeletedEntry {
  readonly name: string
  readonly deletedAt: number
  /** What it looked like; a task or a scene looks like nothing. */
  readonly picture: Gtk.Widget | null
  bringBack(): void
}

/** What was deleted on one page, each with its picture and the way back. */
export function presentDeleted(
  parent: Gtk.Widget,
  title: string,
  entries: readonly DeletedEntry[],
  // Translators: %d is a number of days, always more than one.
  description = _('What was deleted stays here for %d days.').replace('%d', String(KEPT_DAYS)),
): void {
  const dialog = new Adw.Dialog({ title, contentWidth: 420 })
  const group = new Adw.PreferencesGroup({ description })
  for (const { name, deletedAt, picture, bringBack } of entries) {
    const row = new Adw.ActionRow({
      title: name,
      // Translators: %s is a time like “today, 14:32”, “yesterday” or “3 days ago”.
      subtitle: _('Deleted: %s').replace('%s', () => formatRelativeTime(deletedAt, Date.now(), TIME_WORDS)),
      useMarkup: false,
    })
    if (picture) row.add_prefix(picture)
    const button = new Gtk.Button({ label: _('Bring back'), valign: Gtk.Align.CENTER })
    button.update_property(
      [Gtk.AccessibleProperty.LABEL],
      // Translators: for a screen reader; %s is the name of what was deleted.
      [_('Bring “%s” back').replace('%s', () => name)],
    )
    signalsOf(button).connect(button, 'clicked', () => {
      dialog.close()
      bringBack()
    })
    row.add_suffix(button)
    group.add(row)
  }
  const page = new Adw.PreferencesPage()
  page.add(group)
  const view = new Adw.ToolbarView({ content: page })
  view.add_top_bar(new Adw.HeaderBar())
  dialog.set_child(view)
  discardWhenClosed(dialog).present(parent)
}

/** What a map has lost for good, a sentence for each. */
export function notMendedWords({ tiles, things, doorsNowhere, isCutOff }: NotMended): string[] {
  return [
    ...(tiles > 0
      ? [
          ngettext(
            '%d tile is empty now, because its picture was deleted from the game.',
            '%d tiles are empty now, because their pictures were deleted from the game.',
            tiles,
          ).replace('%d', String(tiles)),
        ]
      : []),
    ...(things > 0
      ? [
          ngettext(
            '%d thing is missing, because it was deleted from the Library.',
            '%d things are missing, because they were deleted from the Library.',
            things,
          ).replace('%d', String(things)),
        ]
      : []),
    ...(doorsNowhere > 0
      ? [
          ngettext(
            '%d door on it leads nowhere, because the map behind it is gone.',
            '%d doors on it lead nowhere, because the maps behind them are gone.',
            doorsNowhere,
          ).replace('%d', String(doorsNowhere)),
        ]
      : []),
    ...(isCutOff ? [_('No door leads to this map any more.')] : []),
  ]
}

/** What did not come back with a person, a thing or an entry of the game, a sentence for each. */
export function notReturnedWords({ mapsGone, placesTaken, hasNoPicture, lacksSomething }: NotReturned): string[] {
  return [
    ...mapsGone.map((map) =>
      // Translators: %s is the name of a map that was deleted, too.
      _('It is not back on “%s”, because that map is gone.').replace('%s', () => map),
    ),
    ...placesTaken.map((map) =>
      // Translators: %s is the name of a map.
      _('It is not back on “%s”, because its place there is taken or gone.').replace('%s', () => map),
    ),
    ...(hasNoPicture ? [_('Its picture was deleted from the game.')] : []),
    ...(lacksSomething ? [_('It needs something that is no longer in the game. Take a look at it.')] : []),
  ]
}

/** It is back, but not all of it. A dialog and no toast: this is said nowhere else. */
export function tellWhatIsMissing(parent: Gtk.Widget, name: string, sentences: readonly string[]): void {
  const dialog = discardWhenClosed(
    new Adw.AlertDialog({
      heading: _('“%s” is back').replace('%s', () => name),
      body: sentences.join('\n'),
    }),
  )
  dialog.add_response('close', _('OK'))
  dialog.present(parent)
}
