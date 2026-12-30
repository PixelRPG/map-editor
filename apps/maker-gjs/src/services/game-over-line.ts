import {
  base64ToBytes,
  bytesToBase64,
  type DeviceLine,
  fileProblem,
  type GameProjectResource,
  MAX_ALL_FILES_BYTES,
} from '@pixelrpg/engine'

import {
  type GamePack,
  isMark,
  type LaterFile,
  markOf,
  type NamedFile,
  packGame,
  type UnpackedGame,
  unpackGame,
} from './game-pack.ts'
import { filesOf, readerOf } from './project-files.ts'

/*
 * How a game gets to somebody who plays along: on the same line as the run,
 * and only once the host has let them in. The guest asks for everything, a
 * little at a time, so nothing piles up at the host, a slow line stays free
 * for the run, and whoever has the game from last time asks for none of it.
 */

/** Guest: which game is it? */
const ASK_KIND = 'game/ask'
/** Host: this one. Said again when the game has changed. */
const OFFER_KIND = 'game/offer'
/** Guest: the next piece of it, please. */
const WANT_KIND = 'game/want'
/** Host: a slice. An empty one: that cannot be had. */
const PART_KIND = 'game/part'

/** As base64 it is as long as any slice on the line. */
const SLICE_BYTES = 12 * 1024
/** At 2 Mbit/s a word of the run waits a quarter of a second behind them at most. */
const SLICES_AT_ONCE = 4
/** The guest's end takes 1 MiB in a second and three at once (`PLAY_LIMITS`). The rest is for the run. */
const CHARACTERS_PER_MS = 512
const CHARACTERS_AT_ONCE = 2 * 1024 * 1024

type GameLine = Pick<DeviceLine, 'send' | 'events' | 'isOpen'>

/** `item` 0 is the game, 1 the first of its later files. `offer`: which of the offers it belongs to. */
interface Want {
  readonly offer: number
  readonly item: number
  readonly from: number
}

const countIn = (value: unknown): number => (Number.isSafeInteger(value) && (value as number) >= 0 ? Number(value) : -1)

function wantIn(payload: unknown): Want | null {
  const raw = (payload ?? {}) as Record<string, unknown>
  const want = { offer: countIn(raw.offer), item: countIn(raw.item), from: countIn(raw.from) }
  return Object.values(want).includes(-1) ? null : want
}

export interface GameSource {
  /** The game as it is now. */
  pack(): Promise<GamePack>
  /** What is in one of its later files, `null` when it is gone. */
  read(file: NamedFile): Uint8Array | null
}

/** The open game of this app, from its folder. */
export function sourceOf(resource: GameProjectResource): GameSource {
  const read = readerOf(resource)
  return {
    pack: () => packGame(resource, filesOf(resource), read),
    read: ({ path, kind }) => read(path, kind),
  }
}

/** The host's side, for all guests. */
export class GameGiver {
  private readonly lines = new Map<GameLine, { isAsking: boolean }>()
  private offers = 0
  private pack: Promise<GamePack> | null = null
  private isResting = false

  constructor(private readonly source: GameSource) {}

  /** Give the game to whoever is at the other end. Only for a line that was let in. */
  give(line: GameLine): void {
    const guest = { isAsking: false }
    this.lines.set(line, guest)
    let last: { mark: string; bytes: Uint8Array } | null = null
    const contentOf = (pack: GamePack, item: number): Uint8Array | null => {
      if (item === 0) return pack.bytes
      const file = pack.files[item - 1]
      if (!file) return null
      // It is asked for in many pieces.
      if (last?.mark !== file.mark) {
        const bytes = this.source.read(file)
        last = bytes ? { mark: file.mark, bytes } : null
      }
      return last?.bytes ?? null
    }
    line.events.on('message', ({ kind, payload }) => {
      if (kind === ASK_KIND) {
        guest.isAsking = true
        void this.offer(line)
        return
      }
      const want = kind === WANT_KIND ? wantIn(payload) : null
      const { pack: given } = this
      if (!want || !given) return
      void given.then((pack) => {
        if (given === this.pack && want.offer === this.offers) sendSlices(line, want, contentOf(pack, want.item))
      })
    })
    line.events.on('ended', () => this.lines.delete(line))
  }

  /** The game is being worked on, and nobody gets anything of it before {@link renew}. */
  rest(): void {
    this.isResting = true
    this.pack = null
  }

  /** The game may be another one by now: those who are here hear of it. */
  renew(): void {
    this.isResting = false
    this.pack = null
    for (const [line, { isAsking }] of this.lines) if (isAsking) void this.offer(line)
  }

  private async offer(line: GameLine): Promise<void> {
    if (this.isResting) return
    if (!this.pack) {
      this.offers++
      this.pack = this.source.pack()
    }
    const [asked, offer] = [this.pack, this.offers]
    try {
      const { mark, bytes } = await asked
      if (asked === this.pack) line.send({ kind: OFFER_KIND, payload: { offer, mark, size: bytes.length } })
    } catch (error) {
      console.warn('[game-over-line] the game cannot be given away:', error)
      if (this.pack !== asked && this.pack !== null) return
      // A later one may work.
      this.pack = null
      if (!this.isResting) line.send({ kind: OFFER_KIND, payload: { offer } })
    }
  }
}

function sendSlices(line: GameLine, { from, ...of }: Want, bytes: Uint8Array | null): void {
  if (!bytes || from >= bytes.length) {
    line.send({ kind: PART_KIND, payload: { ...of, from, data: '' } })
    return
  }
  const end = Math.min(bytes.length, from + SLICES_AT_ONCE * SLICE_BYTES)
  for (let at = from; at < end; at += SLICE_BYTES) {
    const data = bytesToBase64(bytes.subarray(at, Math.min(end, at + SLICE_BYTES)))
    line.send({ kind: PART_KIND, payload: { ...of, from: at, data } })
  }
}

/** Where a guest keeps the games of others. */
export interface GameStore {
  /** The project file of exactly this game, when it is here from an earlier time. */
  find(mark: string): string | null
  /** Resolves with the project file. */
  place(mark: string, game: UnpackedGame): Promise<string>
  /** The later files that are not here yet, with their place in the list. */
  missing(mark: string): ReadonlyArray<NamedFile & { readonly at: number }>
  add(mark: string, file: LaterFile, bytes: Uint8Array): boolean
}

export interface GameArrival {
  /** How much of the game is here, 0 to 1. Never said of one that is here already. */
  onProgress?: (share: number) => void
  /** It can be opened. */
  onReady: (projectFile: string) => void
  /** Its later files are here, or cannot be had. Never said when none was missing. */
  onFiles?: (files: { arrived: readonly string[]; leftOut: readonly string[] }) => void
  /** It cannot be had, or not be used. The line stays open: another one may come. */
  onFailed: (error: unknown) => void
}

interface Fetching extends Want {
  readonly size: number
  readonly bytes: Uint8Array
  have: number
  readonly onProgress?: (share: number) => void
  readonly settle: (bytes: Uint8Array | null) => void
}

/** The guest's side of one line. */
export class GameTaker {
  private offer = -1
  private fetching: Fetching | null = null
  private isOver = false
  private isResting = false
  /** Characters that may still be asked for, as of `at`. */
  private allowed = CHARACTERS_AT_ONCE
  private at: number

  constructor(
    private readonly line: GameLine,
    private readonly store: GameStore,
    private readonly on: GameArrival,
    private readonly now: () => number = Date.now,
  ) {
    this.at = now()
    line.events.on('message', ({ kind, payload }) => {
      if (kind === OFFER_KIND) this.offered(payload)
      else if (kind === PART_KIND) this.take(payload)
    })
    line.events.on('ended', () => this.stop())
    this.ask()
  }

  /** Which game is it? */
  ask(): void {
    this.line.send({ kind: ASK_KIND })
  }

  /** What was offered so far is played no more: nothing comes of it, whatever is under way. The next offer counts again. */
  rest(): void {
    this.isResting = true
    this.dropFetching()
  }

  /** Nothing more is asked for, and nothing more is said. */
  stop(): void {
    this.isOver = true
    this.dropFetching()
  }

  private dropFetching(): void {
    const { fetching } = this
    this.fetching = null
    fetching?.settle(null)
  }

  private offered(payload: unknown): void {
    const { offer, mark, size } = (payload ?? {}) as Record<string, unknown>
    if (this.isOver || countIn(offer) <= this.offer) return
    this.offer = countIn(offer)
    this.isResting = false
    // What is on its way belongs to a game that is no longer played, and takes up memory.
    this.dropFetching()
    const current = this.offer
    if (!isMark(mark) || countIn(size) < 1 || countIn(size) > MAX_ALL_FILES_BYTES) {
      this.on.onFailed(new Error('the host has no game to give'))
      return
    }
    void this.bring(current, mark, countIn(size)).catch((error: unknown) => {
      if (this.isCurrent(current)) this.on.onFailed(error)
    })
  }

  private isCurrent(offer: number): boolean {
    return !this.isOver && !this.isResting && offer === this.offer
  }

  private async bring(offer: number, mark: string, size: number): Promise<void> {
    const path = this.store.find(mark) ?? (await this.bringGame(offer, mark, size))
    if (path === null || !this.isCurrent(offer)) return
    this.on.onReady(path)
    await this.bringFiles(offer, mark)
  }

  /** `null` when another one was offered meanwhile. */
  private async bringGame(offer: number, mark: string, size: number): Promise<string | null> {
    const bytes = await this.fetch({ offer, item: 0, from: 0 }, size, this.on.onProgress)
    if (!this.isCurrent(offer)) return null
    if (!bytes) throw new Error('the game did not come whole')
    return this.store.place(mark, unpackGame(bytes, mark))
  }

  private async bringFiles(offer: number, mark: string): Promise<void> {
    const missing = this.store.missing(mark)
    const [arrived, leftOut]: [string[], string[]] = [[], []]
    for (const file of missing) {
      const bytes = await this.fetch({ offer, item: file.at + 1, from: 0 }, file.size)
      if (!this.isCurrent(offer)) return
      const isGood = bytes && markOf(bytes) === file.mark && !fileProblem(file.path, file.kind, bytes)
      const list = isGood && this.store.add(mark, file, bytes) ? arrived : leftOut
      list.push(file.path)
    }
    if (missing.length > 0) this.on.onFiles?.({ arrived, leftOut })
  }

  /** `null` when it cannot be had. One at a time. */
  private fetch(want: Want, size: number, onProgress?: (share: number) => void): Promise<Uint8Array | null> {
    if (this.isOver || this.isResting) return Promise.resolve(null)
    if (size === 0) return Promise.resolve(new Uint8Array())
    return new Promise((settle) => {
      this.fetching = { ...want, size, bytes: new Uint8Array(size), have: 0, onProgress, settle }
      onProgress?.(0)
      this.askOn()
    })
  }

  /** Not faster than our own end of the line takes it. */
  private askOn(): void {
    const { fetching } = this
    if (!fetching) return
    const now = this.now()
    this.allowed = Math.min(CHARACTERS_AT_ONCE, this.allowed + Math.max(0, now - this.at) * CHARACTERS_PER_MS)
    this.at = now
    const next = (SLICES_AT_ONCE * SLICE_BYTES * 4) / 3
    if (this.allowed < next) {
      setTimeout(() => this.fetching === fetching && this.askOn(), Math.ceil((next - this.allowed) / CHARACTERS_PER_MS))
      return
    }
    this.allowed -= next
    const { offer, item, have } = fetching
    this.line.send({ kind: WANT_KIND, payload: { offer, item, from: have } })
  }

  private take(payload: unknown): void {
    const { fetching } = this
    const { offer, item, from } = wantIn(payload) ?? {}
    if (!fetching || offer !== fetching.offer || item !== fetching.item || from !== fetching.have) return
    const part = sliceIn((payload as { data?: unknown }).data)
    if (!part || fetching.have + part.length > fetching.size) {
      this.dropFetching()
      return
    }
    fetching.bytes.set(part, fetching.have)
    fetching.have += part.length
    fetching.onProgress?.(fetching.have / fetching.size)
    if (fetching.have === fetching.size) {
      this.fetching = null
      fetching.settle(fetching.bytes)
    } else if (fetching.have % (SLICES_AT_ONCE * SLICE_BYTES) === 0) this.askOn()
  }
}

/** `null` for an empty one as well: that is how the host says that there is none. */
function sliceIn(data: unknown): Uint8Array | null {
  if (typeof data !== 'string' || data === '' || data.length > (SLICE_BYTES * 4) / 3) return null
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return null
  try {
    return base64ToBytes(data)
  } catch {
    return null
  }
}
