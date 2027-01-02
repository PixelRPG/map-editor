/*
 * How long a sound is, read from its file without decoding it. A noise is unpacked whole into the memory
 * before it is heard, and a small file can hold hours of silence.
 */

/** A noise begins the moment something happens and is held in memory whole, so a song is none. */
export const MOST_NOISE_SECONDS = 30
/** Every program counts the silence at both ends differently, and nobody shall lose a noise of just 30 seconds by that. */
const READ_APART_SECONDS = 0.5

/**
 * The most numbers that may be in the memory, four bytes each, counted from the pieces of the file and not
 * from what it says. Half a minute for two ears has 3 million. Ogg Vorbis may count eight times that.
 */
const MOST_NUMBERS = 32_000_000

/** So many samples of a second are in the memory, however many the file has. Opus always has as many. */
const PLAYED_RATE = 48_000

interface Length {
  /** As the file says it. */
  readonly seconds: number
  /** The most numbers that can come out of it, whatever it says. Counted only when it is asked for. */
  atMost(): number
}

const textAt = (bytes: Uint8Array, at: number, text: string): boolean =>
  [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0))

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

interface Sound {
  readonly rate: number
  readonly channels: number
}

/** A slow sound is made as fast as the others when it is unpacked. */
const unpacked = (samples: number, rate: number): number => samples * Math.max(1, PLAYED_RATE / rate)

/** `atMost`: {@link unpacked}, of all channels. */
function lengthOf(
  { rate, channels }: Sound,
  samples: number,
  atMost = () => unpacked(samples, rate) * channels,
): Length | null {
  return rate > 0 && channels > 0 ? { seconds: samples / rate, atMost } : null
}

// ───────────────────────────────────────────────── WAV

/** Plain numbers, whole ones or with a point. Anything else is packed, and may be longer than it looks. */
const PLAIN = [1, 3]
/** What is in it is said further on. */
const EXTENSIBLE = 0xfffe

function wavFormat(view: DataView, at: number): (Sound & { readonly frame: number }) | null {
  if (at + 24 > view.byteLength) return null
  const said = view.getUint16(at + 8, true)
  const kind = said === EXTENSIBLE && at + 34 <= view.byteLength ? view.getUint16(at + 32, true) : said
  const [channels, frame, bits] = [10, 20, 22].map((from) => view.getUint16(at + from, true))
  if (!PLAIN.includes(kind) || frame !== (channels * bits) / 8) return null
  return { channels, rate: view.getUint32(at + 12, true), frame }
}

function wavLength(bytes: Uint8Array): Length | null {
  const view = viewOf(bytes)
  let format: ReturnType<typeof wavFormat> = null
  for (let at = 12; at + 8 <= bytes.length; ) {
    const size = view.getUint32(at + 4, true)
    if (textAt(bytes, at, 'fmt ')) {
      // Said twice, nobody knows which one counts.
      if (format) return null
      format = wavFormat(view, at)
      if (!format) return null
    }
    if (textAt(bytes, at, 'data')) {
      if (!format) return null
      // One that was written while it was recorded may say too much.
      return lengthOf(format, Math.min(size, bytes.length - at - 8) / format.frame)
    }
    at += 8 + size + (size % 2)
  }
  return null
}

// ───────────────────────────────────────────────── Ogg: Vorbis and Opus

/** The next page. Whoever plays the file searches for it as well when there is something else in between. */
function nextPage(bytes: Uint8Array, from: number): number | null {
  for (let at = bytes.indexOf(0x4f, from); at >= 0; at = bytes.indexOf(0x4f, at + 1))
    if (textAt(bytes, at, 'OggS') && at + 27 <= bytes.length) return at
  return null
}

/**
 * Where each packet begins, and the last position a page says; `null` also when a second sound is in the file.
 * So it is with a page within a page: whoever plays the file may leave the outer one, and to read many of them takes long.
 */
function oggPackets(bytes: Uint8Array): { starts: number[]; granule: number } | null {
  const view = viewOf(bytes)
  const serials = new Set<number>()
  const starts: number[] = []
  let granule = 0
  let end = 0
  for (let at = nextPage(bytes, 0); at !== null; at = nextPage(bytes, at + 4)) {
    if (at < end) return null
    // Each sound in a file has a number and a beginning of its own.
    const isFirst = serials.size === 0
    if (!isFirst && (!serials.has(view.getUint32(at + 14)) || bytes[at + 5] & 2)) return null
    serials.add(view.getUint32(at + 14))
    const count = bytes[at + 26]
    const [low, high] = [view.getUint32(at + 6, true), view.getInt32(at + 10, true)]
    // -1: no packet ends on this page.
    if (high >= 0) granule = Math.max(granule, high * 2 ** 32 + low)
    end = at + 27 + count
    // The page says whether it goes on with the packet of the one before.
    let isWithin = (bytes[at + 5] & 1) === 1
    for (const size of bytes.subarray(at + 27, at + 27 + count)) {
      if (!isWithin) starts.push(end)
      isWithin = size === 255
      end += size
    }
  }
  return starts.length > 0 ? { starts, granule } : null
}

/** What the first byte of an Opus packet says of its length, in samples. */
function opusSamples(bytes: Uint8Array, at: number): number {
  const kind = bytes[at] >> 3
  const ms = kind < 12 ? [10, 20, 40, 60][kind % 4] : kind < 16 ? [10, 20][kind % 2] : [2.5, 5, 10, 20][kind % 4]
  const code = bytes[at] & 3
  const frames = code === 0 ? 1 : code < 3 ? 2 : bytes[at + 1] & 63
  return (frames * ms * PLAYED_RATE) / 1000
}

function oggLength(bytes: Uint8Array): Length | null {
  const found = oggPackets(bytes)
  if (!found) return null
  const { starts, granule } = found
  const [head] = starts
  if (textAt(bytes, head, 'OpusHead')) {
    const samples = starts.slice(2).reduce((sum, at) => sum + opusSamples(bytes, at), 0)
    return lengthOf({ rate: PLAYED_RATE, channels: bytes[head + 9] }, samples)
  }
  if (!textAt(bytes, head, '\x01vorbis') || head + 30 > bytes.length) return null
  const largest = 2 ** (bytes[head + 28] >> 4)
  // Three of them are about the file. Of two blocks one half each is heard.
  const most = Math.max(0, starts.length - 3) * (largest / 2)
  const [rate, channels] = [viewOf(bytes).getUint32(head + 12, true), bytes[head + 11]]
  return lengthOf({ rate, channels }, granule, () => unpacked(most, rate) * channels)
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
  let [seconds, known] = [0, 0]
  for (let at = 0; at + 4 <= bytes.length; ) {
    const frame = mp3Frame(bytes, at)
    if (frame) {
      seconds += frame.seconds
      known += frame.bytes
    }
    at += frame?.bytes ?? 1
  }
  // Most of it has to be that, or it is something else with a few bytes that look like it.
  if (known <= bytes.length / 2) return null
  // What is no frame of this kind may be one of another, which is played as well: a second in 1000 bytes at most.
  const others = (bytes.length - known) / 1000
  return { seconds, atMost: () => (seconds + others) * PLAYED_RATE * 2 }
}

// ───────────────────────────────────────────────── FLAC

/** What the numbers 0 to 15 in a frame mean: how many samples it has. 6 and 7: that is written behind, in one or two bytes. */
const FLAC_SIZES = [0, 192, 576, 1152, 2304, 4608, 0, 0, 256, 512, 1024, 2048, 4096, 8192, 16_384, 32_768]
/** And how many of them are in a second. 0: as the file says it. */
const FLAC_RATES = [0, 88_200, 176_400, 192_000, 8000, 16_000, 22_050, 24_000, 32_000, 44_100, 48_000, 96_000]
/** Of 12, 13 and 14 it is written behind: how many bytes, and what one of them counts. */
const FLAC_RATES_BEHIND: Readonly<Record<number, readonly [bytes: number, each: number]>> = {
  12: [1, 1000],
  13: [2, 1],
  14: [2, 10],
}

/** The check every frame has behind its head. */
function crc8(bytes: Uint8Array): number {
  let crc = 0
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : crc << 1
  }
  return crc
}

const bigAt = (bytes: Uint8Array, at: number, count: number): number =>
  bytes.subarray(at, at + count).reduce((sum, byte) => sum * 256 + byte, 0)

/** Numbers that mean nothing yet. What begins with them only looks like a frame. */
const isNoFlacFrame = (speed: number, size: number, channels: number, depth: number): boolean =>
  speed === 15 || size === 0 || channels > 10 || (depth & 1) === 1 || depth >> 1 === 3

/** How many numbers the frame that begins there is in the memory; 0 = there is none. */
function flacFrame(bytes: Uint8Array, at: number, fileRate: number): number {
  if ((bytes[at + 1] & 0xfe) !== 0xf8) return 0
  const [size, speed] = [bytes[at + 2] >> 4, bytes[at + 2] & 15]
  if (isNoFlacFrame(speed, size, bytes[at + 3] >> 4, bytes[at + 3] & 15)) return 0
  // Its number is written like a letter in UTF-8: as many bytes as there are ones in front.
  const sizeAt = at + 4 + Math.max(1, Math.clz32(~(bytes[at + 4] << 24)))
  const sizeBytes = size === 6 ? 1 : size === 7 ? 2 : 0
  const [rateBytes, each] = FLAC_RATES_BEHIND[speed] ?? [0, 0]
  const end = sizeAt + sizeBytes + rateBytes
  if (end >= bytes.length || crc8(bytes.subarray(at, end)) !== bytes[end]) return 0
  const samples = sizeBytes > 0 ? bigAt(bytes, sizeAt, sizeBytes) + 1 : FLAC_SIZES[size]
  const said = rateBytes > 0 ? bigAt(bytes, sizeAt + sizeBytes, rateBytes) * each : FLAC_RATES[speed]
  const rate = said || fileRate
  // Above 7 two are packed together.
  const channels = bytes[at + 3] >> 4 < 8 ? (bytes[at + 3] >> 4) + 1 : 2
  return rate > 0 ? unpacked(samples, rate) * channels : 0
}

/** What is in the frames, whatever the file says. */
function flacSamples(bytes: Uint8Array, rate: number): number {
  let samples = 0
  for (let at = bytes.indexOf(0xff, 42); at >= 0; at = bytes.indexOf(0xff, at + 1))
    samples += flacFrame(bytes, at, rate)
  return samples
}

function flacLength(bytes: Uint8Array): Length | null {
  if (bytes.length < 42) return null
  const view = viewOf(bytes)
  const packed = view.getUint32(18)
  const rate = packed >>> 12
  const samples = (packed & 15) * 2 ** 32 + view.getUint32(22)
  const atMost = () => flacSamples(bytes, rate) || Number.POSITIVE_INFINITY
  const channels = ((packed >> 9) & 7) + 1
  // One that was written while it was recorded says 0, and then the frames say it.
  return lengthOf({ rate, channels }, samples || atMost() / unpacked(channels, rate), atMost)
}

// ─────────────────────────────────────────────────

/** What is behind the tags in front. Whoever plays the file skips them, whatever comes then. */
function withoutTags(file: Uint8Array): Uint8Array {
  let bytes = file
  while (textAt(bytes, 0, 'ID3') && bytes.length > 10) {
    // Its size is in four times seven bits, and there may be a foot of ten bytes.
    const size = [6, 7, 8, 9].reduce((sum, at) => sum * 128 + (bytes[at] & 127), 0)
    bytes = bytes.subarray(10 + size + (bytes[5] & 0x10 ? 10 : 0))
  }
  return bytes
}

function lengthIn(file: Uint8Array): Length | null {
  const bytes = withoutTags(file)
  if (textAt(bytes, 0, 'RIFF')) return wavLength(bytes)
  if (textAt(bytes, 0, 'OggS')) return oggLength(bytes)
  if (textAt(bytes, 0, 'fLaC')) return flacLength(bytes)
  return mp3Length(bytes)
}

/** Whether a noise is short enough to be unpacked here. `false` also for one that does not say how long it is. */
export function isShortNoise(bytes: Uint8Array): boolean {
  const length = lengthIn(bytes)
  if (!length) return false
  return length.seconds <= MOST_NOISE_SECONDS + READ_APART_SECONDS && length.atMost() <= MOST_NUMBERS
}

/** How long it says it is, in seconds; `null` = it does not say. */
export const secondsIn = (bytes: Uint8Array): number | null => lengthIn(bytes)?.seconds ?? null
