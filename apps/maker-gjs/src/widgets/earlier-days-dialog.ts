import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { GameProjectResource } from '@pixelrpg/engine'
import { discardWhenClosed, MapPreview, signalsOf } from '@pixelrpg/gjs'
import { uiLocale } from '@pixelrpg/gjs/ui-locale'
import { gettext as _, ngettext } from 'gettext'

import type { EarlierDay } from '../services/earlier-days.ts'
import { removeTree } from '../services/project-scaffold.ts'
import { wordsForDate } from '../services/recent-time.ts'

const PICTURE_PX = 64

/** "25 December", with the year when that is another one. */
export function dateOf({ changedAt }: Pick<EarlierDay, 'changedAt'>, now = Date.now(), locale = uiLocale()): string {
  const day = new Date(changedAt)
  return wordsForDate(day, day.getFullYear() !== new Date(now).getFullYear(), locale)
}

/** How a child calls the day: yesterday, a day of the week, else the date. */
export function dayTitle(day: Pick<EarlierDay, 'changedAt'>, now = Date.now(), locale = uiLocale()): string {
  const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)
  const ago = Math.round((midnight(now) - midnight(day.changedAt)) / 86_400_000)
  if (ago === 1) return _('Yesterday')
  if (ago > 1 && ago < 7) return new Date(day.changedAt).toLocaleDateString(locale, { weekday: 'long' })
  return dateOf(day, now, locale)
}

/** What the dialog needs of the app. */
export interface EarlierDaysHost {
  days: readonly EarlierDay[]
  /** Write the game as it was on `day` into a folder. */
  writeTo(day: EarlierDay, folder: string): boolean
  onOpen(day: EarlierDay): void
  /** Closed without a day. */
  onLeft?(): void
}

/** Load the picture of a day from a folder that is gone again afterwards. */
async function loadPicture(preview: MapPreview, day: EarlierDay, { writeTo }: EarlierDaysHost): Promise<void> {
  const { mapId } = day
  if (!mapId) return
  const folder = GLib.dir_make_tmp('pixelrpg-day-XXXXXX')
  try {
    if (!writeTo(day, folder)) return
    const project = new GameProjectResource(`${folder}/game-project.json`, { initialMapId: mapId })
    await project.load()
    await preview.setFromResource(project, mapId)
  } catch (error) {
    console.warn('[EarlierDays] No picture of a day:', error)
  } finally {
    removeTree(folder)
  }
}

function openButton(title: string, onOpen: () => void): Gtk.Button {
  const button = new Gtk.Button({
    // In two lines on a phone, where the day and its picture need the room.
    child: new Gtk.Label({
      label: _('Open as a copy'),
      wrap: true,
      widthChars: 9,
      maxWidthChars: 11,
      justify: Gtk.Justification.CENTER,
    }),
    valign: Gtk.Align.CENTER,
  })
  button.update_property(
    [Gtk.AccessibleProperty.LABEL],
    // Translators: for a screen reader; %s is a day like “Yesterday”, “Saturday” or “25 December”.
    [_('Open as a copy: %s').replace('%s', () => title)],
  )
  signalsOf(button).connect(button, 'clicked', onOpen)
  return button
}

/** A game did not open, which `words` say, but the app still has it as it was. A dialog: a message would be gone too soon. */
export function offerEarlierDays(
  parent: Gtk.Widget,
  words: string,
  onLook: () => void,
  onLeft: () => void = () => {},
): void {
  const dialog = discardWhenClosed(
    new Adw.AlertDialog({
      heading: words,
      body: _('But you can still open it as it was on an earlier day.'),
    }),
  )
  dialog.add_response('close', _('Not now'))
  dialog.add_response('look', _('How it used to be'))
  dialog.set_response_appearance('look', Adw.ResponseAppearance.SUGGESTED)
  dialog.set_default_response('look')
  dialog.connect('response', (_dialog, response) => {
    if (response === 'look') onLook()
    else onLeft()
  })
  dialog.present(parent)
}

/** The days on which a game was different, each with a picture of what was built last and the way to a copy. */
export function presentEarlierDays(parent: Gtk.Widget, host: EarlierDaysHost): Adw.Dialog {
  const dialog = new Adw.Dialog({ title: _('How it used to be'), contentWidth: 460 })
  const group = new Adw.PreferencesGroup({
    description: _('Open your game as it was at the end of a day. You get a copy, and today’s game stays as it is.'),
  })
  const pictures: (() => Promise<void>)[] = []
  let isChosen = false
  for (const day of host.days) {
    const title = dayTitle(day)
    const date = dateOf(day)
    const maps = ngettext('%d map', '%d maps', day.mapCount).replace('%d', String(day.mapCount))
    const row = new Adw.ActionRow({ title, subtitle: title === date ? maps : `${date}\n${maps}`, useMarkup: false })
    const preview = new MapPreview()
    pictures.push(() => loadPicture(preview, day, host))
    row.add_prefix(
      new Adw.Bin({
        widthRequest: PICTURE_PX,
        heightRequest: PICTURE_PX,
        valign: Gtk.Align.CENTER,
        marginTop: 6,
        marginBottom: 6,
        child: preview,
      }),
    )
    row.add_suffix(
      openButton(title, () => {
        isChosen = true
        dialog.close()
        host.onOpen(day)
      }),
    )
    group.add(row)
  }
  const page = new Adw.PreferencesPage()
  page.add(group)
  const view = new Adw.ToolbarView({ content: page })
  view.add_top_bar(new Adw.HeaderBar())
  dialog.set_child(view)
  let isOpen = true
  signalsOf(dialog).connect(dialog, 'closed', () => {
    isOpen = false
    if (!isChosen) host.onLeft?.()
  })
  discardWhenClosed(dialog).present(parent)
  void (async () => {
    // One after the other, the newest first: each is a whole game to read.
    for (const load of pictures) if (isOpen) await load()
  })()
  return dialog
}
