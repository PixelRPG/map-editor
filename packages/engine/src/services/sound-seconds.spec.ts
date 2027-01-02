import { describe, expect, it } from '@gjsify/unit'
import {
  flacOf,
  mp3Of,
  opusOf,
  piledUp,
  swallowed,
  taggedOf,
  twiceSaid,
  vorbisOf,
  wavOf,
} from './sound-files.fixture.ts'
import { isShortNoise } from './sound-seconds.ts'

const KINDS: Readonly<Record<string, (seconds: number) => Uint8Array>> = {
  wav: wavOf,
  'wav with numbers after the point': (seconds) => wavOf(seconds, { format: 3, bits: 32 }),
  'wav that says more of itself': (seconds) => wavOf(seconds, { format: 0xfffe, bits: 24, channels: 2 }),
  opus: opusOf,
  vorbis: vorbisOf,
  mp3: mp3Of,
  'mp3 with its title in front': (seconds) => taggedOf(mp3Of(seconds)),
  flac: flacOf,
  'flac behind two titles': (seconds) => taggedOf(taggedOf(flacOf(seconds))),
  'flac with frames of many sizes': (seconds) => flacOf(seconds, { isEven: false }),
  'flac that was written while it was recorded': (seconds) => flacOf(seconds, { says: 0, channels: 2 }),
}

function together(...files: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(files.reduce((length, file) => length + file.length, 0))
  let at = 0
  for (const file of files) {
    all.set(file, at)
    at += file.length
  }
  return all
}

/** Those of them that are taken. */
const shortOf = (files: Readonly<Record<string, Uint8Array>>) =>
  Object.keys(files).filter((name) => isShortNoise(files[name]))

const ofAll = (seconds: number) =>
  Object.fromEntries(Object.entries(KINDS).map(([name, make]) => [name, make(seconds)]))

export default async () => {
  await describe('how long a noise is, from its file', async () => {
    await it('is at most 30 seconds, in every kind of file', async () => {
      expect([shortOf(ofAll(1)), shortOf(ofAll(30))]).toStrictEqual([Object.keys(KINDS), Object.keys(KINDS)])
      expect([shortOf(ofAll(32)), shortOf(ofAll(600))]).toStrictEqual([[], []])
    })

    await it('is not what the file says when hours are in it', async () => {
      const second = vorbisOf(3600, { says: 1, serial: 2 })
      const lying = {
        vorbis: vorbisOf(3600, { says: 1 }),
        'wav that says twice what it is': twiceSaid(wavOf(60), wavOf(0, { rate: 192_000 })),
        'mp3 with some of another kind': together(mp3Of(29), mp3Of(3600, { layer: 2 }).subarray(0, 400_000)),
        'vorbis with a made-up speed': vorbisOf(3600, { says: 3600, saysRate: 4_000_000_000 }),
        'vorbis that is very slow': vorbisOf(60, { says: 0.0001, saysRate: 1 }),
        'vorbis with a gap': together(vorbisOf(1), Uint8Array.of(0), vorbisOf(3600, { says: 1 })),
        'vorbis with a second sound behind, in larger blocks': together(vorbisOf(1, { largest: 6 }), second),
        'opus with a gap': together(opusOf(1), Uint8Array.of(0), opusOf(3600)),
        'opus whose pages say that they go on': opusOf(40, { isOpen: true }),
        'opus in a page that is none': together(opusOf(1), swallowed(opusOf(40))),
        'mp3 with another kind behind': together(mp3Of(1), mp3Of(3600, { layer: 2 })),
        'one piece of mp3 and then something else': together(mp3Of(0.024), opusOf(600)),
        flac: flacOf(3600, { says: 1 }),
        'flac with more loudspeakers than it says': flacOf(100, { says: 1, frameChannels: 8 }),
        'flac whose frames have no speed': together(flacOf(1), flacOf(700, { frameRate: 0 }).subarray(42)),
        'flac whose frames are very slow': flacOf(60, { says: 1, frameRate: 1 }),
        'flac behind two pictures, one like a short mp3': taggedOf(taggedOf(flacOf(3600), mp3Of(0.024))),
      }
      expect(shortOf(lying)).toStrictEqual([])
    })

    await it('is known at once, also of a file that is made to take long', async () => {
      const file = together(opusOf(1), piledUp(8_000_000))
      const start = performance.now()
      expect(isShortNoise(file)).toBe(false)
      // A moment; to read them all takes many seconds and a gigabyte.
      expect(performance.now() - start < 1000).toBe(true)
    })

    await it('is what there is of a recording that broke off', async () => {
      expect(isShortNoise(wavOf(2, { says: 3600 }))).toBe(true)
    })

    await it('counts as too long when nobody can tell', async () => {
      const strange = {
        nothing: new Uint8Array(0),
        'no sound': new Uint8Array(1000),
        'a word of it': vorbisOf(1).subarray(0, 40),
        'its head alone': flacOf(0, { says: 0 }),
        'packed in another way': wavOf(1, { format: 2 }),
        'packed in another way, said later': wavOf(1, { format: 0xfffe, inside: 2 }),
        'numbers of four bits': wavOf(1, { bits: 4 }),
        'flac without a frame': flacOf(0, { says: 1 }),
        'no loudspeaker': wavOf(1, { channels: 0 }),
        'a hundred loudspeakers': opusOf(30, { channels: 100 }),
        'no speed': wavOf(0, { rate: 0 }),
      }
      expect(shortOf(strange)).toStrictEqual([])
    })

    await it('comes to an end with every piece of a file', async () => {
      const cut = Object.values(ofAll(1)).flatMap((file) =>
        Array.from({ length: 200 }, (_, i) => isShortNoise(file.subarray(0, i))),
      )
      expect(cut.length).toBe(2200)
    })
  })
}
