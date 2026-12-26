import Gio from '@girs/gio-2.0'
import Gtk from '@girs/gtk-4.0'
import type { SoundKind } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { signalsOf } from '../../utils/discard.ts'
import {
  type ChoiceListOptions,
  type ChoiceMaker,
  choicePickerRow,
  type PickerRow,
  presentChoices,
  TARGET_PX,
} from './choice-picker-row.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { openWhereLast, rememberFolder } from '../../utils/last-folder.ts'
import { SOUND_FILE_ENDINGS, type SoundChoice, soundDisplayName } from './sound-picker.model.ts'

/** The row plus the call that moves it to another value without telling `onPick`. */
export type SoundPickerRow = PickerRow

function previewButton(): Gtk.Button {
  return new Gtk.Button({
    iconName: 'media-playback-start-symbolic',
    valign: Gtk.Align.CENTER,
    cssClasses: ['flat', 'circular'],
    widthRequest: TARGET_PX,
    heightRequest: TARGET_PX,
    tooltipText: _('Preview'),
  })
}

function soundsOf(refOptions: ComponentRefOptions, kind: SoundKind): SoundChoice[] {
  return (refOptions.sounds ?? []).filter((s) => s.kind === kind)
}

/** The two ways to a sound of one's own: the microphone, and a file. */
export function soundMakers(
  refOptions: Pick<ComponentRefOptions, 'importSound' | 'recordSound'>,
  kind: SoundKind,
): ChoiceMaker[] {
  const { importSound, recordSound } = refOptions
  const makers: ChoiceMaker[] = []
  const hand = (made: Promise<string | null>, picked: (id: string) => void) =>
    void made.then((id) => {
      if (id) picked(id)
    })
  if (recordSound) {
    makers.push({
      title: _('Record a sound…'),
      icon: 'audio-input-microphone-symbolic',
      run: (anchor, picked) => hand(recordSound(kind, anchor), picked),
    })
  }
  if (importSound) {
    makers.push({
      title: _('Add a sound…'),
      run: (anchor, picked) => chooseSoundFile(anchor, (path) => hand(importSound(kind, path), picked)),
    })
  }
  return makers
}

/** The list of sounds to choose from, each with a preview, and the way to a new one. */
function soundList(refOptions: ComponentRefOptions, kind: SoundKind, title: string): ChoiceListOptions {
  return {
    title,
    choices: () => soundsOf(refOptions, kind),
    emptyText: _('There are no sounds yet.'),
    add: soundMakers(refOptions, kind),
    addFirst: true,
    choiceSuffix: (id) => {
      const preview = previewButton()
      signalsOf(preview).connect(preview, 'clicked', () => refOptions.previewSound?.(id))
      return preview
    },
  }
}

/** The list of music on its own, for a place without a row. "No music" is in it while there is some to take away. */
export function presentMusicPicker(
  parent: Gtk.Widget,
  refOptions: ComponentRefOptions,
  current: string,
  onPick: (soundId: string) => void,
): void {
  const list = soundList(refOptions, 'music', _('Music'))
  const none = current ? [{ value: '', label: _('No music') }] : []
  const options: ChoiceListOptions = {
    ...list,
    choices: () => [...none, ...list.choices()],
    choiceSuffix: (id) => (id ? (list.choiceSuffix?.(id) ?? null) : null),
    onStop: () => refOptions.stopSound?.(),
  }
  presentChoices(parent, options, current, (id) => {
    if (id !== current) onPick(id)
  })
}

/**
 * The sound picker row of the action list and the inspector: the chosen
 * sound by name (never its id), a preview button, and a "⋯" menu that
 * clears it. Tapping the row opens the bank filtered by `kind`.
 */
export function soundPickerRow(
  refOptions: ComponentRefOptions,
  kind: SoundKind,
  current: string,
  title: string,
  onPick: (soundId: string) => void,
  { none = _('(None)'), place }: { none?: string; place?: string } = {},
): SoundPickerRow {
  const choices = () => soundsOf(refOptions, kind)
  const play = previewButton()
  let value = current
  const stop = () => {
    refOptions.stopSound?.()
    play.set_icon_name('media-playback-start-symbolic')
  }
  signalsOf(play).connect(play, 'clicked', () => {
    if (kind === 'music' && play.get_icon_name() === 'media-playback-stop-symbolic') return stop()
    refOptions.previewSound?.(value)
    if (kind === 'music') play.set_icon_name('media-playback-stop-symbolic')
  })

  const picker = choicePickerRow({
    current,
    describe: (id) => soundDisplayName(choices(), id, _('Missing sound')) || none,
    ...soundList(refOptions, kind, title),
    suffixes: [play],
    onRefresh: (id) => {
      value = id
      play.set_sensitive(id !== '' && choices().some((c) => c.value === id))
    },
    onStop: stop,
    onPick,
    place,
  })
  signalsOf(picker.row).connect(picker.row, 'unmap', stop)
  return picker
}

/** Let the person pick a file with a sound in it. Whoever takes it says why one does not fit. */
export function chooseSoundFile(parent: Gtk.Widget, onChosen: (path: string) => void): void {
  const dialog = new Gtk.FileDialog({ title: _('Add a sound…'), modal: true })
  const filter = new Gtk.FileFilter()
  filter.set_name(_('Sound files'))
  for (const ending of SOUND_FILE_ENDINGS) filter.add_suffix(ending)
  const filters = new Gio.ListStore({ item_type: Gtk.FileFilter.$gtype })
  filters.append(filter)
  dialog.set_filters(filters)
  dialog.set_default_filter(filter)
  openWhereLast(dialog, 'sounds')
  const root = parent.get_root()
  dialog.open(root instanceof Gtk.Window ? root : null, null, (_d, result) => {
    try {
      const file = dialog.open_finish(result)
      rememberFolder(file, 'sounds')
      const path = file?.get_path()
      if (path) onChosen(path)
    } catch (error) {
      if (error instanceof Error && !error.message.includes('Dismissed')) {
        console.warn('[sound-picker] file dialog:', error)
      }
    }
  })
}
