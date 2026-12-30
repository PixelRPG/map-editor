import { EventEmitter, type Handler, type Subscription } from 'excalibur'
import type { EngineEventMap } from '../types/engine-events.ts'
import { type RunEvent, reachOf } from './event-reach.ts'

/** @param from the map it was said to, `null` for what concerns the run. */
type HearsAll = (type: string, event: unknown, from: MapEvents | null) => void

/** Somebody who listens: on a map, or from outside (`map` is `null`). */
interface Listener {
  readonly map: MapEvents | null
  readonly handler: Handler<unknown>
}

type Listeners = Record<string, Listener[] | undefined>

/** An event of a map was said, and nobody knows of which. */
export class EventWithoutMapError extends Error {
  constructor(type: string) {
    super(`"${type}" is an event of a map, so it has to be said there (MapScene.mapEvents), not on the bus`)
    this.name = 'EventWithoutMapError'
  }
}

/**
 * The event bus of an engine. There is one, so all who listen are told in the
 * order they came in, wherever they are. Every map talks on a view of its own
 * ({@link forMap}), and `REACH` says of every event whom it concerns.
 *
 * Whoever listens here, from outside of every map, hears what concerns the run,
 * and of the rest what is said on the map on the screen. Saying something
 * here is only possible for what concerns the run.
 */
export class EngineBus extends EventEmitter<EngineEventMap> {
  private listeners: Listeners = {}
  private onceListeners: Listeners = {}
  private readonly ears = new Set<HearsAll>()
  private readonly maps = new Set<MapEvents>()

  /** What one map says and hears, from now until it is closed. */
  forMap(): MapEvents {
    const map = new MapEvents(this)
    this.maps.add(map)
    return map
  }

  /**
   * `hears` gets every event of every map before anybody answers it. Returns how to stop.
   *
   * A listener put on with `on` hears what is said while an event is being
   * answered before the event itself, if it came later than whoever answers.
   * Whoever has to say it all again elsewhere needs the order it was said in.
   */
  hearAll(hears: HearsAll): () => void {
    this.ears.add(hears)
    return () => void this.ears.delete(hears)
  }

  override emit<E extends RunEvent>(type: E, event: EngineEventMap[E]): void
  override emit(type: string, event?: unknown): void {
    if (reachOf(type) !== 'run') throw new EventWithoutMapError(type)
    this.tell(type, event, null)
  }

  override on<E extends string & keyof EngineEventMap>(type: E, handler: Handler<EngineEventMap[E]>): Subscription
  override on(type: string, handler: Handler<unknown>): Subscription {
    return this.listen(type, handler, null)
  }

  override once<E extends string & keyof EngineEventMap>(type: E, handler: Handler<EngineEventMap[E]>): Subscription
  override once(type: string, handler: Handler<unknown>): Subscription {
    return this.listen(type, handler, null, true)
  }

  override off(type: string, handler?: Handler<unknown>): void {
    this.forget(type, null, handler)
  }

  override clear(): void {
    super.clear()
    this.listeners = {}
    this.onceListeners = {}
  }

  /** Said by a map, or without one what concerns the run. For {@link MapEvents}. */
  tell(type: string, event: unknown, from: MapEvents | null): void {
    if (this.ears.size > 0) for (const hears of [...this.ears]) hears(type, event, from)
    call(this.listeners[type], event, from)
    const once = this.onceListeners[type]
    if (once) {
      // Whoever could not hear it goes on waiting.
      this.onceListeners[type] = once.filter((one) => !isFor(one, from))
      call(once, event, from)
    }
    // Only what was put on with `pipe` is left to it.
    if (isFor(OUTSIDE, from)) super.emit(type, event)
  }

  /** For {@link MapEvents}; from outside it is `on` and `once`. */
  listen(type: string, handler: Handler<unknown>, map: MapEvents | null, isOnce = false): Subscription {
    const all = isOnce ? this.onceListeners : this.listeners
    const listener = { map, handler }
    const ofType = all[type]
    if (ofType) ofType.push(listener)
    else all[type] = [listener]
    return { close: () => this.keep(type, (one) => one !== listener) }
  }

  /** For {@link MapEvents}; without a handler all of theirs. */
  forget(type: string, map: MapEvents | null, handler?: Handler<unknown>): void {
    this.keep(type, (one) => one.map !== map || (handler !== undefined && one.handler !== handler))
  }

  /** Another array, never the same one shorter: an event may be on its way through it. */
  private keep(type: string, stays: (one: Listener) => boolean): void {
    this.listeners[type] = this.listeners[type]?.filter(stays)
    this.onceListeners[type] = this.onceListeners[type]?.filter(stays)
  }

  /** The map the hero of `playerId` is on; `asks` when nobody has them. For {@link MapEvents}. */
  whereIs(playerId: string, asks: MapEvents): MapEvents {
    if (this.maps.size < 2 || asks.holds(playerId)) return asks
    for (const map of this.maps) if (map.holds(playerId)) return map
    return asks
  }

  /** A map is over. For {@link MapEvents}. */
  drop(map: MapEvents): void {
    this.maps.delete(map)
    this.forgetAll(map)
  }

  /** For {@link MapEvents}. */
  forgetAll(map: MapEvents): void {
    for (const type of new Set([...Object.keys(this.listeners), ...Object.keys(this.onceListeners)]))
      this.forget(type, map)
  }
}

const OUTSIDE: Pick<Listener, 'map'> = { map: null }

function isFor({ map }: Pick<Listener, 'map'>, from: MapEvents | null): boolean {
  if (map?.isClosed) return false
  return from === null || map === from || (map === null && from.isShown)
}

/** As Excalibur does it: whoever comes while an event is told hears it too, and whoever goes still does. */
function call(listeners: readonly Listener[] | undefined, event: unknown, from: MapEvents | null): void {
  if (!listeners) return
  for (let index = 0; index < listeners.length; index++) {
    if (isFor(listeners[index], from)) listeners[index].handler(event)
  }
}

/**
 * The bus as one map has it: what is said here is said on this map, and
 * whoever listens here hears what concerns this map. Everything a map does goes
 * through it, so its systems need not know that there are others.
 */
export class MapEvents extends EventEmitter<EngineEventMap> {
  private hasHero: ((playerId: string) => boolean) | null = null
  private _isShown = false
  private _isLeft = false
  private _isClosed = false

  /** Through {@link EngineBus.forMap}. */
  constructor(private readonly bus: EngineBus) {
    super()
  }

  /** Whether it is on the screen, so whoever listens from outside hears it. */
  get isShown(): boolean {
    return this._isShown
  }

  /** Over: it says nothing and hears nothing any more. */
  get isClosed(): boolean {
    return this._isClosed
  }

  /** Whose heroes are on it. */
  followHeroes(hasHero: (playerId: string) => boolean): void {
    this.hasHero = hasHero
  }

  /** It comes onto the screen. The map before it is heard until it is closed, for a moment both are. */
  show(): void {
    this._isShown = true
  }

  /** It could not be shown, and goes on beside the screen. */
  hide(): void {
    this._isShown = false
  }

  /** Everybody goes from here: what is still said about a player here is for nobody elsewhere. */
  leave(): void {
    this._isLeft = true
  }

  /** They could not go, and are here as before. */
  stay(): void {
    this._isLeft = false
  }

  close(): void {
    this._isClosed = true
    this.hasHero = null
    this.bus.drop(this)
  }

  /** Whether the hero of `playerId` is on this map and stays. */
  holds(playerId: string): boolean {
    return !this._isLeft && this.hasHero?.(playerId) === true
  }

  override emit<E extends string & keyof EngineEventMap>(type: E, event: EngineEventMap[E]): void
  override emit(type: string, event?: unknown): void {
    if (this._isClosed) return
    const reach = reachOf(type)
    if (reach === 'player' && !this._isLeft) {
      const { playerId } = event as { playerId?: string }
      this.bus.tell(type, event, playerId === undefined ? this : this.bus.whereIs(playerId, this))
    } else this.bus.tell(type, event, reach === 'run' ? null : this)
  }

  override on<E extends string & keyof EngineEventMap>(type: E, handler: Handler<EngineEventMap[E]>): Subscription
  override on(type: string, handler: Handler<unknown>): Subscription {
    return this._isClosed ? { close: () => {} } : this.bus.listen(type, handler, this)
  }

  override once<E extends string & keyof EngineEventMap>(type: E, handler: Handler<EngineEventMap[E]>): Subscription
  override once(type: string, handler: Handler<unknown>): Subscription {
    return this._isClosed ? { close: () => {} } : this.bus.listen(type, handler, this, true)
  }

  override off(type: string, handler?: Handler<unknown>): void {
    this.bus.forget(type, this, handler)
  }

  /** Nobody on this map listens any more; everybody else does. */
  override clear(): void {
    this.bus.forgetAll(this)
  }
}

/** What `scene` says and hears; `null` for one that is no map, or a map without a bus of the engine. */
export function mapEventsOf(scene: unknown): MapEvents | null {
  const events = (scene as { mapEvents?: unknown } | null | undefined)?.mapEvents
  return events instanceof MapEvents ? events : null
}

/** Whether something said `from` there is of `scene`, or concerns the run. For whoever hears all and tells of one map. */
export function isSaidOn(scene: unknown, from: MapEvents | null): boolean {
  return from === null || from === mapEventsOf(scene)
}
