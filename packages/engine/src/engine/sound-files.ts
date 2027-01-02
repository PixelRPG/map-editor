import { FILE_PIECE_KIND, FILE_WANT_KIND, FileGiver, FileTaker } from '../play-line/file-pieces.ts'
import type { PlayLine } from '../play-line/long-messages.ts'
import type { LineMessage } from '../sync/device-line.ts'
import type { RunSounds } from './run-sounds.ts'

export interface SoundFilesHost {
  sounds(): RunSounds
  /** A sound is larger than a run sends. */
  tooLarge(): void
}

/** Brings the files of sounds that are new in a run to everybody who plays along, beside all that is said of it. */
export class SoundFiles {
  private readonly giver: FileGiver
  /** `RunSounds.changes` as the files at hand were read. */
  private read = -1
  private taking: { readonly taker: FileTaker; readonly line: PlayLine; stop(): void; seen: number } | null = null

  constructor(private readonly host: SoundFilesHost) {
    this.giver = new FileGiver({
      fileOf: (path) => host.sounds().fileOf(path),
      tooLarge: () => host.tooLarge(),
    })
  }

  /** Whoever is at the other end may ask for them. Returns what ends it. */
  give(line: PlayLine): () => void {
    const send = (word: LineMessage) => line.send(word)
    const stops = [
      line.events.on('message', ({ kind, payload }) => {
        if (kind === FILE_WANT_KIND) this.giver.hear(send, payload)
      }),
      line.events.on('ended', () => end()),
    ]
    const end = () => {
      this.giver.forget(send)
      for (const stop of stops) stop.close()
    }
    return end
  }

  /** Whoever is at the other end leads the run, and has what is missing here. Half a file of an earlier line is forgotten. */
  takeFrom(line: PlayLine): void {
    this.stopTaking()
    const taker = new FileTaker()
    const hearing = line.events.on('message', ({ kind, payload }) => {
      const file = kind === FILE_PIECE_KIND ? taker.take(payload) : null
      if (file) void this.host.sounds().bring(file.path, file.bytes)
    })
    this.taking = { taker, line, stop: () => hearing.close(), seen: -1 }
  }

  stopTaking(): void {
    this.taking?.stop()
    this.taking = null
  }

  /** After each frame. */
  tick(nowMs: number): void {
    const sounds = this.host.sounds()
    if (this.read !== sounds.changes) this.giver.readAnew()
    this.read = sounds.changes
    this.giver.tick(nowMs)
    const { taking } = this
    if (!taking) return
    if (taking.seen !== sounds.changes) {
      taking.seen = sounds.changes
      taking.taker.need(sounds.missing())
    }
    const want = taking.taker.next()
    if (want) taking.line.send(want)
  }
}
