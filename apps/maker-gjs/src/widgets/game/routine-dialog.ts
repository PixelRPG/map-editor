import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { RoutineDefinition } from '@pixelrpg/engine'
import {
  type ActionPlace,
  canStartOn,
  type ComponentRefOptions,
  discardWhenClosed,
  ProjectField,
  sayGone,
  signalsOf,
  whenShown,
} from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { CheckupLink } from '../../services/game-checkup.model.ts'
import type { RoutineRow, RoutineUsageRow } from '../../services/game-routines.model.ts'
import { linkNaming } from '../../services/link-row.ts'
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
  /** Whether its rows may lead to another page of the window. */
  readonly mayLeave: boolean
  /** Close it as the person would: a name or note still being typed is stored. */
  close(): void
  /**
   * The routine or its project is gone: close and store nothing more, or
   * the page would write the routine back.
   */
  discard(): void
  /** Somebody else removed the routine: say so, and close. */
  gone(): void
  onClosed(handler: () => void): void
  /** The project changed, here or on a peer: show it without closing anything. */
  update(row: RoutineRow, refOptions: ComponentRefOptions): void
  /** Show the action at `place` open; `then` runs once it is on screen. */
  revealAction(place: ActionPlace, then: () => void): void
}

function usageRow(usage: RoutineUsageRow, mayLeave: boolean, open: (link: CheckupLink) => void): Adw.ActionRow {
  const link = mayLeave ? usage.link : null
  const row = new Adw.ActionRow({
    title: usageTitle(usage),
    subtitle: usage.mapName ? _('On %s').replace('%s', () => usage.mapName ?? '') : '',
    useMarkup: false,
    titleLines: 2,
    activatable: link !== null,
  })
  if (link) {
    row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
    signalsOf(row).connect(row, 'activated', () => open(link))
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
  { refOptions, fullView, mayLeave }: { refOptions: ComponentRefOptions; fullView: boolean; mayLeave: boolean },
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

  const nameRow = new Adw.EntryRow({ title: _('Name'), text: initial.name })
  const name = new ProjectField(nameRow, {
    isName: true,
    write: (text) => {
      save({ name: text })
      dialog.set_title(text)
      editor.setOwnerName(text)
    },
  })
  const noteRow = new Adw.EntryRow({ title: _('Note (only you see it)'), text: initial.note })
  const note = new ProjectField(noteRow, { write: (text) => save({ note: text.trim() }) })
  const nameGroup = new Adw.PreferencesGroup()
  nameGroup.add(nameRow)
  nameGroup.add(noteRow)

  const editor = actionListField({
    title: _('Actions'),
    emptyText: _('Nothing happens yet. Add what this routine should do.'),
    ownerName: initial.name,
    routineId: initial.id,
    refOptions,
    fullView,
    mayLeave,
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
      usageRow(usage, mayLeave, (link) => {
        dialog.close()
        callbacks.open(linkNaming(link, initial.id))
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
  signalsOf(remove).connect(remove, 'activated', () => {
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
  dialog.connect('closed', () => {
    name.commit()
    note.commit()
  })
  discardWhenClosed(dialog).present(parent)
  const pageName = _('Routine')
  // Start on the page, not in the name: a focused entry raises a phone's keyboard,
  // and one key would replace the selected name. Tab leads on from here. The
  // dialog's own first choice is the name, and it makes it once it is on screen.
  canStartOn(view, pageName)
  view.grab_focus()
  whenShown(view, () => {
    const at = dialog.get_root()?.get_focus()
    if (!(at instanceof Gtk.Text) || !at.is_ancestor(nameRow)) return
    at.select_region(0, 0)
    view.grab_focus()
  })

  return {
    routineId: initial.id,
    mayLeave,
    close() {
      dialog.close()
    },
    discard() {
      discarded = true
      dialog.force_close()
    },
    gone() {
      discarded = true
      sayGone(dialog, current.name)
      dialog.force_close()
    },
    onClosed(handler) {
      dialog.connect('closed', handler)
    },
    update(row, options) {
      current = row
      name.show(row.name)
      note.show(row.note)
      dialog.set_title(row.name)
      editor.setOwnerName(row.name)
      editor.setRefOptions(options)
      editor.setData({ type: 'actions', actions: row.actions } as never)
      showUsages()
    },
    revealAction(place, then) {
      whenShown(editor, () => editor.reveal(place, then))
    },
  }
}
