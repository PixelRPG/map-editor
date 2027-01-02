import type { Command, EditHistories, GameProjectData, JoinedCommand, MapData } from '@pixelrpg/engine'

import type { GameMaps } from './game-maps.ts'
import {
  changedBetween,
  type ChangedRecord,
  changesLeft,
  entriesOf,
  entryNow,
  isRenamed,
  partingOf,
  type Stayed,
  turned,
} from './step-records.ts'
import { type MapChange, mapsParting, mapTurned, type StayedMap, type WholeMap } from './step-maps.ts'

/**
 * What one step did. On the open map it is a step that can be undone; what was done on closed maps belongs to it.
 * Where nothing was done on the open map there is nothing to undo there, unless the step is made {@link begin} on
 * a closed one.
 */
export class StepOnMaps {
  /** What the next command on the open map is a part of, and which map that is. */
  first: Command | undefined
  mapId: string | undefined
  /** All it did on the maps. Any of them can be the one that stands for it on a map, see `EditHistories.bringUp`. */
  readonly commands: Command[] = []
  /** What changed in the lists of the project. */
  records: readonly ChangedRecord[] = []
  /** The maps that came with it, or went. */
  maps: readonly MapChange[] = []
  /** What came with it and was still there after the last undo. */
  stayed: readonly (Stayed | StayedMap)[] = []
  /** For a step with nothing on a map, which no map can undo. */
  isTakenBack = false
  private readonly waiting: JoinedCommand[] = []

  constructor(
    private readonly histories: () => EditHistories | undefined,
    private readonly did: (command: Command) => void,
  ) {}

  /** `command` is done on `mapId`. The first one is the step of that map, and the others belong to it. */
  begin(mapId: string, command: Command): void {
    this.add(command)
    if (this.first) return
    this.first = command
    this.mapId = mapId
    for (const part of this.waiting.splice(0)) this.histories()?.join(command, part)
  }

  doneOnClosed(part: JoinedCommand): void {
    this.add(part.command)
    if (this.first) this.histories()?.join(this.first, part)
    else this.waiting.push(part)
  }

  private add(command: Command): void {
    this.commands.push(command)
    this.did(command)
  }
}

/** What {@link OneStep} needs of the store. */
export interface OneStepPorts {
  data(): GameProjectData | null
  maps(): MapData[]
  histories(): EditHistories | undefined
  /** Do `run`, and say what it has to say once after it. */
  sayingOnce<T>(run: () => T): T
  /** Write the project. */
  save(): void
  /** Put `after` in the place of `before`: saved, sent and said. `null` is nothing in that place. */
  put(record: ChangedRecord): void
  gameMaps(): Pick<GameMaps, 'writeMaps' | 'removeMap' | 'whole' | 'takenMapIds'>
  /** Whether a map can come or go now: not while friends play. */
  mayChangeMaps(): boolean
  /** Say that this has to wait until the friends stop. */
  sayLater(): void
  /** Take a step of a map back, whatever was done after it. Answers whether that was possible now. */
  back(step: Command): boolean
}

/**
 * Several changes of the game that are one for whoever makes them, like a new name and everywhere somebody speaks
 * under it. The project is written once and each change said once, both before the call returns. On the open map it is
 * one step, and an undo there takes all of it back, also what changed on closed maps and in the lists of the project.
 */
export class OneStep {
  /** The step that is being made; `null` between steps. */
  current: StepOnMaps | null = null
  /** While changes are made together: whether the project is to be written after them. */
  private isToSave: boolean | null = null
  private readonly steps = new WeakMap<Command, StepOnMaps>()
  /** The steps that gave an entry of the project another name, by its id. */
  private readonly namings = new Map<string, StepOnMaps[]>()

  constructor(private readonly ports: OneStepPorts) {}

  /**
   * Do `run` as one step, or as a part of the one that is being made. With `undoable` off no map can undo it: it
   * belongs to something that is set back elsewhere.
   */
  make<T>(run: () => T, { undoable = true } = {}): T {
    return this.keep(run, undoable).answer
  }

  /** {@link make}, and the step: {@link takeBack} is the way back where no map has one. */
  keep<T>(run: () => T, undoable = true): { readonly answer: T; readonly step: StepOnMaps } {
    if (this.current) return { answer: run(), step: this.current }
    const step: StepOnMaps = new StepOnMaps(
      () => this.ports.histories(),
      (command) => {
        if (undoable) this.steps.set(command, step)
        else this.ports.histories()?.drop(command)
      },
    )
    const answer = this.together(() => {
      const before = entriesOf(this.ports.data())
      this.current = step
      try {
        return run()
      } finally {
        this.current = null
        step.records = changedBetween(before, entriesOf(this.ports.data()))
        for (const { id } of step.records.filter(isRenamed)) this.keepNaming(id, step)
      }
    })
    return { answer, step }
  }

  /** Write the project once for all that `run` changes, and then say each change once. */
  together<T>(run: () => T): T {
    if (this.isToSave !== null) return run()
    return this.ports.sayingOnce(() => {
      this.isToSave = false
      try {
        return run()
      } finally {
        const { isToSave } = this
        this.isToSave = null
        if (isToSave) this.ports.save()
      }
    })
  }

  /** Do `records` in the project, as a part of the step that is being made. */
  put(records: readonly ChangedRecord[]): void {
    for (const record of records) this.ports.put(record)
  }

  /** Whether the project is written after the changes that are being made, and not now. */
  savesLater(): boolean {
    if (this.isToSave === null) return false
    this.isToSave = true
    return true
  }

  /** What changed in the lists of the project with the step `command` of a map. */
  recordsOf(command: Command): readonly ChangedRecord[] {
    return this.steps.get(command)?.records ?? []
  }

  /** What came with the step `command` of a map and stayed when it was undone. */
  stayedWith(command: Command): readonly (Stayed | StayedMap)[] {
    return this.steps.get(command)?.stayed ?? []
  }

  /** `go` takes `command` back on the maps or does it again. Do the same with what changed in the project with it. */
  take<T>(which: 'undo' | 'redo', command: Command, go: () => T): T | null {
    const step = this.steps.get(command)
    if (step && !this.mayTake(step)) {
      this.ports.sayLater()
      return null
    }
    return step ? this.takeRecords(which, step, go) : this.together(go)
  }

  /** Whether `step` is done and {@link takeBack} can take it back. */
  isDone({ commands, records, maps, isTakenBack }: StepOnMaps): boolean {
    if (commands.length === 0) return records.length + maps.length > 0 && !isTakenBack
    return commands.some((command) => this.ports.histories()?.isDone(command))
  }

  /**
   * Take `step` back, whatever was done after it, on all maps and in the project. What came with it and is in use by
   * now stays, as with an undo on the map: who wants all or nothing looks first (`entriesChangedSince`).
   */
  takeBack(step: StepOnMaps): boolean {
    if (!this.isDone(step) || !this.mayTake(step)) return false
    const command = step.commands.find((one) => this.ports.histories()?.isDone(one))
    const isBack = this.takeRecords('undo', step, () => !command || this.ports.back(command))
    if (isBack) step.isTakenBack = true
    return isBack
  }

  private mayTake({ maps }: StepOnMaps): boolean {
    return maps.length === 0 || this.ports.mayChangeMaps()
  }

  /**
   * Bring those of `changes` that come, as a part of the step that is being made, after `first`: whoever stands there
   * is in the game before. `false`, and nothing done, when the file of one of them cannot be written.
   */
  bringMaps(changes: readonly MapChange[], first: () => void): boolean {
    if (changes.length === 0) {
      first()
      return true
    }
    const maps = this.ports.gameMaps()
    const taken = maps.takenMapIds()
    // One that somebody deleted since is theirs to bring back.
    const coming = changes.flatMap(({ id, after }) => (after && !taken.has(id) ? [after] : []))
    const add = maps.writeMaps(coming)
    if (!add) return false
    first()
    add()
    if (this.current) this.current.maps = [...this.current.maps, ...changes]
    return true
  }

  /** Take those of `changes` that go off the game, as far as nobody needs them. Answers which stay, and what went. */
  takeMaps(changes: readonly MapChange[]): { readonly stay: readonly StayedMap[]; readonly gone: readonly WholeMap[] } {
    const data = this.ports.data()
    const leaving = changes.flatMap(({ before, after }) => (before && !after ? [before] : []))
    if (!data || leaving.length === 0) return { stay: [], gone: [] }
    const maps = this.ports.gameMaps()
    const now = leaving.flatMap(({ data: { id } }) => maps.whole(id) ?? [])
    const { go, stay } = mapsParting(leaving, data, this.ports.maps())
    // Nobody deleted them, so they are not kept for later.
    for (const id of go) maps.removeMap(id, { isUndo: true })
    return { stay, gone: now.filter(({ data: { id } }) => go.includes(id)) }
  }

  private takeRecords<T>(which: 'undo' | 'redo', step: StepOnMaps, go: () => T): T | null {
    const { data, maps, put } = this.ports
    const records = which === 'redo' ? step.records : step.records.map(turned)
    const changes = which === 'redo' ? step.maps : step.maps.map(mapTurned)
    return this.together(() => {
      // Before the maps: nobody can stand there who is not in the Library.
      const come = records.filter((one) => !one.before && !entryNow(data(), one))
      const there = new Set(data()?.maps.map(({ id }) => id))
      const isBrought = this.bringMaps(changes, () => {
        for (const record of come) put(record)
      })
      if (!isBrought) return null
      const answer = go()
      if (!answer) {
        this.takeMaps(changes.filter(({ id }) => !there.has(id)).map(mapTurned))
        for (const record of come.toReversed()) put(turned(record))
        return answer
      }
      for (const record of changesLeft(records, data())) put(record)
      const { stay, gone } = this.takeMaps(changes)
      // They come again as they went, at their place in the list and in the World.
      step.maps = step.maps.map((one) => {
        const whole = gone.find(({ reference }) => reference.id === one.id)
        return whole ? { ...one, ...(one.after ? { after: whole } : { before: whole }) } : one
      })
      const now = data()
      const parting =
        now &&
        partingOf(
          records.filter(({ after }) => !after),
          now,
          maps(),
          new Set(stay.map(({ entry }) => entry.id)),
        )
      for (const record of parting?.go.toReversed() ?? []) put(record)
      step.stayed = [...stay, ...(parting?.stay ?? [])]
      return answer
    })
  }

  /**
   * The newest name of an entry can be undone on the map where it was given. A step of another map that goes back
   * from the name before would leave half of the game with one name and half with the other, so there is none any more.
   */
  private keepNaming(id: string, step: StepOnMaps): void {
    const older = this.namings.get(id) ?? []
    const isBelow = ({ mapId }: StepOnMaps) => step.first !== undefined && mapId === step.mapId
    for (const one of older)
      if (!isBelow(one)) for (const command of one.commands) this.ports.histories()?.drop(command)
    this.namings.set(id, [...older.filter(isBelow), step])
  }

  /** Another game is open. */
  clear(): void {
    this.namings.clear()
  }
}
