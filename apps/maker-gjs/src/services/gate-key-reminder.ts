import type { OfferedToast, UndoOffer } from './undo-toasts.ts'

/** A gate, and the thing that opens it and wants a place on a map too. */
interface WaitingKey {
  readonly gateId: string
  readonly keyThingId: string
  readonly name: string
  /** The toast that speaks of it. */
  readonly toast?: OfferedToast
  readonly reminded: boolean
}

export interface GateKeyHost {
  /** Whether a thing of this kind stands on any map. */
  isPlaced(thingId: string): boolean
  /** Ask for the key called `name`, with the way to place it. */
  askToHide(name: string, keyThingId: string): OfferedToast
}

/**
 * A gate is of use once its key lies somewhere. Remembers the newest gate
 * whose key is on no map yet, and asks for the key once: when the gate stands.
 */
export class GateKeyReminder {
  /** A gate whose key is not on a map yet, and the toast that speaks of it. */
  private _gateKey: WaitingKey | null = null

  constructor(private readonly _host: GateKeyHost) {}

  /** A gate was made; `show` says so with the Undo it is given. `keyThingId`: `null` when nothing gives the key. */
  gateMade(
    gateId: string,
    name: string,
    keyThingId: string | null,
    offer: UndoOffer,
    show: (offer: UndoOffer) => OfferedToast,
  ): void {
    this._gateKey?.toast?.dismiss()
    const toast = show({
      undo: () => {
        this._gateKey = null
        offer.undo()
      },
      left: () => offer.left(),
    })
    this._gateKey = keyThingId === null ? null : { gateId, keyThingId, name, toast, reminded: false }
  }

  /** A door wants an item now; hiding that comes next. */
  doorLocked(doorId: string, name: string, keyThingId: string | null): void {
    this.forget()
    if (keyThingId === null) return
    this._gateKey = { gateId: doorId, keyThingId, name, reminded: false }
    this.thingsChanged()
  }

  /** Another project: neither the reminder nor the Undo may reach into it. */
  forget(): void {
    this._gateKey?.toast?.dismiss()
    this._gateKey = null
  }

  /** Once the gate stands on a map its key is what comes next; once that lies there too, nothing is. */
  thingsChanged(): void {
    const waiting = this._gateKey
    if (!waiting) return
    if (this._host.isPlaced(waiting.keyThingId)) {
      this.forget()
      return
    }
    if (waiting.reminded || !this._host.isPlaced(waiting.gateId)) return
    waiting.toast?.dismiss()
    const toast = this._host.askToHide(waiting.name, waiting.keyThingId)
    this._gateKey = { ...waiting, toast, reminded: true }
  }
}
