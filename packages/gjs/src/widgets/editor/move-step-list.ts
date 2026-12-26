import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { addMoveStep, type Facing, MOVE_WALK_MAX_TILES, type MoveStep } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { discard, signalsOf } from '../../utils/discard.ts'
import { comboRow, spinRow } from '../common/preference-rows.ts'
import type { ActionListMember, ActionListSession, ActionPath } from './action-list-path.model.ts'
import { TARGET_PX } from './choice-picker-row.ts'
import { moveItemTo, removeItem } from './event-action-model.ts'
import { rememberFocus } from './keep-focus.ts'
import { attachReorder, type DragState, rowMenu } from './list-row-edits.ts'
import {
  ARROWS,
  duplicateMoveStep,
  MOVE_DIRECTIONS,
  MOVE_PAUSES,
  openAfterOutsideEdit,
  pauseChoices,
} from './move-route.model.ts'
import { directionLabel, directionWord, pauseLabels, stepSentence } from './move-route-words.ts'

/**
 * The steps of one walk, as the page of a `move-route` shows them: a row per
 * step that reads as a sentence, and {@link addBar} to tap new ones together.
 * It edits the array inside the session's value, like the action list
 * pages beside it.
 */
export class MoveStepList extends Adw.PreferencesGroup implements ActionListMember {
  /** The add buttons; the page keeps them at the bottom, where they stay put as the list grows. */
  readonly addBar: Gtk.Widget
  private readonly _session: ActionListSession
  private readonly _path: ActionPath
  private _rows: Adw.PreferencesRow[] = []
  /** Which rows are expanded, moved along with their steps. */
  private _open: boolean[] = []
  /** The steps the rows were drawn from, to tell what an outside edit did. */
  private _drawn: MoveStep[] = []
  /** Gives the arrows and the clock one width, so every sentence starts at the same place. */
  private readonly _prefixes = new Gtk.SizeGroup({ mode: Gtk.SizeGroupMode.HORIZONTAL })
  private readonly _drag: DragState = { drag: null }

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgMoveStepList' }, MoveStepList)
  }

  constructor(session: ActionListSession, path: ActionPath) {
    super()
    this._session = session
    this._path = path
    this.addBar = this._buildAddBar()
    session.join(this)
    this._rebuild()
  }

  /** The value changed elsewhere: draw again and keep the focus. */
  refresh(): void {
    const restore = rememberFocus(this, () => this._rows)
    const focused = this._rows.findIndex((row) => this._holdsFocus(row))
    this._open = openAfterOutsideEdit(this._drawn, this._steps, this._open)
    this._rebuild()
    restore()
    // The field that had the focus may be in a row that is now closed.
    if (focused >= 0 && !this._holdsFocus(this)) this._rows[Math.min(focused, this._rows.length - 1)]?.grab_focus()
  }

  private _holdsFocus(widget: Gtk.Widget): boolean {
    const focus = this.get_root()?.get_focus()
    return !!focus && (focus === widget || focus.is_ancestor(widget))
  }

  private get _steps(): MoveStep[] {
    return this._session.resolveSteps(this._path) ?? []
  }

  /** Every edit goes through here: the array is changed in place and the host hears once. */
  private _store(next: MoveStep[]): void {
    const steps = this._session.resolveSteps(this._path)
    if (!steps) return
    steps.splice(0, steps.length, ...next)
    this._drawn = [...next]
    this._session.changed(this, true)
  }

  private _rebuild(): void {
    for (const row of this._rows) discard(this, row)
    const steps = this._steps
    this._drawn = [...steps]
    this._rows = steps.length
      ? steps.map((step, i) => this._buildRow(step, i))
      : [
          new Adw.ActionRow({
            title: _('No steps yet. Use the buttons below to say where the walk goes.'),
            titleLines: 0,
          }),
        ]
    for (const row of this._rows) this.add(row)
  }

  private _buildRow(step: MoveStep, index: number): Adw.ExpanderRow {
    const row = new Adw.ExpanderRow({ title: stepSentence(step), expanded: this._open[index] ?? false })
    signalsOf(row).connect(row, 'notify::expanded', () => {
      this._open[index] = row.get_expanded()
    })
    const arrow = new Gtk.Label({ widthChars: 2, cssClasses: ['title-3'] })
    const icon = new Gtk.Image({ iconName: 'alarm-symbolic' })
    const show = (held: MoveStep) => {
      row.set_title(stepSentence(held))
      if (held.kind !== 'pause') arrow.set_label(ARROWS[held.dir])
    }
    show(step)
    const prefix = step.kind === 'pause' ? icon : arrow
    this._prefixes.add_widget(prefix)
    row.add_prefix(prefix)
    attachReorder(row, this._drag, this, index, (from, to) => this._move(from, to))
    row.add_suffix(
      rowMenu({
        index,
        length: this._steps.length,
        removeLabel: _('Remove step'),
        move: (to) => this._move(index, to),
        duplicate: () =>
          this._restructure(duplicateMoveStep(this._steps, index), index + 1, () => {
            this._open.splice(index + 1, 0, false)
          }),
        remove: () =>
          this._restructure(removeItem(this._steps, index), Math.min(index, this._steps.length - 2), () => {
            this._open.splice(index, 1)
          }),
      }),
    )
    const patch = (next: MoveStep) => {
      show(next)
      this._store(this._steps.map((held, i) => (i === index ? next : held)))
    }
    for (const field of this._buildFields(step, patch)) row.add_row(field)
    return row
  }

  private _buildFields(step: MoveStep, patch: (next: MoveStep) => void): Adw.PreferencesRow[] {
    let held = step
    const store = (next: MoveStep) => {
      held = next
      patch(next)
    }
    if (step.kind === 'pause') {
      const { choices, selected } = pauseChoices(step.ms)
      const labels = pauseLabels()
      const options = choices.map((choice) => ({ value: choice.key, label: labels[choice.key] }))
      return [
        comboRow(_('How long'), options, choices[selected].key, (key) => {
          const ms = choices.find((choice) => choice.key === key)?.value
          if (ms !== undefined) store({ kind: 'pause', ms })
        }),
      ]
    }
    const direction = comboRow(
      _('Direction'),
      MOVE_DIRECTIONS.map((dir) => ({ value: dir, label: directionLabel(dir) })),
      step.dir,
      (dir) => store({ ...(held as typeof step), dir: dir as Facing }),
    )
    if (step.kind === 'face') return [direction]
    const range = { min: 1, max: MOVE_WALK_MAX_TILES, step: 1 }
    return [direction, spinRow(_('Tiles'), step.tiles, range, (tiles) => store({ ...(held as typeof step), tiles }))]
  }

  private _move(from: number, to: number): void {
    const steps = this._steps
    if (to < 0 || to >= steps.length || from === to) return
    this._restructure(moveItemTo(steps, from, to), to, () => {
      this._open = moveItemTo(
        steps.map((_step, i) => this._open[i] ?? false),
        from,
        to,
      )
    })
  }

  /**
   * A step was moved, copied or removed from its own row: draw again and put
   * the focus on the row at `focus`, which keeps `Esc` working on the page.
   * Later, because the signal comes from a widget the redraw destroys.
   */
  private _restructure(next: MoveStep[], focus: number, moveOpen: () => void): void {
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      moveOpen()
      this._store(next)
      this._rebuild()
      const row = this._rows[Math.max(0, focus)]
      row?.grab_focus()
      return GLib.SOURCE_REMOVE
    })
  }

  private _add(step: MoveStep): void {
    this._store(addMoveStep(this._steps, step))
    this._rebuild()
    this._showEnd()
  }

  /** Scroll to the step just added, which the bar below would otherwise leave out of sight. */
  private _showEnd(): void {
    const scroller = this.get_ancestor(Gtk.ScrolledWindow.$gtype) as Gtk.ScrolledWindow | null
    const adjustment = scroller?.get_vadjustment()
    if (!adjustment) return
    // The new height is only known after the next layout.
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
      adjustment.set_value(adjustment.get_upper())
      return GLib.SOURCE_REMOVE
    })
  }

  private _buildAddBar(): Gtk.Widget {
    const grid = new Gtk.Grid({ rowSpacing: 6, columnSpacing: 6 })
    const rows: [string, 'walk' | 'face'][] = [
      [_('Walk'), 'walk'],
      [_('Turn'), 'face'],
    ]
    rows.forEach(([name, kind], y) => {
      grid.attach(new Gtk.Label({ label: name, xalign: 0, cssClasses: ['heading'] }), 0, y, 1, 1)
      MOVE_DIRECTIONS.forEach((dir, x) => {
        const step: MoveStep = kind === 'walk' ? { kind, dir, tiles: 1 } : { kind, dir }
        grid.attach(this._directionButton(dir, step), x + 1, y, 1, 1)
      })
    })
    const wait = new Gtk.Button({
      child: new Adw.ButtonContent({ iconName: 'alarm-symbolic', label: _('Wait'), halign: Gtk.Align.CENTER }),
      heightRequest: TARGET_PX,
    })
    signalsOf(wait).connect(wait, 'clicked', () => this._add({ kind: 'pause', ms: MOVE_PAUSES.moment }))
    grid.attach(wait, 0, rows.length, MOVE_DIRECTIONS.length + 1, 1)
    return new Adw.Clamp({
      maximumSize: 640,
      marginTop: 6,
      marginBottom: 12,
      marginStart: 12,
      marginEnd: 12,
      child: grid,
    })
  }

  /** Arrow over word, so four fit side by side on a phone. */
  private _directionButton(dir: Facing, step: MoveStep): Gtk.Button {
    const content = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, valign: Gtk.Align.CENTER })
    content.append(new Gtk.Label({ label: ARROWS[dir], cssClasses: ['title-4'] }))
    content.append(new Gtk.Label({ label: directionWord(dir), cssClasses: ['caption'] }))
    const button = new Gtk.Button({ child: content, hexpand: true, widthRequest: TARGET_PX, heightRequest: TARGET_PX })
    const sentence = stepSentence(step)
    button.set_tooltip_text(sentence)
    button.update_property([Gtk.AccessibleProperty.LABEL], [sentence])
    signalsOf(button).connect(button, 'clicked', () => this._add(step))
    return button
  }
}

GObject.type_ensure(MoveStepList.$gtype)
