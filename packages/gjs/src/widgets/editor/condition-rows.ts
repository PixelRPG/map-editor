import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import {
  COUNTER_OPERATORS,
  type Condition,
  type ConditionLeaf,
  type CounterOperator,
  type HasItemCondition,
  isPersonCondition,
  type PersonCondition,
} from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { comboRow, entryRow, type RowOption, spinRow, switchRow } from '../common/preference-rows.ts'
import {
  addLeaf,
  CONDITION_KINDS,
  type ConditionFlag,
  type ConditionKind,
  changeConditionKind,
  conditionKindOf,
  defaultLeaf,
  itemQty,
  kindsForTask,
  LEAF_KINDS,
  type LeafKind,
  leafForFlag,
  leafKindOf,
  leavesOf,
  removeLeaf,
  replaceLeaf,
  takesManyLeaves,
} from './condition-model.ts'
import { conditionKindLabel } from './condition-summary.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { flagPickerRow } from './flag-picker-row.ts'
import { friendsOffRow } from './friends-off-row.ts'
import { itemPickerRow } from './item-picker-row.ts'
import { rememberFocus } from './keep-focus.ts'
import { personPickerRow } from './person-picker-row.ts'

const QTY_RANGE = { min: 1, max: 9999, step: 1 }
const COUNTER_RANGE = { min: -100000, max: 100000, step: 1 }

/** Where the rows go: a preferences group, or the body of an expander row. */
export interface ConditionRowHost {
  add(row: Gtk.Widget): void
  remove(row: Gtk.Widget): void
}

/**
 * The rows that edit one condition, without a container of their own, so the
 * state card's dialog and an `if` block's body are one editor. A "kind" row
 * (a flag, a number, an item, or `all` / `any` / `not` over leaves — one
 * level, a group never holds a group), then the rows of each leaf.
 */
export class ConditionRows {
  private _condition: Condition = defaultLeaf('flag-is')
  private _refOptions: ComponentRefOptions = {}
  private _rows: Gtk.Widget[] = []
  private _ownFlag: string | null = null

  /**
   * `onChange(next, created)`: `created` means a flag or item was just made,
   * so the host has new options to show. `onRebuilt` runs after the rows were
   * replaced, for a host that keeps rows of its own below them.
   */
  constructor(
    private readonly _host: ConditionRowHost,
    private readonly _onChange: (next: Condition, created: boolean) => void,
    private readonly _onRebuilt: () => void = () => {},
  ) {}

  get condition(): Condition {
    return this._condition
  }

  /** Show a stored condition; data that is no condition starts over as a blank flag row. */
  setCondition(condition: unknown, refOptions: ComponentRefOptions = this._refOptions): void {
    this._refOptions = refOptions
    this._condition = conditionKindOf(condition) ? (condition as Condition) : defaultLeaf('flag-is')
    this._rebuild()
  }

  /** For a task: the kinds it mostly asks for come first, and among the flags `ownFlag` is offered before all others. */
  preferItem(ownFlag: string): void {
    this._ownFlag = ownFlag
  }

  private _kinds(kinds: readonly ConditionKind[]): readonly ConditionKind[] {
    return this._ownFlag === null ? kinds : kindsForTask(kinds)
  }

  /** The own flag in front: a kind that needs a flag starts with the first. */
  private get _flags(): ConditionFlag[] {
    const flags = (this._refOptions.flags ?? []).map((f) => ({ value: f.value, label: f.label, kind: f.kind }))
    return [...flags.filter((f) => f.value === this._ownFlag), ...flags.filter((f) => f.value !== this._ownFlag)]
  }

  private _flagKind(id: string): ConditionFlag['kind'] {
    return this._flags.find((f) => f.value === id)?.kind
  }

  private _set(next: Condition, rebuild: boolean, created = false): void {
    this._condition = next
    this._onChange(next, created)
    // A created flag or item makes the host rebuild from scratch; see `onChange`.
    if (rebuild && !created) {
      // Not inside the signal whose row this rebuild would destroy.
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        this._rebuild()
        return GLib.SOURCE_REMOVE
      })
    }
  }

  private _rebuild(): void {
    const box = this._rows[0]?.get_parent()
    const restoreFocus = box ? rememberFocus(box, () => this._rows) : () => {}
    this._redraw()
    restoreFocus()
  }

  /** See {@link PlaceKeeper}; a host that is one passes it on. */
  holdPlace(widget: Gtk.Widget): () => void {
    return rememberFocus(widget, () => this._rows, undefined, widget)
  }

  private _redraw(): void {
    for (const row of this._rows) this._host.remove(row)
    this._rows = []
    const kind = conditionKindOf(this._condition) ?? 'flag-is'
    this._add(this._kindRow(kind))
    const many = takesManyLeaves(kind)
    const grouped = kind === 'all' || kind === 'any' || kind === 'not'
    leavesOf(this._condition).forEach((leaf, index) => {
      for (const row of this._leafRows(leaf, index, grouped, many)) this._add(row)
    })
    if (many) this._add(this._addLeafRow())
    this._onRebuilt()
  }

  private _add(row: Gtk.Widget): void {
    this._host.add(row)
    this._rows.push(row)
  }

  private _kindRow(kind: ConditionKind): Adw.ComboRow {
    const options: RowOption[] = this._kinds(CONDITION_KINDS).map((k) => ({ value: k, label: conditionKindLabel(k) }))
    return comboRow(_('Kind'), options, kind, (value) => {
      if (value === kind) return
      this._set(changeConditionKind(this._condition, value as ConditionKind, this._flags), true)
    })
  }

  /** The rows of one leaf; inside a group each leaf also picks its own shape and may be removed. */
  private _leafRows(leaf: ConditionLeaf, index: number, grouped: boolean, removable: boolean): Gtk.Widget[] {
    const rows: Gtk.Widget[] = []
    const kind = leafKindOf(leaf)
    const put = (next: ConditionLeaf, rebuild: boolean, created = false) =>
      this._set(replaceLeaf(this._condition, index, next), rebuild, created)
    if (grouped) {
      const options: RowOption[] = this._kinds(LEAF_KINDS).map((k) => ({ value: k, label: conditionKindLabel(k) }))
      const row = comboRow(_('Condition'), options, kind, (value) => {
        if (value === kind) return
        const flag = 'flag' in leaf ? leaf.flag : ''
        const made = defaultLeaf(value as LeafKind, flag, this._flagKind(flag))
        put(made, true)
      })
      if (removable && leavesOf(this._condition).length > 1) {
        const remove = new Gtk.Button({
          iconName: 'user-trash-symbolic',
          tooltipText: _('Remove condition'),
          cssClasses: ['flat'],
          valign: Gtk.Align.CENTER,
        })
        remove.connect('clicked', () => this._set(removeLeaf(this._condition, index), true))
        row.add_suffix(remove)
      }
      rows.push(row)
    }
    if (kind === 'has-item') {
      const has = leaf as HasItemCondition
      const keep = (next: Partial<HasItemCondition>): ConditionLeaf => ({ ...has, ...next })
      rows.push(
        itemPickerRow(this._refOptions, has.itemId, _('Item'), (id, created) =>
          put(keep({ itemId: id }), created, created),
        ),
        spinRow(_('How many'), itemQty(has), QTY_RANGE, (n) => {
          const { qty: _drop, ...rest } = has
          put(n > 1 ? { ...rest, qty: n } : rest, false)
        }),
      )
      return rows
    }
    if (isPersonCondition(leaf)) return [...rows, ...this._personRows(leaf, (next) => put(next, false))]
    const flagId = (leaf as { flag: string }).flag
    rows.push(
      flagPickerRow(this._refOptions, flagId, undefined, (id, created) => {
        put(leafForFlag(leaf, id, this._flagKind(id)), true, created)
      }),
    )
    if ('type' in leaf && leaf.type === 'counter') {
      const counter = leaf
      const ops: RowOption[] = COUNTER_OPERATORS.map((op) => ({ value: op, label: op }))
      rows.push(
        comboRow(_('Compare'), ops, counter.op, (v) => put({ ...counter, op: v as CounterOperator }, false)),
        spinRow(_('Number'), counter.value, COUNTER_RANGE, (n) => put({ ...counter, value: n }, false)),
      )
      return rows
    }
    const equals = (leaf as { equals?: boolean | string }).equals ?? true
    if (this._flagKind(flagId) === 'text' || typeof equals === 'string') {
      rows.push(
        entryRow(_('Is'), String(equals === true ? '' : equals), (v) =>
          put({ type: 'flag-is', flag: flagId, equals: v }, false),
        ),
      )
    } else {
      rows.push(
        switchRow(_('Is yes'), equals !== false, (on) => put({ type: 'flag-is', flag: flagId, equals: on }, false)),
      )
    }
    return rows
  }

  /** Who, and whether it is asked for the yes or the no. */
  private _personRows(leaf: PersonCondition, put: (next: PersonCondition) => void): Gtk.Widget[] {
    // The two rows change one leaf and neither draws the other anew.
    let held = leaf
    const change = (next: Partial<PersonCondition>) => {
      held = { ...held, ...next }
      if (held.equals === true) delete held.equals
      put(held)
    }
    const who = personPickerRow(this._refOptions, leaf.type, leaf.entityId, (entityId) => change({ entityId })).row
    const yes = switchRow(yesText(leaf.type), leaf.equals !== false, (equals) => change({ equals }))
    const needsFriends = leaf.type === 'comes-along' && this._refOptions.friendsOff
    return needsFriends ? [who, yes, friendsOffRow()] : [who, yes]
  }

  private _addLeafRow(): Adw.ButtonRow {
    const row = new Adw.ButtonRow({ title: _('Add condition'), startIconName: 'list-add-symbolic' })
    row.connect('activated', () => {
      const flag = this._flags[0]
      this._set(addLeaf(this._condition, defaultLeaf('flag-is', flag?.value ?? '', flag?.kind)), true)
    })
    return row
  }
}

/** The switch below the person: on asks for the yes, off for the no. */
function yesText(question: PersonCondition['type']): string {
  switch (question) {
    case 'comes-along':
      return _('Comes along')
    case 'talked-to':
      return _('Already talked')
  }
}
