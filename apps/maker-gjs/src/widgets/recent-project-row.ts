import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { MapPreview, signalsOf } from '@pixelrpg/gjs'
import { uiLocale } from '@pixelrpg/gjs/ui-locale'
import { gettext as _, ngettext } from 'gettext'

import { buildGameMenuButton, type GameMenuActions } from './game-menu-button.ts'
import type { RecentProjectEntry } from '../services/recent-projects.ts'
import { ownVersionName } from '../services/session-sentences.ts'
import { formatExactTime, formatRelativeTime, type TimeWords, wordsForDate } from '../services/recent-time.ts'

/** So many lines a sentence or two takes on a phone with large letters, beside the menu of the game. What is longer ends in "…", or a list were one game. */
const LINES_OF_WORDS = 5

export const TIME_WORDS: TimeWords = {
  today: (clock) => _('today, %s').replace('%s', () => clock),
  yesterday: () => _('yesterday'),
  daysAgo: (days) => ngettext('%d day ago', '%d days ago', days).replace('%d', () => `${days}`),
  lastWeek: () => _('last week'),
  weeksAgo: (weeks) => ngettext('%d week ago', '%d weeks ago', weeks).replace('%d', () => `${weeks}`),
  date: (day, otherYear) => wordsForDate(day, otherYear, uiLocale()),
}

export function recentTitle({ name, ownVersion }: RecentProjectEntry): string {
  const title = name || _('Game without a name')
  return ownVersion ? ownVersionName(title, ownVersion) : title
}

/** Whose work a copy from a shared session is; `null` for a game of one's own. */
export function whoBuiltIt({ shared, ownVersion, builtWith }: RecentProjectEntry): string | null {
  if (!shared) return null
  if (ownVersion) return _('You went on alone here')
  return builtWith ? _('Built together with %s').replace('%s', () => builtWith) : _('Built together')
}

/** When the game was last changed: the moment itself where its name is not enough to know it by. */
export function whenChanged({ changedAt, openedAt, namesake }: RecentProjectEntry): string | null {
  const when = changedAt || openedAt
  if (!when) return null
  return (namesake ? formatExactTime : formatRelativeTime)(when, Date.now(), TIME_WORDS)
}

/**
 * One row for a game, shared by the welcome view's recents column and
 * the dialog with all games so both render the same game the same way.
 *
 * An entry whose project file has vanished is rendered as a greyed-out
 * "missing" row rather than dropped: the path may be an unmounted drive
 * or a checkout that comes back, and silently deleting a bookmark the
 * user still recognises is worse than showing it as unavailable. Such a
 * row is insensitive (it cannot be opened into a guaranteed load
 * failure) and — the part that actually cost something — gets no
 * {@link MapPreview}, which is what used to log a full `FetchError`
 * stack trace per entry, on every visit to the welcome view. One with
 * earlier days can be tapped: they are what is offered then.
 *
 * `menu` puts the game's own menu at the end; the dialog has none, because
 * the game it is opened over may be one of the list.
 *
 * `loadPicture` is handed what loads the picture, for a list that is longer
 * than the screen; without it the picture is loaded right away.
 */
export function buildRecentProjectRow(
  recent: RecentProjectEntry,
  onOpen: (path: string) => void,
  menu?: GameMenuActions,
  loadPicture: (load: () => void) => void = (load) => void Promise.resolve().then(load),
): Adw.ActionRow {
  // "<N maps> · <when>", and what its author says of it below; parts drop out when
  // unknown (sceneCount is absent on entries recorded before the field existed).
  const isLost = recent.missing && !recent.earlier
  const parts: string[] = []
  if (recent.missing) parts.push(_('Missing — file not found'))
  const builtBy = whoBuiltIt(recent)
  if (builtBy) parts.push(builtBy)
  if (recent.sceneCount)
    parts.push(recent.sceneCount === 1 ? _('1 map') : _('%d maps').replace('%d', String(recent.sceneCount)))
  const when = whenChanged(recent)
  if (when) parts.push(when)
  // A paragraph of its own: the limit counts for each, so a long one takes nothing of the line above.
  const words = recent.caption.trim().replace(/\s+/g, ' ')
  const row = new Adw.ActionRow({
    // Names as they are: `&` and `<` are allowed, and a shared game's name is somebody else's.
    // Set before them, or they are read as markup once.
    use_markup: false,
    subtitle_lines: LINES_OF_WORDS,
    tooltip_text: recent.shared ? null : recent.path,
    activatable: !isLost,
    sensitive: !isLost,
  })
  row.title = recentTitle(recent)
  row.subtitle = [parts.join(' · '), words].filter(Boolean).join('\n') || recent.path
  if (isLost) {
    row.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', pixel_size: 16 }))
    row.add_suffix(new Gtk.Image({ icon_name: 'action-unavailable-symbolic', pixel_size: 12 }))
    return row
  }
  // Live map thumbnail — same MapPreview pipeline as the template cards.
  const preview = new MapPreview()
  preview.set_size_request(48, 32)
  preview.add_css_class('engine-canvas')
  preview.valign = Gtk.Align.CENTER
  if (!recent.missing) loadPicture(() => void preview.loadProject(recent.path).catch(() => {}))
  row.add_prefix(preview)
  if (menu) {
    const button = buildGameMenuButton(recent, menu)
    button.add_css_class('flat')
    row.add_suffix(button)
  } else {
    row.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic', pixel_size: 12 }))
  }
  signalsOf(row).connect(row, 'activated', () => onOpen(recent.path))
  return row
}
