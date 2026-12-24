import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { resolveText, type TaskData, type TextLanguages } from '@pixelrpg/engine'
import { type ComponentRefOptions, promptName } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { presentTaskDialog, type TaskDialog, type TaskPageData } from './task-dialog.ts'

/** What the Tasks section is shown. */
export interface TasksPageModel {
  /** The project's path: an open page never crosses into another project. */
  readonly project: string
  readonly tasks: readonly TaskData[]
  readonly languages: TextLanguages
  /** Whether players see tasks at all. */
  readonly isOn: boolean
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
  private readonly _list = boxedList()
  private readonly _empty = new Adw.StatusPage({
    iconName: 'view-list-bullet-symbolic',
    title: _('No tasks yet'),
    description: _('Write down what there is to do. Players find the list in the pause menu.'),
  })
  private readonly _add = new Adw.ButtonRow({ title: _('Add a task'), startIconName: 'list-add-symbolic' })
  private readonly _rows = new Map<string, Adw.ActionRow>()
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
    const turnOn = new Gtk.Button({ label: _('Turn on'), valign: Gtk.Align.CENTER })
    turnOn.connect('clicked', () => this._callbacks?.turnOn())
    const off = new Adw.ActionRow({ title: _('Tasks are switched off'), subtitle: _('Players do not see them.') })
    off.add_suffix(turnOn)
    this._off.append(off)
    this._off.set_visible(false)
    const addList = boxedList()
    addList.append(this._add)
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

  setData(model: TasksPageModel | null): void {
    this._model = model
    for (const row of this._rows.values()) this._list.remove(row)
    this._rows.clear()
    for (const task of model?.tasks ?? []) {
      const { default: locale } = model?.languages ?? { default: 'en' }
      const row = new Adw.ActionRow({
        title: resolveText(task.title, locale, locale),
        useMarkup: false,
        titleLines: 2,
        activatable: true,
      })
      row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
      row.connect('activated', () => this.editTask(task.id))
      this._list.append(row)
      this._rows.set(task.id, row)
    }
    const some = this._rows.size > 0
    this._list.set_visible(some)
    this._empty.set_visible(!some)
    this._off.set_visible(some && model?.isOn === false)
    this._add.set_sensitive(model !== null)
    this._followDialog()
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
      // The list was rebuilt behind the page, so the row that opened it is a new one.
      this._rows.get(taskId)?.grab_focus()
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
