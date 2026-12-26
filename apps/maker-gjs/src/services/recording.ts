/** What is done to a recording before it is a sound: pure, on mono samples from -1 to 1. */

export const RECORDING_RATE = 44_100

/** Below this nobody was heard: the noise a quiet room makes in a microphone. */
const QUIET = 0.01
/** Silence is what stays below this part of the loudest moment. */
const SILENT_PART = 0.06
/** What a loud moment may reach. The rest is room for what an encoder adds. */
const LOUD = 0.89
/** More than this would make a whisper loud and the room around it too. */
const MAX_GAIN = 12
/** What stays in front of the first sound and behind the last, so that no letter is cut off. */
const LEAD_S = 0.02
const TAIL_S = 0.12
/** Long enough for no click where it was cut. */
const FADE_S = 0.005
const STEP_S = 0.01

export function peakOf(samples: Float32Array): number {
  let peak = 0
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
  return peak
}

export function joined(chunks: readonly Float32Array[]): Float32Array {
  const all = new Float32Array(chunks.reduce((sum, { length }) => sum + length, 0))
  let at = 0
  for (const chunk of chunks) {
    all.set(chunk, at)
    at += chunk.length
  }
  return all
}

/** How far a level bar goes for `peak`, 0 to 1. In steps an ear hears: speaking softly is already a third of it. */
export function levelOf(peak: number): number {
  if (peak <= QUIET / 2) return 0
  return Math.min(1, Math.max(0, 1 + (20 * Math.log10(peak)) / 46))
}

export const isHeard = (peak: number): boolean => peak >= QUIET

/**
 * A recording as a sound: without the silence at both ends, and as loud as the
 * others. `null` when there is nothing to hear in it.
 */
export function finishedRecording(samples: Float32Array, rate = RECORDING_RATE): Float32Array | null {
  const peak = peakOf(samples)
  if (!isHeard(peak)) return null
  const [from, to] = heardPart(samples, Math.max(QUIET, peak * SILENT_PART), rate)
  const out = samples.slice(from, to)
  // Only ever louder: whoever was loud stays as they were.
  const gain = Math.max(1, Math.min(MAX_GAIN, LOUD / peak))
  const fade = Math.min(out.length >> 1, Math.round(FADE_S * rate))
  for (let i = 0; i < out.length; i++) {
    const edge = Math.min(1, (i + 1) / (fade + 1), (out.length - i) / (fade + 1))
    out[i] *= gain * edge
  }
  return out
}

/** Where the first and the last moment above `limit` are, with a little around them. */
function heardPart(samples: Float32Array, limit: number, rate: number): [from: number, to: number] {
  const step = Math.max(1, Math.round(STEP_S * rate))
  const isLoud = (at: number) => peakOf(samples.subarray(at, at + step)) >= limit
  let first = 0
  while (first < samples.length && !isLoud(first)) first += step
  let last = Math.floor((samples.length - 1) / step) * step
  while (last > first && !isLoud(last)) last -= step
  return [
    Math.max(0, first - Math.round(LEAD_S * rate)),
    Math.min(samples.length, last + step + Math.round(TAIL_S * rate)),
  ]
}
