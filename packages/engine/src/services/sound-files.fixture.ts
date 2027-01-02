/** Sound files as far as somebody reads who wants to know how long they are. Nothing in them can be heard. */

const letters = (text: string) => [...text].map((letter) => letter.charCodeAt(0))
const little = (value: number, bytes: number) =>
  Array.from({ length: bytes }, (_, i) => Math.floor(value / 256 ** i) % 256)
const big = (value: number, bytes: number) => little(value, bytes).reverse()
const times = <T>(count: number, make: (i: number) => T): T[] =>
  Array.from({ length: Math.round(count) }, (_, i) => make(i))

export function wavOf(seconds: number, { rate = 8000, channels = 1, format = 1, says = seconds } = {}): Uint8Array {
  const size = seconds * rate * channels
  const words = [
    ...[...letters('RIFF'), ...little(size + 36, 4), ...letters('WAVE')],
    ...[...letters('fmt '), ...little(16, 4), ...little(format, 2), ...little(channels, 2), ...little(rate, 4)],
    ...[...little(rate * channels, 4), ...little(channels, 2), ...little(8, 2)],
    ...[...letters('data'), ...little(says * rate * channels, 4)],
  ]
  const bytes = new Uint8Array(words.length + size)
  bytes.set(words)
  return bytes
}

/** Packets of less than 255 bytes, in pages that say `position`. */
function oggPages(packets: readonly number[][], position: number): number[] {
  const pages = times(Math.ceil(packets.length / 255), (i) => packets.slice(i * 255, (i + 1) * 255))
  return pages.flatMap((page) => [
    ...[...letters('OggS'), 0, 0, ...little(position, 8), ...little(0, 12)],
    ...[page.length, ...page.map((packet) => packet.length), ...page.flat()],
  ])
}

/** Pieces of 20 ms each. */
export function opusOf(seconds: number, { channels = 1 } = {}): Uint8Array {
  const head = [...letters('OpusHead'), 1, channels, ...little(0, 9)]
  const pieces = times(seconds * 50, () => [31 << 3])
  return Uint8Array.from([
    ...oggPages([head], 0),
    ...oggPages([letters('OpusTags')], 0),
    ...oggPages(pieces, seconds * 48_000),
  ])
}

const VORBIS_RATE = 44_100

/** `says`: how long it claims to be. */
export function vorbisOf(seconds: number, { says = seconds, saysRate = VORBIS_RATE, channels = 1 } = {}): Uint8Array {
  const head = [1, ...letters('vorbis'), ...little(0, 4), channels, ...little(saysRate, 4), ...little(0, 12), 0xb8, 1]
  // The larger of its two blocks has 2048 samples, and half of it is heard.
  const pieces = times((seconds * VORBIS_RATE) / 1024, () => [0])
  return Uint8Array.from([...oggPages([head], 0), ...oggPages([[3], [5], ...pieces], says * VORBIS_RATE)])
}

/** Frames of 32 kbit/s, 24 ms each. */
export function mp3Of(seconds: number): Uint8Array {
  const frame = [0xff, 0xfb, 0x14, 0, ...times(92, () => 0)]
  return Uint8Array.from(times(seconds / 0.024, () => frame).flat())
}

/** `file` behind the 130 bytes in which a title may be written, and a picture that looks like `inside`. */
export const taggedOf = (file: Uint8Array, inside: Uint8Array = new Uint8Array(0)): Uint8Array =>
  Uint8Array.from([...letters('ID3'), 4, 0, 0, 0, 0, 1, 2, ...paddedTo(130, inside), ...file])

/** Frames of 4096 samples, 48000 of them in a second. */
export function flacOf(seconds: number, { says = seconds, channels = 1, isEven = true } = {}): Uint8Array {
  const samples = says * 48_000
  const about = [...big(4096, 2), ...big(4096, 2), ...big(0, 6), ...big(48_000 * 4096 + (channels - 1) * 512 + 240, 4)]
  // Counted like letters in UTF-8.
  const count = (n: number) =>
    n < 128
      ? [n]
      : n < 2048
        ? [0xc0 + (n >> 6), 128 + (n & 63)]
        : [0xe0 + (n >> 12), 128 + ((n >> 6) & 63), 128 + (n & 63)]
  const frames = times((seconds * 48_000) / 4096, (i) => [0xff, isEven ? 0xf8 : 0xf9, 0xca, 0x08, ...count(i), 0, 0])
  return Uint8Array.from([
    ...letters('fLaC'),
    0x80,
    ...big(34, 3),
    ...about,
    ...big(samples, 4),
    ...times(16, () => 0),
    ...frames.flat(),
  ])
}

/** `file`, and behind it what no player reads, up to `length` bytes. */
export function paddedTo(length: number, file: Uint8Array): Uint8Array {
  const bytes = Uint8Array.from({ length }, (_, i) => (i * 31) % 251)
  bytes.set(file)
  return bytes
}
