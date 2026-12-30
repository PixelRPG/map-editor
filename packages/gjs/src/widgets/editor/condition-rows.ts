import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import {
  COUNTER_OPERATORS,
  type Condition,
  type ConditionLeaf,
  type CounterCondition,
  type CounterOperator,
  type FlagValue,
  type HasGoldCondition,
  type HasItemCondition,
  isPersonCondition,
  type PersonCondition,
  type PlayersCondition,
  type TaskDoneCondition,
} from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { discard, signalsOf } from '../../utils/discard.ts'
import { comboRow, entryRow, type RowOption, spinRow, switchRow } from '../common/preference-rows.ts'
import {
  type AskableGame,
  addLeaf,
  askableKinds,
  CONDITION_KINDS,
  type ConditionFlag,
  type ConditionKind,
  changeConditionKind,
  conditionKindOf,
  defaultLeaf,
  firstQuestion,
  freshLeaf,
  itemQty,
  kindsFor,
  kindsForTask,
  LEAF_KINDS,
  type LeafKind,
  leafForFlag,
  leafKindOf,
  leavesOf,
  playersRange,
  removeLeaf,
  replaceLeaf,
  takesManyLeaves,
} from './condition-model.ts'
import { conditionKindLabel, counterWord, playersWords } from './condition-summary.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { meantWords } from './event-action-summary.ts'
import { flagPickerRow } from './flag-picker-row.ts'
import { FRIENDS } from './friend.model.ts'
import { GOLD_RANGE } from './game-memory.model.ts'
import { itemPickerRow } from './item-picker-row.ts'
import { rememberFocus } from './keep-focus.ts'
import { personPickerRow } from './person-picker-row.ts'
import { systemOffRow } from './system-off-row.ts'
import { questionRows } from './question-picker-rows.ts'
import { taskPickerRow } from './task-picker-row.ts'
import { whomQuestionMeans } from './whom-it-means.model.ts'

const QTY_RANGE = { min: 1, max: 9999, step: 1 }
const PURSE_RANGE = { ...GOLD_RANGE, min: 1 }
const COUNTER_RANGE = { min: -100000, max: 100000, step: 1 }

/** Change one leaf; `change` gets it as it is at that moment. */
type EditLeaf = <L extends ConditionLeaf>(
  change: (held: L) => ConditionLeaf,
  rebuild?: boolean,
  created?: boolean,
) => void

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
   * replaced, for a host that keeps rows of its own below them. `place`: the action
   * the condition is of, see {@link ChoiceListOptions.place}.
   */
  constructor(
    private readonly _host: ConditionRowHost,
    private readonly _onChange: (next: Condition, created: boolean) => void,
    private readonly _onRebuilt: () => void = () => {},
    private readonly _place?: string,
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

  /** For a task: the kinds it mostly asks for come first, and `ownFlag` is the first of the flags. */
  preferItem(ownFlag: string): void {
    this._ownFlag = ownFlag
  }

  private _kinds(all: readonly ConditionKind[], shown: ConditionKind): readonly ConditionKind[] {
    const kinds = askableKinds(this._game, all, shown)
    // A task is first about an item or a talk, also before the game has any.
    return this._ownFlag === null ? kindsFor(this._game, kinds) : kindsForTask(kinds)
  }

  /** What there is to ask about, the own flag in front. */
  private get _game(): AskableGame {
    return { ...this._refOptions, flags: this._flags, ownFlag: this._ownFlag }
  }

  /** The own flag in front. */
  private get _flags(): ConditionFlag[] {
    const flags = (this._refOptions.flags ?? []).map(({ value, label, kind, own }) => ({ value, label, kind, own }))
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
    for (const row of this._rows) discard(this._host, row)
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
    const options: RowOption[] = this._kinds(CONDITION_KINDS, kind).map((k) => ({
      value: k,
      label: conditionKindLabel(k),
    }))
    return comboRow(_('What it is about'), options, kind, (value) => {
      if (value === kind) return
      this._set(changeConditionKind(this._condition, value as ConditionKind, this._game), true)
    })
  }

  /** The rows of one leaf; inside a group each leaf also picks its own shape and may be removed. */
  private _leafRows(leaf: ConditionLeaf, index: number, grouped: boolean, removable: boolean): Gtk.Widget[] {
    const rows: Gtk.Widget[] = []
    const kind = leafKindOf(leaf)
    const place = this._place && `${this._place}/${index}/${kind}`
    // The rows of one leaf change it together and none draws the others anew,
    // so each edit starts from the leaf as it is now, never from `leaf`.
    const edit: EditLeaf = (change, rebuild = false, created = false) => {
      const held = leavesOf(this._condition)[index]
      // A row may still answer after its leaf became another kind.
      if (!held || leafKindOf(held) !== kind) return
      this._set(replaceLeaf(this._condition, index, change(held as never)), rebuild, created)
    }
    if (grouped) {
      const options: RowOption[] = this._kinds(LEAF_KINDS, kind).map((k) => ({
        value: k,
        label: conditionKindLabel(k),
      }))
      const row = comboRow(_('What it is about'), options, kind, (value) => {
        if (value === kind) return
        const made = freshLeaf(value as LeafKind, this._game)
        edit(() => made, true)
      })
      if (removable && leavesOf(this._condition).length > 1) {
        const remove = new Gtk.Button({
          iconName: 'user-trash-symbolic',
          tooltipText: _('Remove'),
          cssClasses: ['flat'],
          valign: Gtk.Align.CENTER,
        })
        signalsOf(remove).connect(remove, 'clicked', () => this._set(removeLeaf(this._condition, index), true))
        row.add_suffix(remove)
      }
      rows.push(row)
    }
    if (kind === 'has-item') {
      const has = leaf as HasItemCondition
      const count = spinRow(_('How many'), itemQty(has), QTY_RANGE, (n) =>
        edit<HasItemCondition>(({ qty: _drop, ...rest }) => (n > 1 ? { ...rest, qty: n } : rest)),
      )
      const meant = whomQuestionMeans('has-item', this._refOptions.players)
      if (meant) count.set_subtitle(meantWords(meant))
      rows.push(
        itemPickerRow({ ...this._refOptions, place }, has.itemId, _('Item'), (id, created) =>
          edit<HasItemCondition>((held) => ({ ...held, itemId: id }), created, created),
        ),
        count,
      )
      return rows
    }
    if ('taskId' in leaf) return [...rows, ...this._taskRows(leaf, edit, place)]
    if ('askId' in leaf) return [...rows, ...questionRows(this._refOptions, leaf, edit, place)]
    if (isPersonCondition(leaf)) return [...rows, ...this._personRows(leaf, edit, place)]
    if ('atLeast' in leaf) return [...rows, ...this._playersRows(leaf, edit)]
    if ('amount' in leaf) return [...rows, ...this._goldRows(leaf, edit)]
    const flagId = (leaf as { flag: string }).flag
    rows.push(
      flagPickerRow(
        this._refOptions,
        flagId,
        undefined,
        (id, created) => edit((held) => leafForFlag(held, id, this._flagKind(id)), true, created),
        place,
      ),
    )
    if ('type' in leaf && leaf.type === 'counter') {
      const counter = leaf
      const ops: RowOption[] = COUNTER_OPERATORS.map((op) => ({ value: op, label: counterWord(op) }))
      rows.push(
        comboRow(_('It is'), ops, counter.op, (v) =>
          edit<CounterCondition>((held) => ({ ...held, op: v as CounterOperator })),
        ),
        spinRow(_('Number'), counter.value, COUNTER_RANGE, (n) =>
          edit<CounterCondition>((held) => ({ ...held, value: n })),
        ),
      )
      return rows
    }
    const equals = (leaf as { equals?: boolean | string }).equals ?? true
    const setEquals = (next: FlagValue) =>
      edit<ConditionLeaf & { flag: string }>((held) => ({ ...held, type: 'flag-is', equals: next }))
    if (this._flagKind(flagId) === 'text' || typeof equals === 'string') {
      rows.push(entryRow(_('Is'), String(equals === true ? '' : equals), setEquals))
    } else {
      rows.push(switchRow(_('That is true'), equals !== false, setEquals))
    }
    return rows
  }

  /** Who, and whether it is asked for the yes or the no. */
  private _personRows(leaf: PersonCondition, edit: EditLeaf, place?: string): Gtk.Widget[] {
    const change = (patch: Partial<PersonCondition>) =>
      edit<PersonCondition>((held) => {
        const next = { ...held, ...patch }
        if (next.equals === true) delete next.equals
        return next
      })
    const pick = (entityId: string) => change({ entityId })
    const who = personPickerRow(this._refOptions, leaf.type, leaf.entityId, pick, place).row
    const yes = switchRow(yesText(leaf.type), leaf.equals !== false, (equals) => change({ equals }))
    const needsFriends = leaf.type === 'comes-along' && this._refOptions.friendsOff
    return needsFriends ? [who, yes, systemOffRow(FRIENDS)] : [who, yes]
  }

  /** Which task, and whether it is asked for the yes or the no. */
  private _taskRows(leaf: TaskDoneCondition, edit: EditLeaf, place?: string): Gtk.Widget[] {
    return [
      taskPickerRow(
        this._refOptions,
        leaf.taskId,
        (taskId) => edit<TaskDoneCondition>((held) => ({ ...held, taskId })),
        place,
      ),
      switchRow(_('Is done'), leaf.equals !== false, (yes) =>
        edit<TaskDoneCondition>(({ type, taskId }) => ({ type, taskId, ...(!yes && { equals: false }) })),
      ),
    ]
  }

  /** At least so many play, or fewer. Where only two can, there is no number to choose. */
  private _playersRows(leaf: PlayersCondition, edit: EditLeaf): Gtk.Widget[] {
    const range = playersRange(leaf, this._refOptions.players)
    const words = (yes: boolean) =>
      range ? (yes ? counterWord('≥') : _('fewer than')) : playersWords(leaf.atLeast, yes)
    const options: RowOption[] = [true, false].map((yes) => ({ value: String(yes), label: words(yes) }))
    const rows: Gtk.Widget[] = [
      comboRow(_('Who plays'), options, String(leaf.equals !== false), (yes) =>
        edit<PlayersCondition>(({ type, atLeast }) => ({ type, atLeast, ...(yes === 'false' && { equals: false }) })),
      ),
    ]
    if (!range) return rows
    const count = spinRow(_('Number'), leaf.atLeast, range, (atLeast) =>
      edit<PlayersCondition>((held) => ({ ...held, atLeast })),
    )
    return [...rows, count]
  }

  /** At least so many coins, or fewer. */
  private _goldRows(leaf: HasGoldCondition, edit: EditLeaf): Gtk.Widget[] {
    const options: RowOption[] = [
      { value: 'true', label: counterWord('≥') },
      { value: 'false', label: _('fewer than') },
    ]
    const count = spinRow(_('Coins'), leaf.amount, PURSE_RANGE, (amount) =>
      edit<HasGoldCondition>((held) => ({ ...held, amount })),
    )
    const meant = whomQuestionMeans('has-gold', this._refOptions.players)
    if (meant) count.set_subtitle(meantWords(meant))
    return [
      comboRow(_('How many'), options, String(leaf.equals !== false), (yes) =>
        edit<HasGoldCondition>(({ type, amount }) => ({ type, amount, ...(yes === 'false' && { equals: false }) })),
      ),
      count,
    ]
  }

  private _addLeafRow(): Adw.ButtonRow {
    const row = new Adw.ButtonRow({ title: _('One thing more'), startIconName: 'list-add-symbolic' })
    signalsOf(row).connect(row, 'activated', () => {
      this._set(addLeaf(this._condition, firstQuestion(this._game)), true)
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
