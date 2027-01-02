import type { LineMessage } from '../sync/device-line.ts'
import { base64ToBytes, bytesToBase64 } from '../utils/base64.ts'
import { fileMark } from './marks.ts'
import { countIn, nameIn, type Raw, rawOf } from './read.ts'

/*
 * The files of sounds that are new in a run. They would hold up everything that is said behind
 * them, so they go in small pieces, some of them each time a guest asks: what the leader says of
 * the run finds its place between two of them. Whoever comes later asks for the same.
 */

/** Guest: that file from there on, {@link ASKED_BYTES} of it, please. */
export const FILE_WANT_KIND = 'play/file-want'
/** Leader: here is some of it. `size` 0 = that file cannot be had. */
export const FILE_PIECE_KIND = 'play/file-piece'

/** At 2 Mbit/s the places of everybody wait 33 ms behind one at most. */
export const PIECE_BYTES = 6 * 1024
/** One piece in this time for the whole run, or 1.2 Mbit/s: a slow line has room for the run beside it. */
export const PIECE_MS = 55
/** So much comes for one wish, or a line with a long way would stand empty most of the time. */
export const ASKED_BYTES = 8 * PIECE_BYTES
/** About four minutes of music. */
export const MAX_SENT_FILE_BYTES = 4 * 1024 * 1024
/** So many files the leader keeps at hand, for guests who are at different ones. */
const MOST_AT_HAND = 3

interface FileWant {
  /** As the bank of the game names it. */
  readonly path: string
  readonly from: number
}

interface FilePiece extends FileWant {
  /** Of the whole file, like {@link mark}. */
  readonly size: number
  readonly mark: string
  /** As base64. */
  readonly data: string
}

interface SentFile {
  readonly bytes: Uint8Array
  readonly mark: string
}

export function fileWantIn(value: unknown): FileWant | null {
  const raw = rawOf(value)
  const [path, from] = [nameIn(raw?.path), countIn(raw?.from)]
  return path === null || from === null || from % ASKED_BYTES !== 0 ? null : { path, from }
}

function pieceOf({ path, from }: FileWant, file: SentFile | null): LineMessage {
  const isThere = file !== null && from < file.bytes.length
  const payload: FilePiece = {
    path,
    from,
    size: isThere ? file.bytes.length : 0,
    mark: isThere ? file.mark : '',
    data: isThere ? bytesToBase64(file.bytes.subarray(from, from + PIECE_BYTES)) : '',
  }
  return { kind: FILE_PIECE_KIND, payload }
}

type Send = (word: LineMessage) => void

export interface FileGiverHost {
  /** What is in that file; `null` when it is none of the run. */
  fileOf(path: string): Promise<Uint8Array | null>
  /** Somebody asks for one that is larger than a run sends. */
  tooLarge(): void
}

/** What somebody asked for, as far as they have not got it. */
interface Wish extends FileWant {
  /** Up to here. */
  readonly end: number
}

/** The leader's side for all guests: one piece after the other, to each in turn. */
export class FileGiver {
  /** What each of them asked for last, by what sends it to them, whose turn it is first. */
  private readonly wishes = new Map<Send, Wish>()
  /** `null` = it cannot be had. The one that was needed last is at the end. */
  private atHand = new Map<string, SentFile | null>()
  private isReading = false
  private lastMs = Number.NEGATIVE_INFINITY

  constructor(private readonly host: FileGiverHost) {}

  /** What they asked for before counts no more: they may not need it now. */
  hear(send: Send, payload: unknown): void {
    const want = fileWantIn(payload)
    if (want) this.wishes.set(send, { ...want, end: want.from + ASKED_BYTES })
  }

  /** They are gone. */
  forget(send: Send): void {
    this.wishes.delete(send)
  }

  /** The game has other sounds now, or is another one: each file is asked for anew. */
  readAnew(): void {
    // A new one, for what is being read now still comes into the old one.
    this.atHand = new Map()
  }

  tick(nowMs: number): void {
    const [next] = this.wishes
    if (!next || this.isReading || nowMs - this.lastMs < PIECE_MS) return
    const [send, wish] = next
    const { path } = wish
    const file = this.atHand.get(path)
    if (file === undefined) {
      void this.read(path)
      return
    }
    this.lastMs = nowMs
    this.wishes.delete(send)
    this.atHand.delete(path)
    // The game may have it by the next time.
    if (file) this.atHand.set(path, file)
    const from = wish.from + PIECE_BYTES
    if (file && from < Math.min(wish.end, file.bytes.length)) this.wishes.set(send, { ...wish, from })
    send(pieceOf(wish, file))
  }

  private async read(path: string): Promise<void> {
    const { atHand } = this
    this.isReading = true
    const bytes = await this.host.fileOf(path).catch(() => null)
    this.isReading = false
    const isTooLarge = bytes !== null && bytes.length > MAX_SENT_FILE_BYTES
    if (isTooLarge) this.host.tooLarge()
    atHand.set(path, bytes && !isTooLarge ? { bytes, mark: fileMark(bytes) } : null)
    const [oldest] = atHand.keys()
    if (atHand.size > MOST_AT_HAND) atHand.delete(oldest)
  }
}

interface Unfinished {
  readonly path: string
  /** What the first piece said of the whole file. */
  whole: SentFile | null
  have: number
}

/** The guest's side: brings one file after the other, and keeps never more than one that is not whole. */
export class FileTaker {
  private waiting: readonly string[] = []
  private now: Unfinished | null = null
  private isAsked = false

  /** These are missing here. What is not among them any more is forgotten, half a file as well. */
  need(paths: readonly string[]): void {
    if (this.now && !paths.includes(this.now.path)) this.leaveOut()
    this.waiting = paths.filter((path) => path !== this.now?.path)
  }

  /** What to ask for now, if anything. */
  next(): LineMessage | null {
    if (this.isAsked) return null
    if (!this.now) {
      const [path, ...rest] = this.waiting
      if (path === undefined) return null
      this.waiting = rest
      this.now = { path, whole: null, have: 0 }
    }
    this.isAsked = true
    const payload: FileWant = { path: this.now.path, from: this.now.have }
    return { kind: FILE_WANT_KIND, payload }
  }

  /** The file that is whole with this piece. One nobody asked for changes nothing, and after a broken one that file is left out. */
  take(payload: unknown): { readonly path: string; readonly bytes: Uint8Array } | null {
    const { now } = this
    const raw = rawOf(payload)
    if (!now || !this.isAsked || raw?.path !== now.path || raw.from !== now.have) return null
    const whole = now.whole ?? wholeIn(raw)
    const piece = whole && pieceIn(raw, whole, now.have)
    if (!whole || !piece) {
      this.leaveOut()
      return null
    }
    now.whole = whole
    whole.bytes.set(piece, now.have)
    now.have += piece.length
    if (now.have < whole.bytes.length) {
      if (now.have % ASKED_BYTES === 0) this.isAsked = false
      return null
    }
    this.leaveOut()
    return fileMark(whole.bytes) === whole.mark ? { path: now.path, bytes: whole.bytes } : null
  }

  private leaveOut(): void {
    this.now = null
    this.isAsked = false
  }
}

/** Room for a file that is not there yet. */
function wholeIn(raw: Raw): SentFile | null {
  const [size, mark] = [countIn(raw.size) ?? 0, nameIn(raw.mark)]
  return size === 0 || size > MAX_SENT_FILE_BYTES || mark === null ? null : { bytes: new Uint8Array(size), mark }
}

/** `null` when it belongs to another file, or is not exactly as long as it has to be there. */
function pieceIn({ size, mark, data }: Raw, whole: SentFile, have: number): Uint8Array | null {
  if (size !== whole.bytes.length || mark !== whole.mark) return null
  const length = Math.min(PIECE_BYTES, size - have)
  if (typeof data !== 'string' || data.length !== Math.ceil(length / 3) * 4) return null
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return null
  const piece = base64ToBytes(data)
  return piece.length === length ? piece : null
}
