import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { SoundKind } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { choicePickerRow, type PickerRow, TARGET_PX } from './choice-picker-row.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { isPlayableSoundFile, type SoundChoice, soundDisplayName } from './sound-picker.model.ts'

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
  const choices = (): SoundChoice[] => (refOptions.sounds ?? []).filter((s) => s.kind === kind)
  const play = previewButton()
  let value = current
  const stop = () => {
    refOptions.stopSound?.()
    play.set_icon_name('media-playback-start-symbolic')
  }
  play.connect('clicked', () => {
    if (kind === 'music' && play.get_icon_name() === 'media-playback-stop-symbolic') return stop()
    refOptions.previewSound?.(value)
    if (kind === 'music') play.set_icon_name('media-playback-stop-symbolic')
  })

  const picker = choicePickerRow({
    title,
    current,
    describe: (id) => soundDisplayName(choices(), id, _('Missing sound')) || none,
    choices,
    emptyText: _('There are no sounds yet.'),
    add: refOptions.importSound
      ? {
          title: _('Add a sound…'),
          run: (anchor, picked) =>
            chooseSoundFile(anchor, (path) => {
              const id = refOptions.importSound?.(kind, path) ?? null
              if (id) picked(id)
            }),
        }
      : undefined,
    suffixes: [play],
    choiceSuffix: (id) => {
      const preview = previewButton()
      preview.connect('clicked', () => refOptions.previewSound?.(id))
      return preview
    },
    onRefresh: (id) => {
      value = id
      play.set_sensitive(id !== '' && choices().some((c) => c.value === id))
    },
    onStop: stop,
    onPick,
    place,
  })
  picker.row.connect('unmap', stop)
  return picker
}

function chooseSoundFile(parent: Gtk.Widget, onChosen: (path: string) => void): void {
  const dialog = new Gtk.FileDialog({ title: _('Add a sound…'), modal: true })
  const filter = new Gtk.FileFilter()
  filter.set_name(_('Sound files'))
  for (const ext of ['ogg', 'wav', 'mp3', 'flac', 'opus']) {
    filter.add_suffix(ext)
  }
  const filters = new Gio.ListStore({ item_type: Gtk.FileFilter.$gtype })
  filters.append(filter)
  dialog.set_filters(filters)
  dialog.set_default_filter(filter)
  const root = parent.get_root()
  dialog.open(root instanceof Gtk.Window ? root : null, null, (_d, result) => {
    try {
      const path = dialog.open_finish(result)?.get_path()
      if (path && isPlayableSoundFile(GLib.path_get_basename(path))) onChosen(path)
    } catch (error) {
      if (error instanceof Error && !error.message.includes('Dismissed')) {
        console.warn('[sound-picker] file dialog:', error)
      }
    }
  })
}
