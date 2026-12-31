import { parseSlot, type Seat } from '@pixelrpg/engine'
import type { BrokenRun, KeptFriend, KeptRun, RunKeeping } from '@pixelrpg/home-line'

import { scopedLogger } from './collab-log.ts'
import { SerialQueue } from './serial-queue.ts'

const log = scopedLogger('run-keeper')

/** So often it is written down that the run is still there: from this it is known since when the others wait. */
const ALIVE_MS = 10_000
/** So long somebody may still want to go on. */
export const DAY_MS = 24 * 60 * 60 * 1000

/** Where runs are kept: a few texts for each. What is written is there whole, or as it was before. */
export interface RunFiles {
  ids(): Promise<readonly string[]>
  read(id: string, name: string): Promise<string | null>
  write(id: string, name: string, text: string): Promise<void>
  remove(id: string): Promise<void>
}

/** Tells a run that is on from one that broke off. A name is free again as soon as the app that has it is gone, however it went. */
export interface RunNames {
  /** `false`: another one has it, or there is nobody to ask. */
  claim(id: string): Promise<boolean>
  release(id: string): Promise<void>
  /** Also `true` when that cannot be found out. */
  isTaken(id: string): Promise<boolean>
}

type Seen = KeptRun & Pick<BrokenRun, 'company'>

interface Current {
  readonly id: string
  look: () => Seen | null
  /** Not before the name is ours. */
  isOurs: boolean
  timer: ReturnType<typeof setInterval> | null
}

const RUN = 'run.json'
const SAVE = 'save.json'

/**
 * Keeps the run that others play along in on the disk, apart from the player's
 * saves, for as long as it is on or somebody waits for the next one: its last
 * save, and who is in. If the app goes away without being asked to, the run can
 * go on from there. One that ends in the ordinary way leaves nothing.
 *
 * Whoever has a ticket has the seat, so none of this may be shown or logged.
 */
export class RunKeeper implements RunKeeping {
  private current: Current | null = null
  /** What the run that is on saved last. */
  private lastSave: string | null = null
  /** One that is not on the disk yet, also when the run has ended meanwhile. */
  private unwritten: string | null = null
  /** A broken run that goes on now. */
  private taken: string | null = null
  private isWriting = false
  private isLeaving = false
  private readonly queue = new SerialQueue()

  constructor(
    private readonly files: RunFiles,
    private readonly names: RunNames,
    /** Which game is in that project file, `null` = none. */
    private readonly gameAt: (path: string) => Promise<string | null>,
    private readonly newId: () => string,
    private readonly now: () => number = Date.now,
    /** Who plays at this device, where it is more than one. The door knows only those who came in. */
    private readonly whoIsHere: () => readonly Seat[] | undefined = () => undefined,
  ) {}

  /**
   * The run that is on has saved itself. `null`: another one begins, or none is on any more.
   * What is kept has its last save until there is a newer one.
   */
  saved(text: string | null): void {
    if (this.isLeaving) return
    this.lastSave = text
    if (text === null) return
    this.unwritten = text
    this.write()
  }

  /** From now on, until {@link forget}. `look` says who is in; called again it only looks anew. */
  keep(look: () => KeptRun | null): void {
    if (this.isLeaving) return
    if (this.current) {
      this.write()
      return
    }
    const id = this.taken ?? this.newId()
    const isOurs = this.taken !== null
    this.taken = null
    const seen = () => {
      const run = look()
      return run && { ...run, company: this.whoIsHere() }
    }
    const current: Current = { id, look: seen, isOurs, timer: setInterval(() => this.write(), ALIVE_MS) }
    this.current = current
    this.unwritten = this.lastSave
    void this.queue.run(async () => {
      current.isOurs ||= await this.names.claim(id)
      if (!current.isOurs) {
        log.warn('this run is not kept: nobody could tell that it is on')
        return
      }
      this.write()
      // The new one is there before the old one goes.
      void this.queue.run(() => this.dropOthersOf(look()?.gamePath)).catch(() => undefined)
    })
  }

  /** The run is over. Resolves when nothing is left of it. */
  forget(): Promise<void> {
    if (this.isLeaving) return Promise.resolve()
    const { current } = this
    this.current = null
    if (current?.timer) clearInterval(current.timer)
    return this.queue.run(async () => {
      if (!current?.isOurs) return
      await this.files.remove(current.id).catch((error: unknown) => log.warn('a run is still on the disk', error))
      await this.names.release(current.id)
    })
  }

  /**
   * The app has to go now, and the next one is to find the run. From here on nothing changes
   * what is kept, whatever is taken down on the way out. Resolves when it is on the disk.
   */
  breakOff(): Promise<void> {
    const { current } = this
    const now = current?.look() ?? null
    if (current?.timer) clearInterval(current.timer)
    if (current) current.look = () => now
    this.write()
    this.isLeaving = true
    return this.queue.run(async () => undefined)
  }

  /** The run that broke off last and can go on, if there is one. */
  async find(): Promise<BrokenRun | null> {
    let last: BrokenRun | null = null
    for (const run of await this.broken()) {
      if (last && last.aliveAt >= run.aliveAt) continue
      if ((await this.gameAt(run.gamePath)) === run.projectId) last = run
    }
    return last
  }

  /** Nothing of a run stays for longer than a day, whether anybody was asked or not. */
  async tidy(): Promise<void> {
    await this.broken()
  }

  /** `run` goes on: what {@link keep} is told next is that one. `false`: it goes on somewhere else already. */
  async take({ id }: BrokenRun): Promise<boolean> {
    if (!(await this.names.claim(id))) return false
    this.taken = id
    return true
  }

  /** It did not go on after all, and can be asked for another time. */
  async giveBack(): Promise<void> {
    const { taken } = this
    this.taken = null
    if (taken !== null) await this.names.release(taken)
  }

  /** All that broke off and may still go on. The rest is deleted. */
  private async broken(): Promise<BrokenRun[]> {
    const runs: BrokenRun[] = []
    for (const id of await this.files.ids()) {
      if (id === this.taken || id === this.current?.id || (await this.names.isTaken(id))) continue
      const run = await this.read(id)
      if (run && Math.abs(this.now() - run.aliveAt) < DAY_MS) runs.push(run)
      else await this.files.remove(id)
    }
    return runs
  }

  private async read(id: string): Promise<BrokenRun | null> {
    try {
      const run = runIn(JSON.parse((await this.files.read(id, RUN)) ?? 'null'))
      const save = run && parseSlot(await this.files.read(id, SAVE), run.projectId)
      return run && save && 'file' in save ? { ...run, id, save: save.file } : null
    } catch {
      // What the text says is not for the log.
      log.warn('a run that broke off cannot be read')
      return null
    }
  }

  /** There is one question for a game, and it is about the last run. */
  private async dropOthersOf(gamePath?: string): Promise<void> {
    for (const run of await this.broken()) if (run.gamePath === gamePath) await this.files.remove(run.id)
  }

  /** What is new, one after the other. More that comes meanwhile is written together. */
  private write(): void {
    if (this.isWriting || !this.current) return
    this.isWriting = true
    void this.queue
      .run(async () => {
        this.isWriting = false
        const { current } = this
        if (!current?.isOurs) return
        const text = this.unwritten
        this.unwritten = null
        if (text !== null) await this.files.write(current.id, SAVE, text)
        const run = current.look()
        if (run) await this.files.write(current.id, RUN, JSON.stringify({ ...run, aliveAt: this.now() }))
      })
      .catch((error: unknown) => log.warn('a run could not be written down', error))
  }
}

function runIn(value: unknown): Omit<BrokenRun, 'id' | 'save'> | null {
  const { gamePath, projectId, gameName, code, friends, isBuilding, aliveAt, company } = (value ?? {}) as Record<
    string,
    unknown
  >
  if (![gamePath, projectId, gameName, code].every((text) => typeof text === 'string' && text !== '')) return null
  if (!Array.isArray(friends) || !friends.every(isFriend) || !Number.isFinite(aliveAt)) return null
  const run = {
    ...{ gamePath, projectId, gameName, code, friends, isBuilding: isBuilding === true, aliveAt },
    // Without it the run goes on all the same, and the others sit down by hand.
    ...(Array.isArray(company) && company.every(isSeatHere) && { company }),
  }
  return run as Omit<BrokenRun, 'id' | 'save'>
}

function isSeatHere(value: unknown): value is Seat {
  const { playerId, source } = (value ?? {}) as { playerId?: unknown; source?: Record<string, unknown> }
  if (typeof playerId !== 'string') return false
  if (source?.kind === 'keyboard') return ['whole', 'left', 'right'].includes(source.part as string)
  return source?.kind === 'touch' || (source?.kind === 'gamepad' && Number.isSafeInteger(source.place))
}

function isFriend(value: unknown): value is KeptFriend {
  const { seat, ticket, name, playerId } = (value ?? {}) as Record<string, unknown>
  const isTextOrNull = (one: unknown) => one === null || typeof one === 'string'
  return Number.isSafeInteger(seat) && typeof ticket === 'string' && isTextOrNull(name) && isTextOrNull(playerId)
}
