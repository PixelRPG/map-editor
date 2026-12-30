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
  /** What came before anybody listened. */
  private readonly held = new Map<keyof Events, Array<Events[keyof Events]>>()

  /**
   * Keep what comes of `event` until somebody listens, and a moment longer:
   * they take on all their listeners in one go, and each of them hears it.
   */
  hold(event: keyof Events): void {
    this.held.set(event, [])
  }

  on<K extends keyof Events>(event: K, listener: (payload: Events[K]) => void): { close(): void } {
    const all = this.listeners.get(event) ?? new Set()
    this.listeners.set(event, all)
    all.add(listener)
    if (this.held.has(event)) queueMicrotask(() => this.release(event))
    return { close: () => void all.delete(listener) }
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const held = this.held.get(event)
    if (held) {
      held.push(payload)
      return
    }
    // A copy: a listener may take itself or another one out.
    for (const listener of [...(this.listeners.get(event) ?? [])]) (listener as (payload: Events[K]) => void)(payload)
  }

  /** Nothing of `event` is kept any more: whoever listens hears it now. */
  release(event: keyof Events): void {
    const held = this.held.get(event) ?? []
    this.held.delete(event)
    for (const payload of held) this.emit(event, payload)
  }
}
