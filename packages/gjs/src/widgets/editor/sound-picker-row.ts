import Adw from '@girs/adw-1'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { SoundKind } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import type { ComponentRefOptions } from './component-inspector.ts'
import { isPlayableSoundFile, type SoundChoice, soundDisplayName } from './sound-picker.model.ts'

const DIALOG_WIDTH = 420
const DIALOG_HEIGHT = 520
/** A touch target: every button of the row and the dialog is at least this big. */
const TARGET_PX = 48

/** The row plus the call that moves it to another value without telling `onPick`. */
export interface SoundPickerRow {
  row: Adw.ActionRow
  select(id: string): void
}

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
): SoundPickerRow {
  const row = new Adw.ActionRow({ title, activatable: true, titleLines: 0, subtitleLines: 0, useMarkup: false })
  const choices = (): SoundChoice[] => (refOptions.sounds ?? []).filter((s) => s.kind === kind)
  let value = current

  const subtitle = () => soundDisplayName(choices(), value, _('Missing sound')) || _('(None)')
  const play = previewButton()
  const menu = new Gtk.MenuButton({
    iconName: 'view-more-symbolic',
    valign: Gtk.Align.CENTER,
    cssClasses: ['flat', 'circular'],
    widthRequest: TARGET_PX,
    heightRequest: TARGET_PX,
    tooltipText: _('More'),
  })
  const popover = new Gtk.Popover()
  const clear = new Gtk.Button({ label: _('Clear'), cssClasses: ['flat'], heightRequest: TARGET_PX })
  popover.set_child(clear)
  menu.set_popover(popover)

  const refresh = () => {
    row.set_subtitle(subtitle())
    play.set_sensitive(value !== '' && choices().some((c) => c.value === value))
    clear.set_sensitive(value !== '')
  }
  const stop = () => {
    refOptions.stopSound?.()
    play.set_icon_name('media-playback-start-symbolic')
  }

  play.connect('clicked', () => {
    if (kind === 'music' && play.get_icon_name() === 'media-playback-stop-symbolic') return stop()
    refOptions.previewSound?.(value)
    if (kind === 'music') play.set_icon_name('media-playback-stop-symbolic')
  })
  clear.connect('clicked', () => {
    popover.popdown()
    stop()
    value = ''
    refresh()
    onPick('')
  })
  row.connect('activated', () => {
    presentSoundPicker(row, refOptions, kind, title, value, (id) => {
      value = id
      refresh()
      onPick(id)
    })
  })
  row.connect('unmap', stop)

  row.add_suffix(play)
  row.add_suffix(menu)
  refresh()

  return {
    row,
    select(id) {
      value = id
      refresh()
    },
  }
}

function presentSoundPicker(
  parent: Gtk.Widget,
  refOptions: ComponentRefOptions,
  kind: SoundKind,
  title: string,
  selected: string,
  onChoose: (id: string) => void,
): void {
  const dialog = new Adw.Dialog({ title, contentWidth: DIALOG_WIDTH, contentHeight: DIALOG_HEIGHT })
  const group = new Adw.PreferencesGroup()
  const sounds = (refOptions.sounds ?? []).filter((s) => s.kind === kind)
  if (sounds.length === 0) group.set_description(_('There are no sounds yet.'))

  for (const sound of sounds) {
    const row = new Adw.ActionRow({ title: sound.label, activatable: true, useMarkup: false, titleLines: 0 })
    const play = previewButton()
    play.connect('clicked', () => refOptions.previewSound?.(sound.value))
    row.add_suffix(play)
    if (sound.value === selected) {
      row.add_suffix(new Gtk.Image({ iconName: 'object-select-symbolic', valign: Gtk.Align.CENTER }))
    }
    row.connect('activated', () => {
      dialog.close()
      onChoose(sound.value)
    })
    group.add(row)
  }

  if (refOptions.importSound) {
    const add = new Adw.ActionRow({ title: _('Add a sound…'), activatable: true })
    add.add_prefix(new Gtk.Image({ iconName: 'list-add-symbolic' }))
    add.connect('activated', () => {
      chooseSoundFile(parent, (path) => {
        const id = refOptions.importSound?.(kind, path) ?? null
        if (!id) return
        dialog.close()
        onChoose(id)
      })
    })
    group.add(add)
  }

  const page = new Adw.PreferencesPage()
  page.add(group)
  const header = new Adw.HeaderBar()
  const view = new Adw.ToolbarView()
  view.add_top_bar(header)
  view.set_content(page)
  dialog.set_child(view)
  dialog.connect('closed', () => refOptions.stopSound?.())
  dialog.present(parent)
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
