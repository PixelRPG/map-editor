import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'
import { type ConditionFlag, conditionSummary } from './condition-model.ts'
import { ConditionRows } from './condition-rows.ts'
import { conditionText } from './condition-summary.ts'
import { type ComponentRefOptions, sameFieldOptions } from './component-inspector.ts'
import { itemDisplayName } from './item-picker.model.ts'
import { personLabel } from './person-picker-row.ts'
import { answeredLabel } from './question-picker-rows.ts'
import { taskLabel } from './task-picker-row.ts'

/**
 * Typed view of the signals {@link ConditionEditor} registers, layered on
 * the parent's own so inherited signals keep their argument lists.
 */
export interface ConditionEditorSignals extends Adw.PreferencesGroup.SignalSignatures {
  'condition-changed': (conditionJson: string) => void
}

/**
 * Friendly editor for one state's `when`: the {@link ConditionRows} in a
 * preferences group whose description reads the whole condition back as a
 * sentence. Every edit emits `condition-changed` with the whole condition
 * as JSON.
 */
export class ConditionEditor extends Adw.PreferencesGroup {
  private readonly _refOptions: ComponentRefOptions = {}
  private readonly _conditionRows: ConditionRows

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgConditionEditor',
        Signals: {
          'condition-changed': { param_types: [GObject.TYPE_STRING] },
        },
      },
      ConditionEditor,
    )
  }

  declare connect: GObject.SignalMethods<this, ConditionEditorSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, ConditionEditorSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, ConditionEditorSignals>['emit']

  constructor() {
    super({ title: _('When') })
    this._conditionRows = new ConditionRows(this, (next, created) => {
      this.emit('condition-changed', JSON.stringify(next))
      // A flag or item just made leaves the rows for the host to rebuild.
      if (created) this._show(next)
      else this._refreshSummary()
    })
    this._show(undefined)
  }

  /** Populate from a stored condition; data that is no condition starts over as a blank flag row. */
  setCondition(condition: unknown): void {
    if (JSON.stringify(condition) === JSON.stringify(this._conditionRows.condition)) return
    this._show(condition)
  }

  /** See {@link ConditionRows.preferItem}. */
  preferItem(ownFlag: string): void {
    this._conditionRows.preferItem(ownFlag)
    this._show(this._conditionRows.condition)
  }

  setRefOptions(options: ComponentRefOptions): void {
    const isSame = sameFieldOptions(options, this._refOptions)
    // The same object for good: a picker that is not drawn again reads who is on the maps by now.
    for (const key of Object.keys(this._refOptions)) delete this._refOptions[key as keyof ComponentRefOptions]
    Object.assign(this._refOptions, options)
    if (isSame) this._refreshSummary()
    else this._show(this._conditionRows.condition)
  }

  /** See {@link PlaceKeeper}. */
  holdPlace(widget: Gtk.Widget): () => void {
    return this._conditionRows.holdPlace(widget)
  }

  private _show(condition: unknown): void {
    this._conditionRows.setCondition(condition, this._refOptions)
    this._refreshSummary()
  }

  private _refreshSummary(): void {
    const flags: ConditionFlag[] = (this._refOptions.flags ?? []).map((f) => ({
      value: f.value,
      label: f.label,
      kind: f.kind,
    }))
    const summary = conditionSummary(
      this._conditionRows.condition,
      flags,
      conditionText(),
      (id) => itemDisplayName(this._refOptions.items ?? [], id, _('Missing item')),
      (id) => personLabel(this._refOptions, id),
      (id) => taskLabel(this._refOptions, id),
      (leaf) => answeredLabel(this._refOptions, leaf),
    )
    // A group's description is read as markup, and the names in it are a person's own.
    this.set_description(GLib.markup_escape_text(summary, -1))
  }
}

GObject.type_ensure(ConditionEditor.$gtype)
