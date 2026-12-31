import Gtk from '@girs/gtk-4.0'

/** Tells a key that is held from one that is pressed anew: GTK calls a shortcut for both. */
export class KeyRepeat {
  private readonly _down = new Set<number>()
  private _isRepeating = false

  /** Hear the keys of `window` before anybody in it. */
  constructor(window: Gtk.Window) {
    const keys = new Gtk.EventControllerKey()
    keys.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
    keys.connect('key-pressed', (_keys, _key, code) => {
      this.pressed(code)
      return false
    })
    keys.connect('key-released', (_keys, _key, code) => this.released(code))
    window.add_controller(keys)
    // A key that is let go in another window is never heard here.
    window.connect('notify::is-active', () => {
      if (!window.is_active) this.forget()
    })
  }

  pressed(code: number): void {
    this._isRepeating = this._down.has(code)
    this._down.add(code)
  }

  released(code: number): void {
    this._down.delete(code)
    this._isRepeating = false
  }

  /** No key is down any more. */
  private forget(): void {
    this._down.clear()
    this._isRepeating = false
  }

  /** Whether the key that was heard last has been down since before. */
  get isRepeating(): boolean {
    return this._isRepeating
  }
}
