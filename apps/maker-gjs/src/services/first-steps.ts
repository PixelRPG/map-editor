import {
  type Command,
  type EntityDefinition,
  type FirstStepsMark,
  type FlagValue,
  type GameProjectData,
  type MapData,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'

import {
  definitionOn,
  FIRST_STEPS,
  type FirstStepId,
  type FirstStepsProgress,
  firstStepsMark,
  hasItemInside,
  isChest,
  isOwnFlag,
  isPaint,
  placementChange,
  saysSomethingNew,
  textsOn,
} from './first-steps.model.ts'

export interface FirstStepsContext {
  data(): GameProjectData | null | undefined
  map(mapId: string): MapData | undefined
  load(projectPath: string): FirstStepsProgress | null
  save(projectPath: string, progress: FirstStepsProgress): void
  /** A task was done just now. It may still be in the middle of a frame of the run. */
  finished(step: FirstStepId, isLast: boolean): void
}

/** The task to show: the first one not done yet. */
export interface OpenStep {
  readonly id: FirstStepId
  readonly number: number
  readonly total: number
  readonly folded: boolean
}

/**
 * Notices when a person has done one of the first tasks. It only listens, so
 * the tasks can be done in any order and nothing waits for them. Fed with what
 * happens here: what a peer or the assistant does is none of its business.
 */
export class FirstSteps {
  private path: string | null = null
  private progress: FirstStepsProgress | null = null
  /** Commands met before. One that comes again is a redo, maybe of the assistant's work. */
  private met = new WeakSet<Command>()
  /** What was set off in this run: a flag can be set by hand too, in the Game memory. */
  private setOff = new Set<string>()
  private libraryTexts: readonly string[] = []

  constructor(private readonly ctx: FirstStepsContext) {}

  /** Another project is open; `null` for none, or for one that offers this person no tasks. */
  open(projectPath: string | null): void {
    this.path = projectPath
    this.met = new WeakSet()
    this.setOff.clear()
    this.progress = null
    const mark = projectPath ? this.mark : null
    if (!projectPath || !mark) return
    this.libraryTexts = this.readLibraryTexts()
    const stored = this.ctx.load(projectPath)
    this.progress = stored ?? {
      done: [],
      signTexts: textsOn(this.thing(mark.signId)),
      chests: [],
      folded: false,
    }
    // At once: the texts are the ones to compare with only before the first edit.
    if (!stored) this.ctx.save(projectPath, this.progress)
  }

  /** The task to show, `null` when all are done or there are none. */
  get current(): OpenStep | null {
    const { progress } = this
    if (!progress || !this.mark) return null
    const index = FIRST_STEPS.findIndex((id) => !progress.done.includes(id))
    return index < 0
      ? null
      : { id: FIRST_STEPS[index], number: index + 1, total: FIRST_STEPS.length, folded: progress.folded }
  }

  /** The marked map while there is something left to do. */
  get mapId(): string | null {
    return this.current ? (this.mark?.mapId ?? null) : null
  }

  get signId(): string | null {
    return this.mark?.signId ?? null
  }

  /** The person's chest that has nothing in it yet, if one stands on the map. */
  get emptyChestId(): string | null {
    const empty = this.progress?.chests.filter((id) => {
      const thing = this.thing(id)
      return thing !== null && !hasItemInside(thing, this.ctx.data())
    })
    return empty?.at(-1) ?? null
  }

  fold(folded: boolean): void {
    if (this.progress && this.progress.folded !== folded) this.write({ ...this.progress, folded })
  }

  /** A command was done on `mapId`. `origin` names who did it if not the person. */
  commandDone(mapId: string, command: Command, origin?: string): void {
    const isNew = !this.met.has(command)
    this.met.add(command)
    if (!isNew || origin || !this.progress || mapId !== this.mark?.mapId) return
    if (isPaint(command)) this.finish('paint')
    const change = placementChange(command)
    if (!change) return
    const { before, after } = change
    const library = this.ctx.data()?.entityLibrary ?? []
    const thing = resolvePlacementDefinition(after, library)
    if (!before && isChest(thing)) {
      this.write({ ...this.progress, chests: [...this.progress.chests, after.id] })
    }
    // Against what stood there: a peer may have changed the words before.
    if (before && after.id === this.signId) {
      this.wordsChanged(textsOn(resolvePlacementDefinition(before, library)), textsOn(thing))
    }
    this.lookIntoChests([after.id])
  }

  /** The Library changed, and with it the things on the map that come from there. */
  libraryChanged(byThePerson: boolean): void {
    const before = this.libraryTexts
    this.libraryTexts = this.readLibraryTexts()
    if (!byThePerson || !this.progress || !this.mark) return
    const said = textsOn(this.thing(this.mark.signId))
    this.wordsChanged(
      before,
      this.libraryTexts.filter((text) => said.includes(text)),
    )
    this.lookIntoChests(this.progress.chests)
  }

  runStarted(): void {
    this.setOff.clear()
  }

  /** The person's hero set off a thing in a run. */
  thingSetOff(placementId: string): void {
    this.setOff.add(placementId)
    if (placementId === this.signId) this.finish('read-sign')
  }

  flagSet(flag: string, value: FlagValue, placementId?: string): void {
    if (value !== true || !placementId || !this.setOff.has(placementId)) return
    if (!this.progress?.chests.includes(placementId)) return
    const chest = this.thing(placementId)
    if (isOwnFlag(chest, flag) && hasItemInside(chest, this.ctx.data())) this.finish('open-chest')
  }

  private get mark(): FirstStepsMark | null {
    return firstStepsMark(this.ctx.data(), (mapId) => this.ctx.map(mapId))
  }

  private thing(placementId: string): EntityDefinition | null {
    const mark = this.mark
    return mark ? definitionOn(this.ctx.map(mark.mapId), placementId, this.ctx.data()?.entityLibrary ?? []) : null
  }

  /** What the Library alone makes the sign say. */
  private readLibraryTexts(): readonly string[] {
    const mark = this.mark
    const placement = mark && this.ctx.map(mark.mapId)?.objectPlacements?.find(({ id }) => id === mark.signId)
    const library = this.ctx.data()?.entityLibrary ?? []
    return placement?.defId ? textsOn(library.find(({ id }) => id === placement.defId) ?? null) : []
  }

  private wordsChanged(before: readonly string[], after: readonly string[]): void {
    if (saysSomethingNew(after, [...before, ...(this.progress?.signTexts ?? [])])) this.finish('own-text')
  }

  private lookIntoChests(placementIds: readonly string[]): void {
    const mine = placementIds.filter((id) => this.progress?.chests.includes(id))
    if (mine.some((id) => hasItemInside(this.thing(id), this.ctx.data()))) this.finish('chest')
  }

  private finish(step: FirstStepId): void {
    if (!this.progress || !this.mark || this.progress.done.includes(step)) return
    this.write({ ...this.progress, done: [...this.progress.done, step] })
    this.ctx.finished(step, this.progress.done.length === FIRST_STEPS.length)
  }

  private write(progress: FirstStepsProgress): void {
    this.progress = progress
    if (this.path) this.ctx.save(this.path, progress)
  }
}
