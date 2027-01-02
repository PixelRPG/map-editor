import {
  type Command,
  type EditHistories,
  type EntityDefinition,
  type GameProjectData,
  type ItemDefinition,
  type JoinedCommand,
  type RoutineDefinition,
  sameJsonValue,
  type TaskData,
} from '@pixelrpg/engine'

/** The lists of the project whose entries a step can change. */
interface Records {
  readonly entityLibrary: EntityDefinition
  readonly items: ItemDefinition
  readonly routines: RoutineDefinition
  readonly tasks: TaskData
}

const LISTS = ['entityLibrary', 'items', 'routines', 'tasks'] as const satisfies readonly (keyof Records)[]

/** An entry of the project as it was before a step and after it. */
export type ChangedRecord = {
  [K in keyof Records]: { readonly list: K; readonly before: Records[K]; readonly after: Records[K] }
}[keyof Records]

type Entries = { readonly [K in keyof Records]: readonly Records[K][] }

/** The lists as they are now. An edit puts another entry into them and leaves the old one as it is. */
const entriesOf = (data: GameProjectData | null): Entries => ({
  entityLibrary: [...(data?.entityLibrary ?? [])],
  items: [...(data?.items ?? [])],
  routines: [...(data?.routines ?? [])],
  tasks: [...(data?.tasks ?? [])],
})

function changedBetween(before: Entries, after: Entries): ChangedRecord[] {
  return LISTS.flatMap((list) => {
    const now = new Map<string, unknown>()
    for (const entry of after[list]) now.set(entry.id, entry)
    return before[list].flatMap((entry) => {
      const next = now.get(entry.id)
      return next && next !== entry ? [{ list, before: entry, after: next } as ChangedRecord] : []
    })
  })
}

/**
 * What one step did on the maps. On the open one it is a step that can be undone; what was done on closed maps belongs
 * to it. Where nothing was done on the open map, there is nothing to undo there.
 */
export class StepOnMaps {
  /** What the next command on the open map is a part of, and which map that is. */
  first: Command | undefined
  mapId: string | undefined
  records: readonly ChangedRecord[] = []
  private readonly waiting: JoinedCommand[] = []

  constructor(
    private readonly histories: () => EditHistories | undefined,
    private readonly begun: (step: Command) => void,
  ) {}

  doneOnOpen(mapId: string, command: Command): void {
    if (this.first) return
    this.first = command
    this.mapId = mapId
    for (const part of this.waiting.splice(0)) this.histories()?.join(command, part)
    this.begun(command)
  }

  doneOnClosed(part: JoinedCommand): void {
    if (this.first) this.histories()?.join(this.first, part)
    else this.waiting.push(part)
  }
}

/** What {@link OneStep} needs of the store. */
export interface OneStepPorts {
  data(): GameProjectData | null
  histories(): EditHistories | undefined
  /** Do `run`, and say what it has to say once after it. */
  sayingOnce<T>(run: () => T): T
  /** Write the project. */
  save(): void
  /** Put `after` in the place of `before`: saved, sent and said. */
  put(record: ChangedRecord): void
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
    if (this.current) return run()
    const step = new StepOnMaps(
      () => this.ports.histories(),
      (command) => {
        if (undoable) this.steps.set(command, step)
        else this.ports.histories()?.drop(command)
      },
    )
    return this.together(() => {
      const before = entriesOf(this.ports.data())
      this.current = step
      try {
        return run()
      } finally {
        this.current = null
        step.records = changedBetween(before, entriesOf(this.ports.data()))
        for (const { after } of step.records.filter(isRenamed)) this.keepNaming(after.id, step)
      }
    })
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

  /** `go` takes `command` back on the maps or does it again. Do the same with what changed in the project with it. */
  take<T>(which: 'undo' | 'redo', command: Command, go: () => T): T {
    return this.together(() => {
      const answer = go()
      for (const record of wayOf(this.recordsOf(command), which, (one) => this.now(one))) this.ports.put(record)
      return answer
    })
  }

  private now({ list, after: { id } }: ChangedRecord): ChangedRecord['after'] | null {
    const entries: readonly ChangedRecord['after'][] = this.ports.data()?.[list] ?? []
    return entries.find((entry) => entry.id === id) ?? null
  }

  /**
   * The newest name of an entry can be undone on the map where it was given. A step of another map that goes back
   * from the name before would leave half of the game with one name and half with the other, so there is none any more.
   */
  private keepNaming(id: string, step: StepOnMaps): void {
    const older = this.namings.get(id) ?? []
    const isBelow = ({ mapId }: StepOnMaps) => step.first !== undefined && mapId === step.mapId
    for (const one of older) if (one.first && !isBelow(one)) this.ports.histories()?.drop(one.first)
    this.namings.set(id, [...older.filter(isBelow), step])
  }

  /** Another game is open. */
  clear(): void {
    this.namings.clear()
  }
}

const nameOf = (entry: ChangedRecord['after'] | null): unknown => (entry && 'name' in entry ? entry.name : undefined)

const isRenamed = ({ before, after }: ChangedRecord): boolean => !sameJsonValue(nameOf(before), nameOf(after))

/**
 * The entries `records` as they go back for an undo, or forth again. None when somebody gave one of them another name
 * since: everybody speaks under that one now.
 */
function wayOf(
  records: readonly ChangedRecord[],
  which: 'undo' | 'redo',
  entryNow: (record: ChangedRecord) => ChangedRecord['after'] | null,
): readonly ChangedRecord[] {
  const turned = records.map((one) =>
    which === 'redo' ? one : ({ ...one, before: one.after, after: one.before } as ChangedRecord),
  )
  const isCalledElse = (one: ChangedRecord) => {
    const now = entryNow(one)
    return now !== null && isRenamed(one) && !sameJsonValue(nameOf(now), nameOf(one.before))
  }
  return turned.some(isCalledElse) ? [] : turned
}
