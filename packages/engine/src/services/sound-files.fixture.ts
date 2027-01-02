/** Sound files as far as somebody reads who wants to know how long they are. Nothing in them can be heard. */

const letters = (text: string) => [...text].map((letter) => letter.charCodeAt(0))
const little = (value: number, bytes: number) =>
  Array.from({ length: bytes }, (_, i) => Math.floor(value / 256 ** i) % 256)
const big = (value: number, bytes: number) => little(value, bytes).reverse()
const times = <T>(count: number, make: (i: number) => T): T[] =>
  Array.from({ length: Math.round(count) }, (_, i) => make(i))

/** `inside`: what an extensible one (0xfffe) says it is. */
export function wavOf(
  seconds: number,
  { rate = 8000, channels = 1, format = 1, inside = 1, bits = 8, says = seconds } = {},
): Uint8Array {
  const frame = Math.ceil((channels * bits) / 8)
  const size = seconds * rate * frame
  const words = [
    ...[...letters('RIFF'), ...little(size + 60, 4), ...letters('WAVE')],
    ...[...letters('fmt '), ...little(40, 4), ...little(format, 2), ...little(channels, 2), ...little(rate, 4)],
    ...[...little(rate * frame, 4), ...little(frame, 2), ...little(bits, 2)],
    ...[...little(22, 2), ...little(bits, 2), ...little(0, 4), ...little(inside, 2), ...little(0, 14)],
    ...[...letters('data'), ...little(says * rate * frame, 4)],
  ]
  const bytes = new Uint8Array(words.length + size)
  bytes.set(words)
  return bytes
}

/** `file` that says once more, in the words of `other`, what it is. */
export const twiceSaid = (file: Uint8Array, other: Uint8Array): Uint8Array =>
  Uint8Array.from([...file.subarray(0, 60), ...other.subarray(12, 60), ...file.subarray(60)])

/** Packets of less than 255 bytes, in pages that say `position`. `serial`: which of the sounds in the file it is. */
function oggPages(packets: readonly number[][], position: number, serial = 1): number[] {
  const pages = times(Math.ceil(packets.length / 255), (i) => packets.slice(i * 255, (i + 1) * 255))
  return pages.flatMap((page) => [
    ...[...letters('OggS'), 0, 0, ...little(position, 8), ...little(serial, 4), ...little(0, 8)],
    ...[page.length, ...page.map((packet) => packet.length), ...page.flat()],
  ])
}

/** Pieces of 20 ms each. `isOpen`: each has a page of its own, which says that the piece goes on, and none does. */
export function opusOf(seconds: number, { channels = 1, isOpen = false } = {}): Uint8Array {
  const head = [...letters('OpusHead'), 1, channels, ...little(0, 9)]
  const pieces = times(seconds * 50, () => [31 << 3])
  const openPage = oggPages([[31 << 3, ...times(254, () => 0)]], 0)
  return Uint8Array.from([
    ...oggPages([head], 0),
    ...oggPages([letters('OpusTags')], 0),
    ...(isOpen ? pieces.flatMap(() => openPage) : oggPages(pieces, seconds * 48_000)),
  ])
}

/** `file` inside of a page that is none: it says that it holds the next 65 KB. */
export const swallowed = (file: Uint8Array): Uint8Array =>
  Uint8Array.from([
    ...letters('OggS'),
    ...little(0, 10),
    ...little(1, 4),
    ...little(0, 8),
    ...times(256, () => 255),
    ...file,
  ])

/** Pages that lie over each other, each with 255 pieces. */
export const piledUp = (bytes: number): Uint8Array => {
  const page = [...letters('OggS'), ...little(0, 10), ...little(1, 4), ...little(0, 8), 255]
  return Uint8Array.from({ length: bytes }, (_, i) => page[i % page.length])
}

const VORBIS_RATE = 44_100

/** `says`: how long it claims to be, and `saysRate` how fast. `largest`: how many samples its larger block has, as a power of two. */
export function vorbisOf(
  seconds: number,
  { says = seconds, saysRate = VORBIS_RATE, channels = 1, largest = 11, serial = 1 } = {},
): Uint8Array {
  const sizes = largest * 16 + 8
  const head = [1, ...letters('vorbis'), ...little(0, 4), channels, ...little(saysRate, 4), ...little(0, 12), sizes, 1]
  // Half of each is heard.
  const pieces = times((seconds * VORBIS_RATE) / 2 ** (largest - 1), () => [0])
  const pages = oggPages([[3], [5], ...pieces], says * VORBIS_RATE, serial)
  return Uint8Array.from([...oggPages([head], 0, serial), ...pages])
}

/** Frames of 32 kbit/s, 24 ms each. Of the second kind (`layer`) they have the same bytes and play as long. */
export function mp3Of(seconds: number, { layer = 3 } = {}): Uint8Array {
  const frame = [0xff, layer === 3 ? 0xfb : 0xfd, 0x14, 0, ...times(92, () => 0)]
  return Uint8Array.from(times(seconds / 0.024, () => frame).flat())
}

/** `file` behind the 130 bytes in which a title may be written, and a picture that looks like `inside`. */
export const taggedOf = (file: Uint8Array, inside: Uint8Array = new Uint8Array(0)): Uint8Array =>
  Uint8Array.from([...letters('ID3'), 4, 0, 0, 0, 0, 1, 2, ...paddedTo(130, inside), ...file])

function crc8(bytes: readonly number[]): number {
  let crc = 0
  for (let bit = 0; bit < bytes.length * 8; bit++) {
    const isOne = ((bytes[bit >> 3] >> (7 - (bit & 7))) & 1) !== crc >> 7
    crc = ((crc << 1) & 0xff) ^ (isOne ? 7 : 0)
  }
  return crc
}

/** Frames of 4096 samples, 48000 of them in a second. `frameRate`: so many, as each frame says. */
export function flacOf(
  seconds: number,
  { says = seconds, channels = 1, frameChannels = 0, isEven = true, frameRate = 48_000 } = {},
): Uint8Array {
  const about = [...big(4096, 2), ...big(4096, 2), ...big(0, 6), ...big(48_000 * 4096 + (channels - 1) * 512 + 240, 4)]
  // Counted like letters in UTF-8.
  const count = (n: number) => {
    if (n < 128) return [n]
    const last = 128 + (n & 63)
    return n < 2048 ? [0xc0 + (n >> 6), last] : [0xe0 + (n >> 12), 128 + ((n >> 6) & 63), last]
  }
  const frames = times((seconds * 48_000) / 4096, (i) => {
    const head = [
      0xff,
      isEven ? 0xf8 : 0xf9,
      0xcd,
      ((frameChannels || channels) - 1) * 16 + 8,
      ...count(i),
      ...big(frameRate, 2),
    ]
    return [...head, crc8(head), 0, 0]
  })
  const start = [...letters('fLaC'), 0x80, ...big(34, 3), ...about, ...big(says * 48_000, 4), ...times(16, () => 0)]
  return Uint8Array.from([...start, ...frames.flat()])
}

/** `file`, and behind it what no player reads, up to `length` bytes. */
export function paddedTo(length: number, file: Uint8Array): Uint8Array {
  const bytes = Uint8Array.from({ length }, (_, i) => (i * 31) % 251)
  bytes.set(file)
  return bytes
}
