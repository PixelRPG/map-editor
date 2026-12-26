import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'

export interface DoorLockActions {
  lock(): void
  change(): void
  unlock(): void
}

/** On the page of a door: lock it, or say what opens it and take that back. On that of a gate: what opens it. */
export class DoorLockGroup extends Adw.PreferencesGroup {
  private readonly _lock = new Adw.ButtonRow({
    // Translators: a button on the page of a door; it asks which item or switch opens the door.
    title: _('Needs a key or a switch'),
    startIconName: 'changes-prevent-symbolic',
  })
  private readonly _needs = new Adw.ActionRow({ useMarkup: false, subtitleLines: 0 })
  private readonly _change = new Gtk.Button({ label: _('Change'), valign: Gtk.Align.CENTER, cssClasses: ['flat'] })
  // Translators: a button on the page of a locked door; from then on everybody can go through.
  private readonly _unlock = new Adw.ButtonRow({
    title: _('Open for everybody'),
    startIconName: 'changes-allow-symbolic',
  })

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgDoorLockGroup' }, DoorLockGroup)
  }

  constructor(actions: DoorLockActions) {
    super()
    this._needs.add_prefix(new Gtk.Image({ iconName: 'changes-prevent-symbolic', valign: Gtk.Align.CENTER }))
    this._needs.add_suffix(this._change)
    for (const row of [this._lock, this._needs, this._unlock]) this.add(row)
    const signals = signalsOf(this)
    signals.connect(this._lock, 'activated', () => actions.lock())
    signals.connect(this._change, 'clicked', () => actions.change())
    signals.connect(this._unlock, 'activated', () => actions.unlock())
  }

  /** Everybody can go through; `isOffered` whether it can be locked. */
  showOpen(isOffered: boolean): void {
    this.set_visible(isOffered)
    this._show(this._lock)
  }

  /** `opener` opens it; `null` for one the game does not have. */
  showLocked(opener: string | null): void {
    this.set_visible(true)
    // Translators: %s is what opens a door: an item like "Golden key", or that "Switch is on".
    this._needs.set_title(_('Needs: %s').replace('%s', () => opener ?? _('Not chosen yet')))
    this._needs.set_subtitle('')
    this._show(this._needs, this._change, this._unlock)
  }

  /** A gate, which `opener` opens. Without a lock it would be none, so there is no way back. */
  showGate(opener: string | null, mayChange: boolean): void {
    this.showLocked(opener)
    this._needs.set_subtitle(mayChange ? '' : _('You can choose something else in the Library.'))
    this._show(this._needs, ...(mayChange ? [this._change] : []))
  }

  /** The actions ask for something in a way this row does not know. */
  showByHand(): void {
    this.set_visible(true)
    this._needs.set_title(_('Needs something from the bag'))
    this._needs.set_subtitle(_('Somebody changed these actions by hand. Change them above.'))
    this._show(this._needs)
  }

  private _show(...shown: Gtk.Widget[]): void {
    for (const widget of [this._lock, this._needs, this._change, this._unlock])
      widget.set_visible(shown.includes(widget))
  }
}

GObject.type_ensure(DoorLockGroup.$gtype)
