import { describe, expect, it } from '@gjsify/unit'
import { flacOf, mp3Of, opusOf, taggedOf, vorbisOf, wavOf } from './sound-files.fixture.ts'
import { isShortNoise } from './sound-seconds.ts'

const KINDS: Readonly<Record<string, (seconds: number) => Uint8Array>> = {
  wav: wavOf,
  'wav with numbers after the point': (seconds) => wavOf(seconds, { format: 3 }),
  opus: opusOf,
  vorbis: vorbisOf,
  mp3: mp3Of,
  'mp3 with its title in front': (seconds) => taggedOf(mp3Of(seconds)),
  flac: flacOf,
  'flac with frames of many sizes': (seconds) => flacOf(seconds, { isEven: false }),
  'flac that was written while it was recorded': (seconds) => flacOf(seconds, { says: 0 }),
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
      const lying = {
        vorbis: vorbisOf(3600, { says: 1 }),
        'vorbis with a made-up speed': vorbisOf(3600, { says: 3600, saysRate: 4_000_000_000 }),
        'vorbis with a gap': Uint8Array.from([...vorbisOf(1), 0, ...vorbisOf(3600, { says: 1 })]),
        'opus with a gap': Uint8Array.from([...opusOf(1), 0, ...opusOf(3600)]),
        flac: flacOf(3600, { says: 1 }),
        'flac behind a picture that looks like a short mp3': taggedOf(flacOf(3600), mp3Of(0.024)),
      }
      expect(shortOf(lying)).toStrictEqual([])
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
        'no loudspeaker': wavOf(1, { channels: 0 }),
        'a hundred loudspeakers': opusOf(1, { channels: 100 }),
        'no speed': wavOf(0, { rate: 0 }),
      }
      expect(shortOf(strange)).toStrictEqual([])
    })

    await it('comes to an end with every piece of a file', async () => {
      const cut = Object.values(ofAll(1)).flatMap((file) =>
        Array.from({ length: 200 }, (_, i) => isShortNoise(file.subarray(0, i))),
      )
      expect(cut.length).toBe(1800)
    })
  })
}
