import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { type Condition, isCondition } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { signalsOf } from '../../utils/discard.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { ConditionDialog, whenWords } from './condition-dialog.ts'

/** What the row goes by, for `revealNamed`. */
export const PRESENCE_ROW_NAME = 'presence-row'

/** On the page of a thing: whether it is always there, or only while something holds. */
export class PresenceGroup extends Adw.PreferencesGroup {
  private readonly _row = new Adw.ActionRow({
    name: PRESENCE_ROW_NAME,
    // Translators: a row on the page of a person or a thing; below it stands "Always there", or when it is there, like "When “Dragon asleep” is true".
    title: _('Only there when …'),
    activatable: true,
    titleLines: 0,
    subtitleLines: 0,
    useMarkup: false,
  })
  private _when: Condition | undefined
  private _refOptions: ComponentRefOptions = {}
  private _dialog: ConditionDialog | null = null
  private _alwaysThere: Adw.PreferencesGroup | null = null

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgPresenceGroup' }, PresenceGroup)
  }

  /** `onChanged` with what was put there; `undefined` for always. */
  constructor(private readonly _onChanged: (when: Condition | undefined) => void) {
    super()
    this._row.add_prefix(new Gtk.Image({ iconName: 'view-reveal-symbolic', valign: Gtk.Align.CENTER }))
    this._row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
    this.add(this._row)
    signalsOf(this).connect(this._row, 'activated', () => this._present())
  }

  /** Follow the thing, whoever changed it. */
  showWhen(when: Condition | undefined, refOptions: ComponentRefOptions): void {
    this._when = when
    this._refOptions = refOptions
    this._dialog?.setRefOptions(refOptions)
    if (when) this._dialog?.setCondition(when)
    this._refresh()
  }

  /** The thing is gone: close what somebody has open over it. */
  leave(): void {
    this._dialog?.leave()
  }

  private _refresh(): void {
    this._alwaysThere?.set_visible(this._when !== undefined)
    // One that is not finished yet does not count in the game either.
    const isFinished = isCondition(this._when)
    // Translators: a person or a thing that stands on the map all the time.
    this._row.set_subtitle(isFinished ? whenWords(this._when, this._refOptions) : _('Always there'))
  }

  private _change(when: Condition | undefined): void {
    this._when = when
    this._refresh()
    this._onChanged(when)
  }

  private _present(): void {
    this._alwaysThere = this._buildAlwaysThere()
    this._refresh()
    this._dialog = new ConditionDialog(this, {
      title: this._row.title,
      condition: this._when,
      refOptions: this._refOptions,
      onChanged: (when) => this._change(when),
      onClosed: () => {
        this._dialog = null
        this._alwaysThere = null
      },
      foot: this._alwaysThere,
    })
  }

  private _buildAlwaysThere(): Adw.PreferencesGroup {
    const row = new Adw.ButtonRow({ title: _('Always there'), startIconName: 'edit-undo-symbolic' })
    signalsOf(row).connect(row, 'activated', () => {
      this._change(undefined)
      this._dialog?.close()
    })
    const group = new Adw.PreferencesGroup()
    group.add(row)
    return group
  }
}

GObject.type_ensure(PresenceGroup.$gtype)
