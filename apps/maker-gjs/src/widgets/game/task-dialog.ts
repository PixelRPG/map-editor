import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import { type Condition, resolveText, type TaskData, type TextLanguages, taskFlagId } from '@pixelrpg/engine'
import {
  canStartOn,
  type ComponentRefOptions,
  ConditionEditor,
  discardWhenClosed,
  firstQuestion,
  localizedEntryRow,
  sayGone,
  signalsOf,
  TextLanguageState,
} from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

const DIALOG_WIDTH = 520
const DIALOG_HEIGHT = 640

/** One task and where it stands, as its page shows them. */
export interface TaskPageData {
  readonly task: TaskData
  /** Its place in the author's order, from 0. */
  readonly index: number
  readonly count: number
  /** Nothing in the game ticks it off yet. */
  readonly neverDone: boolean
  readonly languages: TextLanguages
  readonly refOptions: ComponentRefOptions
}

export interface TaskDialogCallbacks {
  /** Store the whole task; every edit on the page is one call. */
  save(task: TaskData): void
  move(by: -1 | 1): void
  remove(): void
  /** Go to the list of things and people; the page has closed by then. */
  openThings(): void
}

/** A task's page while it is open. */
export interface TaskDialog {
  readonly taskId: string
  close(): void
  /** The task or its project is gone: close and store nothing more. */
  discard(): void
  /** Somebody else deleted the task: say so, and close. */
  gone(): void
  onClosed(handler: () => void): void
  update(data: TaskPageData): void
}

/** The flag that has to be set for `condition` to hold, if that is all it takes. */
function flagToSet(condition: Condition): string | null {
  const type = 'type' in condition ? condition.type : 'flag-is'
  if (type !== 'flag-is' || !('flag' in condition)) return null
  const equals = 'equals' in condition ? condition.equals : undefined
  return equals === undefined || equals === true ? condition.flag : null
}

/** A title and a note, written in whichever of the game's languages the row's switch says. */
function textRows(current: () => TaskData, save: (change: Partial<TaskData>) => void, state: TextLanguageState) {
  const title = localizedEntryRow({
    title: _('Title'),
    state,
    get: () => current().title,
    set: (next) => {
      // A task keeps its title when that is emptied.
      if (resolveText(next, state.fallback, state.fallback).trim()) save({ title: next })
    },
  })

  const note = localizedEntryRow({
    title: _('Note for the player'),
    state,
    get: () => current().note,
    set: (next) => {
      const words = typeof next === 'string' ? [next] : Object.values(next)
      save({ note: words.some((word) => word.trim()) ? next : undefined })
    },
  })

  const group = new Adw.PreferencesGroup()
  group.add(title.row)
  group.add(note.row)
  return {
    group,
    commit: () => {
      title.commit()
      note.commit()
    },
  }
}

/**
 * One task's page: its title and note, when the player hears of it, when it
 * is done, its place in the list and its removal. There is no Save button,
 * as on a routine's page. A half-filled condition is stored as it is; the
 * Checkup names it.
 */
export function presentTaskDialog(
  parent: Gtk.Widget,
  initial: TaskPageData,
  callbacks: TaskDialogCallbacks,
  options: { readonly justTurnedOn: boolean },
): TaskDialog {
  let current = initial
  let discarded = false
  const save = (change: Partial<TaskData>) => {
    if (discarded) return
    const task = { ...current.task, ...change }
    current = { ...current, task }
    callbacks.save(task)
  }

  /** What its questions can be about. Among the tasks only the others: whether this one is done is what it asks. */
  const askable = (): ComponentRefOptions => {
    const { task, refOptions } = current
    return { ...refOptions, tasks: refOptions.tasks?.filter(({ value }) => value !== task.id) }
  }

  const language = new TextLanguageState()
  language.setLanguages(initial.languages)
  const name = () => resolveText(current.task.title, language.fallback, language.fallback)
  const dialog = new Adw.Dialog({ title: name(), contentWidth: DIALOG_WIDTH, contentHeight: DIALOG_HEIGHT })
  const texts = textRows(() => current.task, save, language)

  const next = new Adw.PreferencesGroup({ title: _('What to do next') })
  const openThings = new Adw.ButtonRow({ title: _('Open things and people'), startIconName: 'go-next-symbolic' })
  signalsOf(openThings).connect(openThings, 'activated', () => {
    dialog.close()
    callbacks.openThings()
  })
  next.add(openThings)

  const fromStart = new Adw.SwitchRow({ title: _('From the start'), active: !initial.task.showWhen })
  const showsGroup = new Adw.PreferencesGroup({ title: _('Shows when') })
  showsGroup.add(fromStart)

  // Each editor with what its rows were built from, so typing in one never rebuilds it.
  const shown = { showWhen: '', doneWhen: '' }
  const editor = (key: 'showWhen' | 'doneWhen', title: string) => {
    const widget = new ConditionEditor()
    widget.set_title(title)
    signalsOf(widget).connect(widget, 'condition-changed', (_w: ConditionEditor, json: string) => {
      shown[key] = json
      save({ [key]: JSON.parse(json) as Condition })
    })
    return widget
  }
  const shows = editor('showWhen', '')
  const done = editor('doneWhen', _('Done when'))
  done.preferItem(taskFlagId(initial.task.id))

  const place = new Adw.PreferencesGroup({ title: _('Place in the list') })
  const up = new Adw.ButtonRow({ title: _('Move up'), startIconName: 'go-up-symbolic' })
  const down = new Adw.ButtonRow({ title: _('Move down'), startIconName: 'go-down-symbolic' })
  // At an end the pressed button turns off: hand the focus on, or a keyboard starts over at the top.
  signalsOf(up).connect(up, 'activated', () => {
    callbacks.move(-1)
    if (!up.get_sensitive()) down.grab_focus()
  })
  signalsOf(down).connect(down, 'activated', () => {
    callbacks.move(1)
    if (!down.get_sensitive()) up.grab_focus()
  })
  place.add(up)
  place.add(down)

  const remove = new Adw.ButtonRow({ title: _('Delete task') })
  remove.add_css_class('destructive-action')
  signalsOf(remove).connect(remove, 'activated', () => callbacks.remove())
  const removeGroup = new Adw.PreferencesGroup()
  removeGroup.add(remove)

  const show = () => {
    const { task, index, count } = current
    const refOptions = askable()
    dialog.set_title(name())
    language.refreshAll()
    for (const [key, widget] of [
      ['showWhen', shows],
      ['doneWhen', done],
    ] as const) {
      widget.setRefOptions(refOptions)
      const json = JSON.stringify(task[key]) ?? ''
      if (json !== shown[key] && task[key]) widget.setCondition(task[key])
      shown[key] = json
    }
    fromStart.set_active(!task.showWhen)
    shows.set_visible(task.showWhen !== undefined)
    const flag = refOptions.flags?.find(({ value }) => value === flagToSet(task.doneWhen))
    next.set_visible(flag !== undefined && current.neverDone)
    const hint = flag
      ? _('Tick it off where it happens: add the action “%s” and choose “%s”.')
          .replace('%s', () => _('Remember something'))
          .replace('%s', () => flag.label)
      : ''
    // Read as markup, and the flag is named after whatever the person called the task.
    next.set_description(GLib.markup_escape_text(hint, -1))
    place.set_description(
      _('Number %d of %d')
        .replace('%d', String(index + 1))
        .replace('%d', String(count)),
    )
    up.set_sensitive(index > 0)
    down.set_sensitive(index < count - 1)
  }
  signalsOf(fromStart).connect(fromStart, 'notify::active', () => {
    const wanted = !fromStart.get_active()
    if (wanted === (current.task.showWhen !== undefined)) return
    save({ showWhen: wanted ? firstQuestion(askable()) : undefined })
    show()
  })
  show()

  const page = new Adw.PreferencesPage()
  if (options.justTurnedOn) {
    const on = new Adw.PreferencesGroup({
      description: _('Tasks are now switched on. Players find them in the pause menu.'),
    })
    page.add(on)
  }
  for (const group of [texts.group, next, showsGroup, shows, done, place, removeGroup]) page.add(group)
  const view = new Adw.ToolbarView({ content: page })
  view.add_top_bar(new Adw.HeaderBar())
  dialog.set_child(view)
  dialog.connect('closed', () => {
    texts.commit()
    language.reset()
  })
  const pageName = _('Task')
  // Start on the page, not in the title: a focused entry raises a phone's keyboard. Named
  // before `present`, so the dialog uses it once it is on screen.
  canStartOn(view, pageName)
  dialog.set_focus(view)
  discardWhenClosed(dialog).present(parent)

  return {
    taskId: initial.task.id,
    close: () => void dialog.close(),
    discard() {
      discarded = true
      dialog.force_close()
    },
    gone() {
      discarded = true
      sayGone(dialog, name())
      dialog.force_close()
    },
    onClosed: (handler) => void dialog.connect('closed', handler),
    update(data) {
      current = data
      show()
    },
  }
}
