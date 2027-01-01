import {
  applyToClosedMap,
  type Command,
  type DecodedOperation,
  decodeOperation,
  type Engine,
  type MapCopy,
  type MapResource,
  type Operation,
  type OwnEdit,
  ResizeMapCommand,
  TakeOverMapCommand,
} from '@pixelrpg/engine'

import { scopedLogger } from './collab-log.ts'

const log = scopedLogger('collab-map-ops')

/**
 * How many edits may wait. Far more than two people make while a copy or a map
 * is opened; only a map that never opens, or a broken app, gets there.
 */
export const MAX_WAITING_EDITS = 5_000

/** The queue is full, so an edit was given up. */
export class TooManyEditsError extends Error {
  constructor() {
    super('too many edits are waiting')
    this.name = 'TooManyEditsError'
  }
}

/** An edit of a peer or, with its `command`, something else that has to go in between two of them. */
interface Waiting {
  readonly op: Operation
  readonly command?: Command
  readonly isEdit: boolean
}

/** The maps of the open project, for edits that arrive while no engine shows them. */
export interface ClosedMaps {
  /** `null` = the project has no such map, a promise = it is just being loaded. */
  find(mapId: string): MapResource | Promise<unknown> | null
  /** The data of this map was edited, by whomever: it has to be saved. */
  changed(mapId: string): void
}

/**
 * Edit a map that is not on the screen: into its data, and on to be saved. An engine
 * knows whether somebody plays on it right now. A peer's edits and one's own both
 * come this way. `own` as in `applyUnder`.
 */
export function editClosedMap(
  map: MapResource,
  mapId: string,
  edit: DecodedOperation,
  { maps, engine }: { maps: ClosedMaps; engine: Pick<Engine, 'editOtherMap'> | null },
  own: readonly OwnEdit[] = [],
): void {
  if (engine) engine.editOtherMap(map, mapId, edit, own)
  else applyToClosedMap(map, edit, own)
  maps.changed(mapId)
}

/** What the router needs of a live engine. */
export type MapOpEngine = Pick<
  Engine,
  'currentMapId' | 'whenSettled' | 'whenMapIsFree' | 'editOtherMap' | 'applyRemote'
>

export interface MapOpRouterOptions {
  /** Edits of our own that the sender of `op` had not seen, oldest first; they are put on top again. */
  crossedBy?(op: Operation): readonly OwnEdit[]
  /** Wraps the applying of `op`. */
  during?(op: Operation, run: () => void): void
  /** `op` is in the map now. */
  applied?(op: Operation): void
  /** `op` is dealt with, whether it could be applied or not. */
  done(op: Operation): void
  /** An edit could not be applied: this map is no longer the same as the peer's. */
  failed(mapId: string | undefined, error: unknown): void
  /** How many edits may wait; {@link MAX_WAITING_EDITS} by default, fewer in tests. */
  maxWaiting?: number
}

/**
 * Puts every map edit of a peer where it belongs, one after the other: into
 * the engine when its map is on screen, else into the map's data. Edits wait
 * here while neither is possible, because an engine is coming up, a map is
 * being loaded or no project is open yet. An edit goes to exactly one of the
 * two, so none is lost and none counts twice. When more than
 * {@link MAX_WAITING_EDITS} wait, the newest is given up and reported as failed.
 */
export class MapOpRouter {
  private readonly waiting: Waiting[] = []
  private engine: MapOpEngine | null = null
  private engineComing = false
  private maps: ClosedMaps | null = null
  private running = false
  private closed = false
  /** Ends a wait early: what was waited for may never come once an engine is gone. */
  private wake: (() => void) | null = null
  private whenEmpty: Array<() => void> = []

  constructor(private readonly options: MapOpRouterOptions) {}

  /** The engine that shows a map now, or `null`. `coming`: one is being started, so wait for it. */
  setEngine(engine: MapOpEngine | null, coming = false): void {
    this.engine = engine
    this.engineComing = coming
    this.goOn()
  }

  /** `null` while no project is open. */
  setMaps(maps: ClosedMaps | null): void {
    this.maps = maps
    this.goOn()
  }

  push(op: Operation): void {
    this.add({ op, isEdit: true })
  }

  /**
   * The host's copy of a map takes the place of ours once all is in that came
   * before it. `seen` as in {@link Operation}: what of ours is in it.
   */
  takeOver(mapId: string, copy: MapCopy, seen: number): void {
    const command = new TakeOverMapCommand(copy)
    this.add({ op: { kind: command.kind, payload: null, peerId: '', seq: -1, mapId, seen }, command, isEdit: false })
  }

  private add(entry: Waiting): void {
    const { op } = entry
    if (this.closed) return
    if (this.waiting.length >= (this.options.maxWaiting ?? MAX_WAITING_EDITS)) {
      this.options.failed(op.mapId, new TooManyEditsError())
      return
    }
    this.waiting.push(entry)
    this.goOn()
  }

  /** Drop what waits and is not wanted any more, e.g. what a snapshot already holds. */
  drop(unwanted: (op: Operation) => boolean): void {
    const kept = this.waiting.filter(({ op }) => !unwanted(op))
    this.waiting.splice(0, this.waiting.length, ...kept)
  }

  get isEmpty(): boolean {
    return this.waiting.length === 0
  }

  /** Resolves once nothing waits any more. */
  drained(): Promise<void> {
    if (this.isEmpty || this.closed) return Promise.resolve()
    return new Promise((resolve) => this.whenEmpty.push(resolve))
  }

  close(): void {
    this.closed = true
    this.waiting.length = 0
    this.engine = null
    this.maps = null
    this.wake?.()
    this.tellEmpty()
  }

  private goOn(): void {
    this.wake?.()
    if (!this.running) void this.run()
  }

  /** Runs without a pause as long as nothing has to be waited for. */
  private async run(): Promise<void> {
    this.running = true
    try {
      while (this.waiting.length > 0 && !this.engineComing) {
        const entry = this.waiting[0]
        const { op } = entry
        const wait = this.apply(entry)
        if (wait === 'blocked') return
        if (wait) {
          const error = await this.until(wait)
          if (error === null) continue
          this.options.failed(op.mapId, error)
        }
        if (this.closed) return
        this.waiting.shift()
        if (entry.isEdit) this.options.done(op)
      }
    } finally {
      this.running = false
      if (this.isEmpty) this.tellEmpty()
    }
  }

  /** `null` = dealt with; otherwise what to wait for before trying again. */
  private apply(entry: Waiting): Promise<unknown> | 'blocked' | null {
    const { op } = entry
    const engine = this.engine
    const maps = this.maps
    const settling = engine?.whenSettled()
    // A map change under way: the scene being built may or may not see an edit made now.
    if (settling) return settling
    // The ground must not change under a hero who walks on it.
    const isOfGround = op.kind === ResizeMapCommand.KIND || !entry.isEdit
    const running = isOfGround && engine?.currentMapId === op.mapId && engine?.whenMapIsFree()
    if (running) return running
    if (engine && (op.mapId === undefined || op.mapId === engine.currentMapId)) {
      this.attempt(op, () => engine.applyRemote(decoded(entry), this.crossed(op)))
      return null
    }
    if (op.mapId === undefined) {
      this.options.failed(undefined, new Error('an edit without a map, and none is open'))
      return null
    }
    if (!maps) return 'blocked'
    const { mapId } = op
    const map = maps.find(mapId)
    // Deleted meanwhile: there is nothing left to edit.
    if (!map) return null
    if (map instanceof Promise) return map
    this.attempt(op, () => {
      editClosedMap(map, mapId, decoded(entry), { maps, engine }, this.crossed(op))
    })
    return null
  }

  private crossed(op: Operation): readonly OwnEdit[] {
    return this.options.crossedBy?.(op) ?? []
  }

  /** One bad edit must not hold up the ones behind it. */
  private attempt(op: Operation, run: () => void): void {
    const { during = (_op, apply) => apply() } = this.options
    try {
      during(op, run)
    } catch (error) {
      log.warn(`could not apply ${op.kind}`, error)
      this.options.failed(op.mapId, error)
      return
    }
    this.options.applied?.(op)
  }

  /** Resolves to why the wait failed, or `null`. */
  private until(settled: Promise<unknown>): Promise<unknown> {
    return new Promise((resolve) => {
      const wake = (error: unknown = null) => {
        if (this.wake === wakeUp) this.wake = null
        resolve(error)
      }
      const wakeUp = () => wake()
      this.wake = wakeUp
      settled.then(wakeUp, (error: unknown) => wake(error ?? new Error('gone')))
    })
  }

  private tellEmpty(): void {
    for (const tell of this.whenEmpty.splice(0)) tell()
  }
}

function decoded({ op, command }: Waiting): DecodedOperation {
  if (command) return { command, direction: 'apply', isFriends: true }
  const edit = decodeOperation(op)
  if (!edit) throw new Error(`unknown edit "${op.kind}"`)
  return edit
}
