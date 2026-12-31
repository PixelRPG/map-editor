import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Condition } from '@pixelrpg/engine'
import { signalsOf } from '../../utils/discard.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { ConditionDialog, whenWords } from './condition-dialog.ts'

/**
 * A condition read back as a "When …" sentence. A tap opens the
 * {@link ConditionDialog}; without a condition the row says "switched on by
 * an action" and there is nothing to edit.
 */
export class WhenRow extends Adw.ActionRow {
  private _condition: Condition | undefined
  private _refOptions: ComponentRefOptions
  /** The open dialog, which follows what somebody else does to the condition. */
  private _open: ConditionDialog | null = null

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgWhenRow' }, WhenRow)
  }

  /** `about` is the title of the dialog. */
  constructor(
    private readonly _about: string,
    condition: Condition | undefined,
    refOptions: ComponentRefOptions,
    private _onChange: (condition: Condition) => void,
    /** Only to be read: it is changed elsewhere. */
    isFixed = false,
  ) {
    super({ titleLines: 0, useMarkup: false })
    this._condition = condition
    this._refOptions = refOptions
    if (condition !== undefined && !isFixed) {
      this.set_activatable(true)
      this.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
      signalsOf(this).connect(this, 'activated', () => this.ask())
    }
    // It reaches the card this row is in, which would then stay for ever, see `signalsOf`.
    signalsOf(this).onEnd(() => {
      this._onChange = () => {}
    })
    this._refreshSentence()
  }

  setRefOptions(options: ComponentRefOptions): void {
    this._refOptions = options
    this._open?.setRefOptions(options)
    this._refreshSentence()
  }

  /** Follow a change that was made elsewhere. */
  setCondition(condition: Condition): void {
    this._condition = condition
    this._open?.setCondition(condition)
    this._refreshSentence()
  }

  /** The condition is gone: say so if somebody has its dialog open, and close that. */
  leave(): void {
    this._open?.leave()
  }

  private _refreshSentence(): void {
    this.set_title(whenWords(this._condition, this._refOptions))
  }

  /** Open the dialog; `then` runs once it is closed. */
  ask(then: () => void = () => {}): void {
    this._open = new ConditionDialog(this, {
      title: this._about,
      condition: this._condition,
      refOptions: this._refOptions,
      onChanged: (condition) => {
        this._condition = condition
        this._refreshSentence()
        this._onChange(condition)
      },
      onClosed: () => {
        this._open = null
        then()
      },
    })
  }
}
