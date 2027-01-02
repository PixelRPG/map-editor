/*
 * How long a sound is, read from its file without decoding it. A noise is unpacked whole into the memory
 * before it is heard, and a small file can hold hours of silence.
 */

/** A noise begins the moment something happens and is held in memory whole, so a song is none. */
export const MOST_NOISE_SECONDS = 30
/** Every program counts the silence at both ends differently, and nobody shall lose a noise of just 30 seconds by that. */
const READ_APART_SECONDS = 0.5

/** Nobody has more loudspeakers, and each takes as much memory as the whole sound. */
const MOST_CHANNELS = 8
/** With more samples in a second than anybody records, hours would pass for a moment. */
const MOST_RATE = 192_000
/** How far what a file says of its length may be from the most its pieces can hold. Honest ones stay below 8. */
const MOST_APART = 10

interface Length {
  /** As the file says it. */
  readonly seconds: number
  /** The most that can come out of it, whatever it says. Counted only when it is asked for. */
  atMost(): number
}

const textAt = (bytes: Uint8Array, at: number, text: string): boolean =>
  [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0))

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

interface Sound {
  readonly rate: number
  readonly channels: number
}

function lengthOf({ rate, channels }: Sound, samples: number, atMost = () => samples): Length | null {
  if (rate <= 0 || rate > MOST_RATE || channels < 1 || channels > MOST_CHANNELS) return null
  return { seconds: samples / rate, atMost: () => atMost() / rate }
}

// ───────────────────────────────────────────────── WAV

const PCM = 1
const FLOAT = 3
const EXTENSIBLE = 0xfffe

function wavLength(bytes: Uint8Array): Length | null {
  const view = viewOf(bytes)
  let format: (Sound & { readonly frame: number }) | null = null
  for (let at = 12; at + 8 <= bytes.length; ) {
    const size = view.getUint32(at + 4, true)
    if (textAt(bytes, at, 'fmt ') && at + 24 <= bytes.length) {
      const channels = view.getUint16(at + 10, true)
      if (![PCM, FLOAT, EXTENSIBLE].includes(view.getUint16(at + 8, true))) return null
      format = { channels, rate: view.getUint32(at + 12, true), frame: (channels * view.getUint16(at + 22, true)) / 8 }
    }
    if (textAt(bytes, at, 'data')) {
      if (!format || format.frame <= 0) return null
      // One that was written while it was recorded may say too much.
      return lengthOf(format, Math.min(size, bytes.length - at - 8) / format.frame)
    }
    at += 8 + size + (size % 2)
  }
  return null
}

// ───────────────────────────────────────────────── Ogg: Vorbis and Opus

const OPUS_RATE = 48_000

/** The next page. Whoever plays the file searches for it as well when there is something else in between. */
function nextPage(bytes: Uint8Array, from: number): number | null {
  for (let at = bytes.indexOf(0x4f, from); at >= 0; at = bytes.indexOf(0x4f, at + 1))
    if (textAt(bytes, at, 'OggS') && at + 27 <= bytes.length) return at
  return null
}

/** Where each packet begins, and the last position a page says. */
function oggPackets(bytes: Uint8Array): { starts: number[]; granule: number } | null {
  const view = viewOf(bytes)
  const starts: number[] = []
  let granule = 0
  let isWithin = false
  for (let at = nextPage(bytes, 0); at !== null; ) {
    const count = bytes[at + 26]
    const [low, high] = [view.getUint32(at + 6, true), view.getInt32(at + 10, true)]
    // -1: no packet ends on this page.
    if (high >= 0) granule = Math.max(granule, high * 2 ** 32 + low)
    let from = at + 27 + count
    for (const size of bytes.subarray(at + 27, at + 27 + count)) {
      if (!isWithin) starts.push(from)
      isWithin = size === 255
      from += size
    }
    at = nextPage(bytes, from)
  }
  return starts.length > 0 ? { starts, granule } : null
}

/** What the first byte of an Opus packet says of its length, in samples. */
function opusSamples(bytes: Uint8Array, at: number): number {
  const kind = bytes[at] >> 3
  const ms = kind < 12 ? [10, 20, 40, 60][kind % 4] : kind < 16 ? [10, 20][kind % 2] : [2.5, 5, 10, 20][kind % 4]
  const code = bytes[at] & 3
  const frames = code === 0 ? 1 : code < 3 ? 2 : bytes[at + 1] & 63
  return (frames * ms * OPUS_RATE) / 1000
}

function oggLength(bytes: Uint8Array): Length | null {
  const found = oggPackets(bytes)
  if (!found) return null
  const { starts, granule } = found
  const [head] = starts
  if (textAt(bytes, head, 'OpusHead')) {
    const samples = starts.slice(2).reduce((sum, at) => sum + opusSamples(bytes, at), 0)
    return lengthOf({ rate: OPUS_RATE, channels: bytes[head + 9] }, samples)
  }
  if (!textAt(bytes, head, '\x01vorbis') || head + 30 > bytes.length) return null
  const largest = 2 ** (bytes[head + 28] >> 4)
  // Three of them are about the file. Of two blocks one half each is heard.
  const atMost = Math.max(0, starts.length - 3) * (largest / 2)
  return lengthOf({ rate: viewOf(bytes).getUint32(head + 12, true), channels: bytes[head + 11] }, granule, () => atMost)
}

// ───────────────────────────────────────────────── MP3

const KBPS = {
  /** MPEG 1, layer 3. */
  first: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  /** MPEG 2 and 2.5, layer 3. */
  later: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
}
const RATES = [44_100, 48_000, 32_000]

interface Frame {
  readonly bytes: number
  readonly seconds: number
}

/** The frame of layer 3 that begins there. */
function mp3Frame(bytes: Uint8Array, at: number): Frame | null {
  if (bytes[at] !== 0xff || (bytes[at + 1] & 0xe6) !== 0xe2) return null
  const version = (bytes[at + 1] >> 3) & 3
  const [kbpsAt, rateAt] = [bytes[at + 2] >> 4, (bytes[at + 2] >> 2) & 3]
  const isFirst = version === 3
  const kbps = KBPS[isFirst ? 'first' : 'later'][kbpsAt]
  if (version === 1 || !kbps || rateAt === 3) return null
  const rate = RATES[rateAt] / (isFirst ? 1 : version === 2 ? 2 : 4)
  const samples = isFirst ? 1152 : 576
  const padding = (bytes[at + 2] >> 1) & 1
  return { bytes: Math.floor(((samples / 8) * kbps * 1000) / rate) + padding, seconds: samples / rate }
}

function mp3Length(bytes: Uint8Array): Length | null {
  let seconds = 0
  for (let at = 0; at + 4 <= bytes.length; ) {
    const frame = mp3Frame(bytes, at)
    if (frame) seconds += frame.seconds
    at += frame?.bytes ?? 1
  }
  return seconds > 0 ? { seconds, atMost: () => seconds } : null
}

// ───────────────────────────────────────────────── FLAC

/** How many places look like the beginning of a frame. Now and then one is none: a few per MiB. */
function flacFrames(bytes: Uint8Array): number {
  let frames = 0
  for (let at = bytes.indexOf(0xff, 42); at >= 0; at = bytes.indexOf(0xff, at + 1))
    if ((bytes[at + 1] & 0xfe) === 0xf8) frames++
  return frames
}

function flacLength(bytes: Uint8Array): Length | null {
  if (bytes.length < 42) return null
  const view = viewOf(bytes)
  const [largest, packed] = [view.getUint16(10), view.getUint32(18)]
  const samples = (packed & 15) * 2 ** 32 + view.getUint32(22)
  const atMost = () => flacFrames(bytes) * largest
  // One that was written while it was recorded says 0.
  return lengthOf(
    { rate: packed >>> 12, channels: ((packed >> 9) & 7) + 1 },
    samples || atMost() || Number.POSITIVE_INFINITY,
    atMost,
  )
}

// ─────────────────────────────────────────────────

/** A tag in front says its size in four times seven bits. Whoever plays the file skips it, whatever comes behind. */
const tagBytes = (bytes: Uint8Array): number =>
  textAt(bytes, 0, 'ID3') ? 10 + [6, 7, 8, 9].reduce((size, at) => size * 128 + (bytes[at] & 127), 0) : 0

function lengthIn(file: Uint8Array): Length | null {
  const bytes = file.subarray(tagBytes(file))
  if (textAt(bytes, 0, 'RIFF')) return wavLength(bytes)
  if (textAt(bytes, 0, 'OggS')) return oggLength(bytes)
  if (textAt(bytes, 0, 'fLaC')) return flacLength(bytes)
  return mp3Length(bytes)
}

/** Whether a noise is short enough to be unpacked here. `false` also for one that does not say how long it is. */
export function isShortNoise(bytes: Uint8Array): boolean {
  const length = lengthIn(bytes)
  if (!length) return false
  return length.seconds <= MOST_NOISE_SECONDS + READ_APART_SECONDS && length.atMost() <= MOST_NOISE_SECONDS * MOST_APART
}

/** How long it says it is, in seconds; `null` = it does not say. */
export const secondsIn = (bytes: Uint8Array): number | null => lengthIn(bytes)?.seconds ?? null
