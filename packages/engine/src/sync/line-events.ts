/**
 * Listeners for the events of a {@link PeerSession}, with the calls of
 * `ex.EventEmitter` that are used here.
 *
 * Not Excalibur's own, though that is the rule for the engine: a browser game
 * loads the line apart from the game, and that one import would bring all of
 * Excalibur along a second time (590 KB).
 */
export class LineEvents<Events extends object> {
  private readonly listeners = new Map<keyof Events, Set<(payload: never) => void>>()

  on<K extends keyof Events>(event: K, listener: (payload: Events[K]) => void): { close(): void } {
    const all = this.listeners.get(event) ?? new Set()
    this.listeners.set(event, all)
    all.add(listener)
    return { close: () => void all.delete(listener) }
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    // A copy: a listener may take itself or another one out.
    for (const listener of [...(this.listeners.get(event) ?? [])]) (listener as (payload: Events[K]) => void)(payload)
  }
}
