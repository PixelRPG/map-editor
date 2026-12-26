import type { SoundKind } from '@pixelrpg/engine'

import { checkSoundFile, type LookAtFile, type SoundFileProblem } from './sound-file-check.ts'
import type { SampleSource } from './sound-recorder.ts'

/** How long somebody can record: a noise, and a tune to hum. */
export const RECORDING_LIMIT_S: Readonly<Record<SoundKind, number>> = { sfx: 10, music: 60 }

/** What GStreamer does, see `sound-files.gst.ts`. */
export interface SoundTools {
  openMicrophone(): SampleSource
  /** Whether {@link asMp3} can do anything here. */
  canMakeFiles(): boolean
  asMp3(samples: Float32Array): Promise<Uint8Array | null>
  lookAt(path: string): LookAtFile
}

/** What a recording is asked for with. */
export interface RecordingRequest<Parent> {
  readonly kind: SoundKind
  readonly limitSeconds: number
  readonly parent: Parent
  readonly tools: SoundTools
  /** The name the field is filled with. */
  readonly name: string
}

/** A finished recording somebody took. */
export interface Recording {
  readonly name: string
  readonly file: Uint8Array
}

/** The open recording window. */
export interface OpenRecording {
  /** Settles when it is closed: with what was taken, `'file'` for the other way, or `null`. */
  readonly taken: Promise<Recording | 'file' | null>
  /** Let go of the microphone and forget what it heard; the window stays. */
  stopListening(): void
}

export interface SoundMakerPorts<Parent> {
  tools(): Promise<SoundTools>
  present(request: RecordingRequest<Parent>): OpenRecording
  chooseFile(parent: Parent, onChosen: (path: string) => void): void
  /** A free name for the next recording. */
  nextName(kind: SoundKind): string
  /** Put a sound into the project; `own` is the name of a recording, which needs no line in the credits. */
  add(kind: SoundKind, fileName: string, bytes: Uint8Array, own?: string): string | null
  report(problem: SoundFileProblem, fileName: string): void
}

/**
 * The two ways to a sound of one's own, a recording and a file, for every
 * picker. One per window, because a computer has one microphone:
 * {@link stopListening} is what the window calls when somebody goes elsewhere.
 */
export class SoundMaker<Parent> {
  private _open: OpenRecording | null = null

  constructor(private readonly _ports: SoundMakerPorts<Parent>) {}

  /** The microphone is closed after this, whoever opened it. */
  stopListening(): void {
    this._open?.stopListening()
  }

  async record(kind: SoundKind, parent: Parent): Promise<string | null> {
    const tools = await this._ports.tools()
    if (this._open) return null
    const name = this._ports.nextName(kind)
    const open = this._ports.present({ kind, limitSeconds: RECORDING_LIMIT_S[kind], parent, tools, name })
    this._open = open
    const taken = await open.taken
    this._open = null
    if (taken === 'file') return this._askForFile(kind, parent)
    return taken && this._ports.add(kind, 'recording.mp3', taken.file, taken.name)
  }

  async addFile(kind: SoundKind, path: string): Promise<string | null> {
    const fileName = path.slice(path.lastIndexOf('/') + 1)
    const tools = await this._ports.tools()
    const file = await checkSoundFile(fileName, kind, tools.lookAt(path)).catch((error: unknown) => {
      console.warn('[SoundMaker] The file could not be read:', error)
      return 'no-sound' as const
    })
    if (file instanceof Uint8Array) return this._ports.add(kind, fileName, file)
    this._ports.report(file, fileName)
    return null
  }

  /** Never settles when the person leaves the file dialog: then there is nothing to pick. */
  private _askForFile(kind: SoundKind, parent: Parent): Promise<string | null> {
    return new Promise((resolve) => {
      this._ports.chooseFile(parent, (path) => void this.addFile(kind, path).then(resolve))
    })
  }
}
