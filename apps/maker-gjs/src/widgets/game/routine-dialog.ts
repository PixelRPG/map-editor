import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { RoutineDefinition } from '@pixelrpg/engine'
import { type ActionPlace, type ComponentRefOptions, whenShown } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { CheckupLink } from '../../services/game-checkup.model.ts'
import type { RoutineRow, RoutineUsageRow } from '../../services/game-routines.model.ts'
import { actionListField } from './action-list-field.ts'
import { usageTitle } from './usage-title.ts'

const DIALOG_WIDTH = 520
const DIALOG_HEIGHT = 640
/** How many places the "still used" message names before it counts the rest. */
const NAMED_PLACES = 6

export interface RoutineDialogCallbacks {
  /** Store the whole routine; every edit on the page is one call. */
  save(routine: RoutineDefinition): void
  /** Remove it (only asked while nothing runs it). */
  remove(): void
  /** Follow a "Used in" row; the dialog has closed by then. */
  open(link: CheckupLink): void
}

/** A routine's page while it is open. */
export interface RoutineDialog {
  readonly routineId: string
  /** Close it as the person would: a name or note typed but not applied is stored. */
  close(): void
  /**
   * The routine or its project is gone: close and store nothing more, or
   * the page would write the routine back.
   */
  discard(): void
  onClosed(handler: () => void): void
  /** The project changed, here or on a peer: show it without closing anything. */
  update(row: RoutineRow, refOptions: ComponentRefOptions): void
  /** Show the action at `place` open; `then` runs once it is on screen. */
  revealAction(place: ActionPlace, then: () => void): void
}

/** An entry row that stores on its apply button, and follows the project while nobody is editing it. */
function liveEntry(title: string, value: string, apply: (text: string) => void) {
  const row = new Adw.EntryRow({ title, text: value, showApplyButton: true })
  let stored = value
  const commit = () => {
    const text = row.get_text().trim()
    if (text === stored) return
    stored = text
    apply(text)
  }
  row.connect('apply', commit)
  return {
    row,
    commit,
    follow(next: string) {
      if (next === stored) return
      const untouched = row.get_text() === stored
      stored = next
      if (!untouched) return
      const cursor = row.get_position()
      // Off while writing, or the row offers to apply what the project already holds.
      row.set_show_apply_button(false)
      row.set_text(next)
      row.set_show_apply_button(true)
      row.set_position(cursor)
    },
  }
}

function usageRow(usage: RoutineUsageRow, open: (link: CheckupLink) => void): Adw.ActionRow {
  const row = new Adw.ActionRow({
    title: usageTitle(usage),
    subtitle: usage.mapName ? _('On %s').replace('%s', () => usage.mapName ?? '') : '',
    useMarkup: false,
    titleLines: 2,
    activatable: usage.link !== null,
  })
  const link = usage.link
  if (link) {
    row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
    row.connect('activated', () => open(link))
  }
  return row
}

/** Say why a used routine stays, naming the places. */
function presentStillUsed(parent: Gtk.Widget, row: RoutineRow): void {
  const places = row.usages.map((usage) => {
    const name = usageTitle(usage)
    return usage.mapName ? `${name} (${usage.mapName})` : name
  })
  const shown = places.slice(0, NAMED_PLACES).map((place) => `• ${place}`)
  if (places.length > NAMED_PLACES) shown.push('…')
  const alert = new Adw.AlertDialog({
    heading: _('This routine is still used'),
    body: `${_('Take it out of these places first:')}\n${shown.join('\n')}`,
  })
  alert.add_response('close', _('OK'))
  alert.set_close_response('close')
  alert.present(parent)
}

/**
 * One routine's page: its name, a note, its actions, where it runs and its
 * removal. There is no Save button: every change is stored at once, like a
 * thing's in the Library, so a peer sees it and a redraw cannot lose it.
 */
export function presentRoutineDialog(
  parent: Gtk.Widget,
  initial: RoutineRow,
  refOptions: ComponentRefOptions,
  fullView: boolean,
  callbacks: RoutineDialogCallbacks,
): RoutineDialog {
  let current = initial
  let discarded = false
  // Checked on every write: a pick made just before a removal commits on idle, after it.
  const save = (change: { name?: string; note?: string; actions?: RoutineDefinition['actions'] }) => {
    if (discarded) return
    const { id, name, note, actions } = { ...current, ...change }
    current = { ...current, ...change }
    callbacks.save({ id, name, ...(note ? { note } : {}), actions: [...actions] })
  }

  const dialog = new Adw.Dialog({ title: initial.name, contentWidth: DIALOG_WIDTH, contentHeight: DIALOG_HEIGHT })

  const name = liveEntry(_('Name'), initial.name, (text) => {
    // A routine without a name could not be picked: keep the old one.
    if (!text) return name.follow(current.name)
    save({ name: text })
    dialog.set_title(text)
    editor.setOwnerName(text)
  })
  const note = liveEntry(_('Note (only you see it)'), initial.note, (text) => save({ note: text }))
  const nameGroup = new Adw.PreferencesGroup()
  nameGroup.add(name.row)
  nameGroup.add(note.row)

  const editor = actionListField({
    title: _('Actions'),
    emptyText: _('Nothing happens yet. Add what this routine should do.'),
    ownerName: initial.name,
    routineId: initial.id,
    refOptions,
    fullView,
    actions: initial.actions,
    onChange: (actions) => save({ actions }),
  })

  const usedIn = new Adw.PreferencesGroup({ title: _('Used in') })
  let usageRows: Gtk.Widget[] = []
  let shownUsages = ''
  const showUsages = () => {
    const next = JSON.stringify(current.usages)
    if (next === shownUsages) return
    shownUsages = next
    for (const row of usageRows) usedIn.remove(row as Adw.ActionRow)
    usageRows = current.usages.map((usage) =>
      usageRow(usage, (link) => {
        dialog.close()
        callbacks.open(link)
      }),
    )
    for (const row of usageRows) usedIn.add(row as Adw.ActionRow)
    usedIn.set_description(
      current.usages.length === 0 ? _('Nowhere yet. Add “Run a routine” to a list of actions.') : '',
    )
  }
  showUsages()

  const remove = new Adw.ButtonRow({ title: _('Remove routine') })
  remove.add_css_class('destructive-action')
  remove.connect('activated', () => {
    if (current.usages.length > 0) presentStillUsed(dialog, current)
    else callbacks.remove()
  })
  const removeGroup = new Adw.PreferencesGroup()
  removeGroup.add(remove)

  const page = new Adw.PreferencesPage()
  for (const group of [nameGroup, editor, usedIn, removeGroup]) page.add(group)
  const view = new Adw.ToolbarView({ content: page })
  view.add_top_bar(new Adw.HeaderBar())
  dialog.set_child(new Adw.ToastOverlay({ child: view }))
  // A name or note typed but not applied is meant: keep it.
  dialog.connect('closed', () => {
    name.commit()
    note.commit()
  })
  dialog.present(parent)
  // Start on the page, not in the name: a focused entry raises a phone's keyboard,
  // and one key would replace the selected name. Tab leads on from here. Only a
  // grab after `present` holds; the dialog's own first choice is the name.
  view.set_focusable(true)
  view.grab_focus()

  return {
    routineId: initial.id,
    close() {
      dialog.close()
    },
    discard() {
      discarded = true
      dialog.force_close()
    },
    onClosed(handler) {
      dialog.connect('closed', handler)
    },
    update(row, options) {
      current = row
      name.follow(row.name)
      note.follow(row.note)
      dialog.set_title(row.name)
      editor.setOwnerName(row.name)
      editor.setRefOptions(options)
      editor.setData({ type: 'actions', actions: row.actions } as never)
      showUsages()
    },
    revealAction(place, then) {
      whenShown(editor, () => {
        editor.reveal(place)
        then()
      })
    },
  }
}
