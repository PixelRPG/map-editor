import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { MapMood } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import { ProjectField } from '../common/project-field.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { sayGone } from './keep-focus.ts'
import { type MoodPickerOptions, moodPickerRow } from './mood-picker-row.ts'
import { soundPickerRow } from './sound-picker-row.ts'

/** What the dialog shows of a zone. */
export interface ZoneSettings {
  name: string
  /** The zone's music, or `''` where it plays the map's. */
  soundId: string
  /** The zone's mood, or `''` where it has the map's. */
  mood: MapMood | ''
}

export interface ZoneDialogOptions extends ZoneSettings {
  /** The sound bank and its previews; read on every use. */
  refOptions: ComponentRefOptions
  /** The project has sound switched on. */
  soundOn: boolean
  /** The map the zone is on, for the pictures of the moods and the one the zone has from it. */
  moodMap: MoodPickerOptions['map']
  onRename(name: string): void
  /** `''` = the zone plays what the map plays. */
  onMusic(soundId: string): void
  /** `null` = the zone has the mood of the map. */
  onMood(mood: MapMood | null): void
  /** Delete was tapped; the dialog closes next. */
  onDelete(): void
}

export interface ZoneDialog {
  readonly dialog: Adw.Dialog
  /** Somebody else deleted the zone: say so, and close. */
  gone(): void
  /** Follow a change that did not come from this dialog (undo, a peer), also of the map or the game systems. */
  update(zone: ZoneSettings): void
}

/**
 * One zone's name, music and mood, and the way to delete it. A sheet on a phone.
 *
 * The music and the mood count when they are picked, the name when it is
 * finished, see {@link ProjectField}.
 */
export function presentZoneDialog(parent: Gtk.Widget, options: ZoneDialogOptions): ZoneDialog {
  let shownName = options.name
  let isDeleting = false
  const dialog = new Adw.Dialog({ title: _('Zone'), contentWidth: 360 })
  const nameRow = new Adw.EntryRow({ title: _('Name'), useMarkup: false, text: options.name })
  const name = new ProjectField(nameRow, { isName: true, write: (words) => options.onRename(words) })

  const music = soundPickerRow(
    options.refOptions,
    'music',
    options.soundId,
    _('Music'),
    (soundId) => options.onMusic(soundId),
    { none: _('Same as the map') },
  )
  const musicGroup = new Adw.PreferencesGroup({ description: options.soundOn ? '' : _('Sound is off in this game') })
  musicGroup.add(music.row)
  music.row.set_sensitive(options.soundOn)

  const mood = moodPickerRow(
    { map: options.moodMap, ofZone: true, placeName: () => shownName, onPick: (picked) => options.onMood(picked) },
    options.mood,
  )
  const moodGroup = new Adw.PreferencesGroup()
  moodGroup.add(mood.row)

  const nameGroup = new Adw.PreferencesGroup()
  nameGroup.add(nameRow)
  const remove = new Adw.ButtonRow({ title: _('Delete zone') })
  // Added, not set: the row's own classes make it look like a button.
  remove.add_css_class('destructive-action')
  signalsOf(remove).connect(remove, 'activated', () => {
    name.release()
    isDeleting = true
    // Before the close: the dialog gives the focus back to the row's "⋯", and
    // a row that goes after that sends the focus off and the page scrolls away.
    options.onDelete()
    dialog.close()
  })
  const removeGroup = new Adw.PreferencesGroup()
  removeGroup.add(remove)

  const page = new Adw.PreferencesPage()
  page.add(nameGroup)
  page.add(musicGroup)
  page.add(moodGroup)
  page.add(removeGroup)
  const view = new Adw.ToolbarView({ content: page })
  view.add_top_bar(new Adw.HeaderBar())
  dialog.set_child(view)
  dialog.connect('closed', () => name.commit())
  discardWhenClosed(dialog).present(parent)

  return {
    dialog,
    gone() {
      // Deleted from here: the button closes it.
      if (isDeleting) return
      sayGone(dialog, shownName)
      dialog.force_close()
    },
    update(zone) {
      shownName = zone.name
      name.show(zone.name)
      music.select(zone.soundId)
      mood.select(zone.mood)
    },
  }
}
