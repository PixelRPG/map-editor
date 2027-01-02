/** A listener for one event of a {@link TypedEmitter} event map. */
export type TypedListener<T> = (payload: T) => void

/**
 * Minimal typed multi-listener event emitter — THE one
 * controller→host notification mechanism in the maker.
 *
 * Every maker service/controller that needs to notify the window (or a
 * sibling) exposes a typed `on(event, listener)` delegating to a
 * private instance of this class, mirroring the pattern
 * `SessionService` established: typed event maps (no raw string
 * literals beyond the keys of the map), multiple listeners per event,
 * and unsubscribe closures so hosts can tear down symmetrically.
 *
 * Replaces the previous five ad-hoc flavours (nullable callback
 * fields, single-listener setter methods, host-bound view callbacks,
 * …) which were each "null until the host wires it" and produced
 * silent no-refresh bugs when a wiring line was forgotten.
 *
 * Deliberately NOT `ex.EventEmitter`: that one is for engine-side
 * events (AGENTS.md); maker controllers are plain TS services with no
 * Excalibur dependency. GTK widgets keep using GObject signals.
 */
export class TypedEmitter<Events extends object> {
  private readonly listeners = new Map<keyof Events, Set<TypedListener<never>>>()

  /** Subscribe to `event`. Returns an unsubscribe closure. */
  on<K extends keyof Events>(event: K, listener: TypedListener<Events[K]>): () => void {
    let set = this.listeners.get(event)
    if (!set) {
      set = new Set()
      this.listeners.set(event, set)
    }
    set.add(listener as TypedListener<never>)
    return () => set?.delete(listener as TypedListener<never>)
  }

  /**
   * Call `listener` after any of `events`, and once for all that are said together: after the last of them.
   * For what has to be worked out anew, and not for what has to know which event it was.
   */
  onAnyOf(events: readonly (keyof Events)[], listener: () => void): () => void {
    const said = () => {
      if (this.afterAll) this.afterAll.add(listener)
      else listener()
    }
    const ends = events.map((event) => this.on(event, said))
    return () => {
      for (const end of ends) end()
    }
  }

  /** Who of {@link onAnyOf} is to be called once all that is held back is said; `null` outside of it. */
  private afterAll: Set<() => void> | null = null

  /** What is to be said once {@link together} is over; `null` outside of it. */
  private held: Array<{ readonly event: keyof Events; readonly payload: unknown }> | null = null

  /** Hold back what `run` says until it is over, and then say the same only once. */
  together<T>(run: () => T): T {
    if (this.held) return run()
    const held: typeof this.held = []
    this.held = held
    try {
      return run()
    } finally {
      this.held = null
      this.sayAll(held)
    }
  }

  private sayAll(held: NonNullable<typeof this.held>): void {
    const isFirst = this.afterAll === null
    this.afterAll ??= new Set()
    const after = this.afterAll
    try {
      for (const { event, payload } of held) this.emit(event, payload as Events[typeof event])
    } finally {
      if (isFirst) this.afterAll = null
    }
    if (isFirst) for (const listener of after) listener()
  }

  /** Invoke every listener registered for `event` with `payload`. */
  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    if (this.held) {
      const isKnown = this.held.some((one) => one.event === event && isSame(one.payload, payload))
      if (!isKnown) this.held.push({ event, payload })
      return
    }
    const set = this.listeners.get(event)
    if (!set) return
    // Copy so a listener that unsubscribes (itself or a sibling)
    // mid-dispatch can't skip entries of the live Set.
    for (const listener of [...set]) (listener as TypedListener<Events[K]>)(payload)
  }
}

/** Whether two payloads say the same: each is nothing, or an object with the same values. */
function isSame(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const [one, other] = [a, b] as Record<string, unknown>[]
  const keys = Object.keys(one)
  return keys.length === Object.keys(other).length && keys.every((key) => one[key] === other[key])
}
