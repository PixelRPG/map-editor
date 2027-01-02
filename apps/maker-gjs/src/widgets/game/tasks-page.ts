import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { resolveText, type TaskData, type TextLanguages } from '@pixelrpg/engine'
import { type ComponentRefOptions, promptName, UntilShown } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { DeletedRow } from '../deleted-row.ts'
import { type KeptRow, KeptRows } from './kept-rows.ts'
import { presentTaskDialog, type TaskDialog, type TaskPageData } from './task-dialog.ts'

/** What the Tasks section is shown. */
export interface TasksPageModel {
  /** The project's path: an open page never crosses into another project. */
  readonly project: string
  readonly tasks: readonly TaskData[]
  readonly languages: TextLanguages
  /** Whether players see tasks at all. */
  readonly isOn: boolean
  /** The ids of the tasks nothing in the game ticks off yet (`tasksNeverDone`). Asked for once a task is opened. */
  readonly neverDone: () => readonly string[]
}

export interface TasksPageCallbacks {
  create(title: string): { taskId: string; turnedOn: boolean } | null
  save(task: TaskData): void
  /** The page of this task was closed. */
  left(taskId: string): void
  move(taskId: string, by: -1 | 1): void
  remove(taskId: string): void
  turnOn(): void
  refOptions(): ComponentRefOptions
}

function boxedList(): Gtk.ListBox {
  return new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, cssClasses: ['boxed-list'] })
}

/**
 * Game › Tasks: what there is to do in the game, in the author's order. A tap
 * on a task opens its page; "Add" asks for the title only.
 */
export class TasksPage extends Adw.Bin {
  private readonly _off = boxedList()
  private readonly _offRow = new Adw.ActionRow()
  private readonly _turnOn = new Gtk.Button({ label: _('Turn on'), valign: Gtk.Align.CENTER })
  private readonly _list = boxedList()
  private readonly _empty = new Adw.StatusPage({
    iconName: 'view-list-bullet-symbolic',
    title: _('No tasks yet'),
    description: _('Write down what there is to do. Players find the list in the pause menu.'),
  })
  private readonly _add = new Adw.ButtonRow({ title: _('Add a task'), startIconName: 'list-add-symbolic' })
  private readonly _deleted = new DeletedRow()
  private readonly _rows = new KeptRows<TaskData>(
    () => this._list,
    ({ id }) => id,
    (task) => this._makeRow(task),
  )
  private readonly _untilShown = new UntilShown(this)
  private _model: TasksPageModel | null = null
  private _callbacks: TasksPageCallbacks | null = null
  private _dialog: TaskDialog | null = null
  private _dialogProject = ''
  /** The task being deleted here, so its page closes without a word. */
  private _removing: string | null = null

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgTasksPage' }, TasksPage)
  }

  constructor() {
    super()
    this._deleted.page = 'tasks'
    this._turnOn.connect('clicked', () => this._callbacks?.turnOn())
    this._offRow.add_suffix(this._turnOn)
    this._off.append(this._offRow)
    this._off.set_visible(false)
    this.connect('unmap', () => this._showOff(false))
    const addList = boxedList()
    addList.append(this._add)
    addList.append(this._deleted)
    this._add.connect('activated', () => this._new())

    const box = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      spacing: 24,
      marginTop: 18,
      marginBottom: 24,
      marginStart: 12,
      marginEnd: 12,
    })
    for (const child of [this._off, this._list, this._empty, addList]) box.append(child)
    this.set_child(
      new Gtk.ScrolledWindow({
        hscrollbarPolicy: Gtk.PolicyType.NEVER,
        child: new Adw.Clamp({ maximumSize: 600, tighteningThreshold: 500, child: box }),
      }),
    )
  }

  bindCallbacks(callbacks: TasksPageCallbacks): void {
    this._callbacks = callbacks
  }

  /** `pages`: where something can be brought back. */
  showDeleted(pages: ReadonlySet<string>): void {
    this._deleted.showFor(pages)
  }

  setData(model: TasksPageModel | null): void {
    this._model = model
    this._add.set_sensitive(model !== null)
    this._untilShown.fillWith(() => this._showRows())
    this._followDialog()
  }

  private _showRows(): void {
    const tasks = this._model?.tasks ?? []
    this._rows.show(tasks)
    const some = tasks.length > 0
    this._list.set_visible(some)
    this._empty.set_visible(!some)
    this._showOff(some && this.get_mapped() && this._off.get_visible())
  }

  /** `stays`: the note was here a moment ago. It goes when the page is left, so the tasks do not move up under a finger. */
  private _showOff(stays: boolean): void {
    const isOff = (this._model?.tasks.length ?? 0) > 0 && this._model?.isOn === false
    this._offRow.set_title(isOff ? _('Tasks are switched off') : _('Tasks are switched on'))
    this._offRow.set_subtitle(isOff ? _('Players do not see them.') : _('Players find them in the pause menu.'))
    this._turnOn.set_visible(isOff)
    this._off.set_visible(isOff || stays)
  }

  private _makeRow(task: TaskData): KeptRow<TaskData> {
    const widget = new Adw.ActionRow({ useMarkup: false, titleLines: 2, activatable: true })
    widget.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
    widget.connect('activated', () => this.editTask(task.id))
    const show = ({ title }: TaskData) => {
      const locale = this._model?.languages.default ?? 'en'
      widget.set_title(resolveText(title, locale, locale))
    }
    show(task)
    return { widget, show }
  }

  /** Open the page of one task; a task that is gone opens nothing. */
  editTask(taskId: string, justTurnedOn = false): void {
    const data = this._pageData(taskId)
    if (!data || !this._callbacks || this._dialog?.taskId === taskId) return
    this._dialog?.close()
    const project = this._model?.project ?? ''
    this._dialogProject = project
    const open = presentTaskDialog(
      this,
      data,
      {
        save: (task) => this._callbacks?.save(task),
        move: (by) => this._callbacks?.move(taskId, by),
        remove: () => {
          this._removing = taskId
          this._callbacks?.remove(taskId)
          this._removing = null
        },
        openThings: () => {
          this.activate_action('win.mode', GLib.Variant.new_string('library'))
          this.activate_action('win.library-chip', GLib.Variant.new_string('things'))
        },
      },
      { justTurnedOn },
    )
    this._dialog = open
    open.onClosed(() => {
      // Another project may hold a task with the same id.
      if (this._model?.project === project) this._callbacks?.left(taskId)
      if (this._dialog !== open) return
      this._dialog = null
      this._rows.widget(taskId)?.grab_focus()
    })
  }

  /** Close an open page without storing anything more. */
  discard(): void {
    this._dialog?.discard()
  }

  private _pageData(taskId: string): TaskPageData | null {
    const model = this._model
    const index = model?.tasks.findIndex(({ id }) => id === taskId) ?? -1
    if (!model || !this._callbacks || index < 0) return null
    return {
      task: model.tasks[index],
      index,
      count: model.tasks.length,
      neverDone: model.neverDone().includes(taskId),
      languages: model.languages,
      refOptions: this._callbacks.refOptions(),
    }
  }

  /** Bring an open page up to the project; a task deleted here or elsewhere closes it. */
  private _followDialog(): void {
    const open = this._dialog
    if (!open) return
    const isSameProject = this._model?.project === this._dialogProject
    const data = isSameProject ? this._pageData(open.taskId) : null
    if (data) open.update(data)
    else if (isSameProject && this._removing !== open.taskId) open.gone()
    else open.discard()
  }

  private _new(): void {
    void promptName(this, {
      heading: _('Add a task'),
      body: _('What is there to do?'),
      placeholder: _('Find the lantern'),
    }).then((title) => {
      const made = title ? this._callbacks?.create(title) : null
      if (!made) return
      // After the question has closed: it hands the focus back, which would land in the title.
      GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
        this.editTask(made.taskId, made.turnedOn)
        return GLib.SOURCE_REMOVE
      })
    })
  }
}

GObject.type_ensure(TasksPage.$gtype)
