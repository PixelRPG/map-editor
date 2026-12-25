/** Arguments of a call to the daemon, with the D-Bus signature they go out in. */
export interface AvahiArgs {
  signature: string
  values: unknown[]
}

export type AvahiSignal = (path: string, signal: string, args: unknown[]) => void

/** The Avahi daemon, as much of it as the maker talks to. A seam, so that specs need no daemon. */
export interface AvahiBus {
  /** `there` when the daemon answers, also after a restart; `gone` when it ends or was never there. Returns how to stop. */
  watch(there: () => void, gone: () => void): () => void
  call(path: string, iface: string, method: string, args?: AvahiArgs): Promise<unknown[]>
  /** Every signal of `iface`, whichever object it is about. Returns how to stop. */
  onSignal(iface: string, listener: AvahiSignal): () => void
}

/** The daemon said no. `reason` is the last part of the D-Bus name of the error, e.g. `CollisionError`. */
export class AvahiError extends Error {
  constructor(
    readonly reason: string,
    message: string,
  ) {
    super(message)
    this.name = 'AvahiError'
  }
}
