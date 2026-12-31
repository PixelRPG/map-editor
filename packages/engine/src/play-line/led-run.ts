import type { Scene } from 'excalibur'
import { type GameSaveStateComponent, PausedComponent, PlayerSessionComponent } from '../components/index.ts'
import type { Trace } from '../services/traces.ts'
import type { MapData } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { type FloorTrace, packPlaces, type Step, type Whole } from './messages.ts'
import { SceneWatch } from './scene-watch.ts'
import type { Said } from './what-crosses.ts'

/** Twenty states a second. */
export const PLACES_EVERY_MS = 50
/** While nothing moves it is only a sign of life. */
const STILL_EVERY_MS = 500
/** With more bodies than fit into one fast message they go over the sure channel, and not that often. */
const MANY_EVERY_MS = 250
/** What a line takes as a fast message, with room for its frame. */
const MAX_FAST_LENGTH = 15_000

/** A map of the run that is led, with the scene it is played in. */
export interface LedMap {
  readonly scene: Scene
  readonly map: MapData
}

export interface LedRunOptions extends LedMap {
  readonly number: number
  readonly store: GameSaveStateComponent
  readonly byDoor: boolean
}

/**
 * The run in one scene, from its beginning to its end, put into words for those
 * who see that map. Each map that is played has its own, and what is asked for
 * here counts as told to all of them. It knows nobody and sends nothing.
 */
export class LedRun {
  readonly number: number
  /** Another one = another run, or another map: each has its own. */
  readonly store: GameSaveStateComponent
  readonly byDoor: boolean
  readonly mapId: string
  readonly watch: SceneWatch
  private said: Said[] = []
  private jumps = 0
  private placesNumber = 0
  private placesAtMs = Number.NEGATIVE_INFINITY
  private toldRevision: number
  private toldPlaying: number
  private toldTraces: readonly Trace[]

  constructor({ scene, map, number, store, byDoor }: LedRunOptions) {
    this.number = number
    this.store = store
    this.byDoor = byDoor
    this.mapId = map.id
    this.watch = new SceneWatch(scene, map)
    this.toldRevision = store.revision
    this.toldPlaying = store.playing
    this.toldTraces = store.traces.lying
  }

  get scene(): Scene {
    return this.watch.scene
  }

  /** Its systems have set it up: before that nobody is on it. */
  get stands(): boolean {
    return SessionState.get(this.scene, PlayerSessionComponent) !== null
  }

  /** To be told with the next step. */
  hear(said: Said): void {
    // A copy: whoever said it may write into it afterwards.
    this.said.push(JSON.parse(JSON.stringify(said)) as Said)
  }

  /** Nobody sees this map: whoever comes later finds what is open, and hears none of the words before. */
  forget(): void {
    if (this.said.length > 0) this.said = []
  }

  /** Somebody was moved a long way in one frame, and nobody shall see them glide there. */
  jump(): void {
    this.jumps++
  }

  /** What this frame has changed; `null` = nothing. */
  step(atMs: number): object | null {
    const changes = this.changes()
    this.said = []
    this.toldRevision = this.store.revision
    this.toldPlaying = this.store.playing
    this.toldTraces = this.store.traces.lying
    const cast = this.watch.newCast()
    const view = this.watch.newView()
    if (!changes && !cast && !view) return null
    return {
      scene: this.number,
      atMs,
      ...changes,
      ...(cast && { cast, places: this.places(atMs) }),
      ...(view && { view }),
    }
  }

  /**
   * For whoever does not see this map any more: the words up to now and what they
   * have changed. Nothing of the bodies, which may be gone already. The others are still to be told.
   */
  lastWords(atMs: number): object | null {
    const changes = this.changes()
    return changes && { scene: this.number, atMs, ...changes }
  }

  /**
   * Everything as it is right after the last {@link step}, for whoever comes in now:
   * the steps go on from here. `open` is what is open on the map.
   */
  whole(atMs: number, open: readonly Said[]): object {
    // Those who are in have been told already; if nobody is, it counts from here.
    const { store, watch } = this
    this.toldRevision = store.revision
    this.toldPlaying = store.playing
    this.toldTraces = store.traces.lying
    watch.newCast()
    watch.newView()
    const since = watch.since()
    const whole: Omit<Whole, 'places'> = {
      scene: this.number,
      atMs,
      record: store.record,
      playing: store.playing,
      traces: this.traces(),
      cast: watch.cast(),
      ...(since && { since }),
      view: watch.view(),
      open,
    }
    return { ...whole, places: this.places(atMs) }
  }

  /** Where everybody is, when it is time to say it. `isLong`: it does not fit into a fast message. */
  duePlaces(atMs: number): { readonly places: object; readonly isLong: boolean } | null {
    const isStill = SessionState.get(this.scene, PausedComponent) !== null
    const passed = atMs - this.placesAtMs
    // A frame comes when it comes: half of one early is nearer than half of one late.
    if (passed < (isStill ? STILL_EVERY_MS : PLACES_EVERY_MS) - 8) return null
    const places = this.places(atMs)
    const isLong = JSON.stringify(places).length > MAX_FAST_LENGTH
    if (isLong && passed < MANY_EVERY_MS) return null
    this.placesAtMs = atMs
    return { places, isLong }
  }

  private changes(): Pick<Step, 'record' | 'playing' | 'traces' | 'said'> | null {
    const { store, said } = this
    const isNew = store.revision !== this.toldRevision
    const isOtherNumber = store.playing !== this.toldPlaying
    const isOtherFloor = store.traces.lying !== this.toldTraces
    if (!isNew && !isOtherNumber && !isOtherFloor && said.length === 0) return null
    return {
      ...(isNew && { record: store.record }),
      ...(isOtherNumber && { playing: store.playing }),
      ...(isOtherFloor && { traces: this.traces() }),
      ...(said.length > 0 && { said }),
    }
  }

  /** Of this map; those of the others are told with the scene there. */
  private traces(): readonly FloorTrace[] {
    return this.store.traces.lying.filter(({ mapId }) => mapId === this.mapId).map(({ mapId: _, ...trace }) => trace)
  }

  private places(atMs: number): object {
    const all = this.watch.places()
    return packPlaces({
      scene: this.number,
      number: ++this.placesNumber,
      atMs,
      jumps: this.jumps,
      playedMs: null,
      all,
    })
  }
}
