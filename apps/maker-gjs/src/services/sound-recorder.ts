import { isHeard, joined, levelOf, peakOf, RECORDING_RATE } from './recording.ts'

/** Mono samples from a microphone, or from what stands in for one. */
export interface SampleSource {
  /** No microphone could be opened. */
  readonly synthetic: boolean
  /** The next samples, `null` at the end or after {@link stop}. Opens the microphone the first time. */
  readSamples(): Promise<Float32Array | null>
  /** Close it. Again is no harm. */
  stop(): void
}

/** Why there is no recording. */
export type RecordingProblem = 'no-microphone' | 'nothing-heard'

export interface RecorderEvents {
  /** For each piece that came: how loud, whether somebody was heard so far, and the time since the start. */
  onLevel(level: number, isHeard: boolean, seconds: number): void
  /** It ended: by {@link SoundRecorder.stop}, at the limit, or because nothing came. */
  onDone(samples: Float32Array | RecordingProblem): void
}

/** How long a microphone may take until its first sample. One that is not there never says so. */
const FIRST_SAMPLE_MS = 3000
/**
 * Where there is none, the sound system often hands out samples that are all
 * exactly zero. A microphone has some noise, unless a filter takes it away
 * until somebody speaks: so it has this long, or this much when somebody ended it.
 */
const NOTHING_AT_ALL_S = 5
const NOTHING_WHEN_STOPPED_S = 1

/**
 * Holds the microphone open from {@link start} to the first of: {@link stop},
 * the limit, {@link cancel}. Nothing is kept anywhere but in the one array that
 * `onDone` gets.
 */
export class SoundRecorder {
  private _source: SampleSource | null = null
  /** The person ended it, so a recording without a sample was only a quick one. */
  private _isStopped = false

  constructor(
    private readonly _open: () => SampleSource,
    private readonly _limitSeconds: number,
    private readonly _events: RecorderEvents,
  ) {}

  get isOpen(): boolean {
    return this._source !== null
  }

  start(): void {
    if (this._source) return
    let source: SampleSource
    try {
      source = this._open()
    } catch (error) {
      console.warn('[SoundRecorder] No microphone:', error)
      this._events.onDone('no-microphone')
      return
    }
    if (source.synthetic) {
      source.stop()
      this._events.onDone('no-microphone')
      return
    }
    this._source = source
    this._isStopped = false
    void this._listen(source)
  }

  /** End the recording and hand it over. */
  stop(): void {
    this._isStopped = true
    this._source?.stop()
  }

  /** Close the microphone and forget what came. */
  cancel(): void {
    const source = this._source
    this._source = null
    source?.stop()
  }

  private async _listen(source: SampleSource): Promise<void> {
    const most = this._limitSeconds * RECORDING_RATE
    const chunks: Float32Array[] = []
    let count = 0
    let peak = 0
    const waiting = setTimeout(() => source.stop(), FIRST_SAMPLE_MS)
    try {
      while (count < most) {
        const chunk = await source.readSamples()
        if (this._source !== source || !chunk) break
        clearTimeout(waiting)
        chunks.push(chunk.length > most - count ? chunk.slice(0, most - count) : chunk)
        count = Math.min(most, count + chunk.length)
        const loud = peakOf(chunk)
        peak = Math.max(peak, loud)
        if (peak === 0 && count >= NOTHING_AT_ALL_S * RECORDING_RATE) break
        this._events.onLevel(levelOf(loud), isHeard(peak), count / RECORDING_RATE)
      }
    } catch (error) {
      console.warn('[SoundRecorder] The microphone stopped:', error)
    } finally {
      clearTimeout(waiting)
      source.stop()
    }
    if (this._source !== source) return
    this._source = null
    if (peak > 0) return this._events.onDone(joined(chunks))
    const wasShort = this._isStopped && count < NOTHING_WHEN_STOPPED_S * RECORDING_RATE
    this._events.onDone(wasShort ? 'nothing-heard' : 'no-microphone')
  }
}
