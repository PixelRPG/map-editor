import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { GameProjectResource } from '@pixelrpg/engine'
import { discardWhenClosed, MapPreview, signalsOf } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import { type DeletedMap, KEPT_DAYS } from '../../services/deleted-maps.ts'
import type { NotMended } from '../../services/map-comes-back.ts'
import { formatRelativeTime } from '../../services/recent-time.ts'
import { TIME_WORDS } from '../recent-project-row.ts'

const PICTURE_PX = 64

function pictureOf({ mapData }: DeletedMap, project: GameProjectResource): Adw.Bin {
  const preview = new MapPreview()
  void preview.setFromMap(project, mapData)
  return new Adw.Bin({
    widthRequest: PICTURE_PX,
    heightRequest: PICTURE_PX,
    valign: Gtk.Align.CENTER,
    marginTop: 6,
    marginBottom: 6,
    child: preview,
  })
}

/** The maps that were deleted, each with its picture and the way back. */
export function presentDeletedMaps(
  parent: Gtk.Widget,
  {
    maps,
    project,
    nameOf,
  }: { maps: readonly DeletedMap[]; project: GameProjectResource; nameOf: (map: DeletedMap) => string },
  onBringBack: (map: DeletedMap) => void,
): void {
  const dialog = new Adw.Dialog({ title: _('Deleted maps'), contentWidth: 420 })
  const group = new Adw.PreferencesGroup({
    // Translators: %d is a number of days, always more than one.
    description: _('A deleted map stays here for %d days.').replace('%d', String(KEPT_DAYS)),
  })
  for (const map of maps) {
    const name = nameOf(map)
    const row = new Adw.ActionRow({
      title: name,
      // Translators: %s is a time like “today, 14:32”, “yesterday” or “3 days ago”.
      subtitle: _('Deleted: %s').replace('%s', () => formatRelativeTime(map.deletedAt, Date.now(), TIME_WORDS)),
      useMarkup: false,
    })
    row.add_prefix(pictureOf(map, project))
    const button = new Gtk.Button({ label: _('Bring back'), valign: Gtk.Align.CENTER })
    button.update_property(
      [Gtk.AccessibleProperty.LABEL],
      // Translators: for a screen reader; %s is the name of a map.
      [_('Bring “%s” back').replace('%s', () => name)],
    )
    signalsOf(button).connect(button, 'clicked', () => {
      dialog.close()
      onBringBack(map)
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

/** The map is back, but not all of it. A dialog and no toast: this is said nowhere else. */
export function tellWhatIsNotMended(parent: Gtk.Widget, name: string, missing: NotMended): void {
  const dialog = new Adw.AlertDialog({
    heading: _('“%s” is back').replace('%s', () => name),
    body: notMendedWords(missing).join('\n'),
  })
  dialog.add_response('close', _('OK'))
  dialog.present(parent)
}
