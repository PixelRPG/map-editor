import { describe, expect, it } from '@gjsify/unit'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import type { Sound } from 'excalibur'
import { AudioService, soundUrlResolver } from './audio-service.ts'
import { madeUpAudio } from './made-up-audio.fixture.ts'

const entry = (path: string) => ({ id: 'x', path, kind: 'sfx' }) as unknown as SoundEntry

const sfx = (id: string, more: Partial<SoundEntry> = {}) => ({ ...entry(id), id, ...more })
const music = (id: string, more: Partial<SoundEntry> = {}) => sfx(id, { kind: 'music', ...more })
const tick = () => new Promise((passed) => setTimeout(passed, 0))

/** A service with two pieces of music, over a device that only takes notes. */
async function withFakeAudio(
  run: (
    rig: ReturnType<typeof madeUpAudio> & { service: AudioService; levels: () => { value: number; until: number }[] },
  ) => void | Promise<void>,
  bank: readonly SoundEntry[] = [music('forest'), music('birds')],
) {
  const audio = madeUpAudio()
  const service = new AudioService(bank, (e) => (e.path === '' ? undefined : e.path))
  try {
    await service.load()
    const made = audio.gains.length
    // Every start of a deck makes its level first, then the person's trim.
    await run({ ...audio, service, levels: () => audio.gains.slice(made).filter((_, i) => i % 2 === 0) })
  } finally {
    service.dispose()
    audio.end()
  }
}

export default async () => {
  await describe('AudioService effects', async () => {
    await it('play although one of them cannot be read, and are not read again', async () => {
      const bank = [sfx('late.ogg'), sfx('good.wav')]
      const audio = madeUpAudio()
      audio.unreadable.add('late.ogg')
      const service = new AudioService(bank, (e) => e.path)
      try {
        await service.load()
        await service.loadMissing()
        for (const one of bank) service.play(one)
        expect(audio.played).toStrictEqual(['good.wav'])
        audio.unreadable.clear()
        await service.loadMissing()
        for (const one of bank) service.play(one)
        expect(audio.played).toStrictEqual(['good.wav', 'late.ogg', 'good.wav'])
        expect(audio.loads).toStrictEqual(['late.ogg', 'good.wav', 'late.ogg', 'late.ogg'])
      } finally {
        service.dispose()
        audio.end()
      }
    })
  })

  await describe('AudioService with other sounds while it plays', async () => {
    type Inside = { manager: { getSounds(): Sound[]; getVolume(sound: Sound): number }; ringing: Sound[] }
    const inside = (service: AudioService) => service as unknown as Inside
    const ring = (sound: Sound, is: { playing: boolean; stopped: number }) => {
      Object.defineProperty(sound, 'isPlaying', { get: () => is.playing })
      sound.stop = () => void is.stopped++
    }

    await it('plays a new one, the other file of a changed one, and a deleted one no more', async () => {
      await withFakeAudio(
        async ({ service, played, loads }) => {
          const bank = [sfx('bell', { path: 'bell2' }), sfx('frog'), sfx('stays', { name: 'Called otherwise' })]
          await service.take(bank)
          for (const id of ['bell', 'frog', 'stays', 'gone']) service.play(sfx(id))
          expect(played).toStrictEqual(['bell2', 'frog', 'stays'])
          expect(loads).toStrictEqual(['bell', 'stays', 'gone', 'bell2', 'frog'])
        },
        [sfx('bell'), sfx('stays'), sfx('gone')],
      )
    })

    await it('lets a short one ring out where volume and mute still count, and stops one that repeats', async () => {
      await withFakeAudio(
        async ({ service }) => {
          const { manager } = inside(service)
          const [bell, wind] = manager.getSounds()
          const [rings, blows] = [
            { playing: true, stopped: 0 },
            { playing: true, stopped: 0 },
          ]
          ring(bell, rings)
          ring(wind, blows)
          await service.take([])
          expect([rings.stopped, blows.stopped]).toStrictEqual([0, 1])
          // Other sounds come while it still rings.
          await service.take([])
          expect(manager.getSounds().includes(bell)).toBe(true)
          rings.playing = false
          await service.take([])
          expect(manager.getSounds().includes(bell)).toBe(false)
        },
        [sfx('bell'), sfx('wind', { loop: true })],
      )
    })

    await it('is louder at once without being read again', async () => {
      await withFakeAudio(
        async ({ service, loads }) => {
          const { manager } = inside(service)
          await service.take([sfx('bell', { volume: 0.25 })])
          expect([manager.getVolume(manager.getSounds()[0]), loads]).toStrictEqual([0.25, ['bell']])
        },
        [sfx('bell')],
      )
    })

    await it('goes on with the music that stayed, as loud as it is now', async () => {
      await withFakeAudio(async ({ service, streams, levels }) => {
        service.startMusic(music('forest'), 0.5, 0)
        await service.take([music('forest', { volume: 0.5, name: 'Other' })])
        expect([service.currentMusic(), streams]).toStrictEqual([{ soundId: 'forest', volume: 0.5 }, ['forest']])
        expect(levels()[0].value).toBe(0.25)
      })
    })

    await it('says of music with another file, or none, that it is not what belongs there any more', async () => {
      for (const path of ['forest2', '']) {
        await withFakeAudio(async ({ service, streams }) => {
          service.startMusic(music('forest'), undefined, 0)
          await service.take([music('forest', { path })])
          expect(service.currentMusic()).toStrictEqual({ soundId: '' })
          service.startMusic(music('forest'), undefined, 600)
          // Without a file it is silent, and the old one does not play on.
          expect([service.currentMusic(), streams]).toStrictEqual(
            path ? [{ soundId: 'forest' }, ['forest', 'forest2']] : [null, ['forest']],
          )
        })
      }
    })
  })

  await describe('AudioService music', async () => {
    const forest = { id: 'forest' } as SoundEntry
    const birds = { id: 'birds' } as SoundEntry

    await it('takes the playing track to another volume and back without starting it again', async () => {
      await withFakeAudio(({ service, streams, levels }) => {
        service.startMusic(forest, 0.6, 0)
        service.startMusic(forest, 0.3, 600)
        expect(service.currentMusic()).toStrictEqual({ soundId: 'forest', volume: 0.3 })
        expect([levels()[0].value, levels()[0].until]).toStrictEqual([0.3, 0.6])
        service.startMusic(forest, 0.6, 0)
        expect([levels()[0].value, levels()[0].until]).toStrictEqual([0.6, 0])
        expect(streams).toStrictEqual(['forest'])
        expect(levels().length).toBe(1)
      })
    })

    await it('still starts another sound on the other deck', async () => {
      await withFakeAudio(({ service, streams, levels }) => {
        service.startMusic(forest, 0.6, 0)
        service.startMusic(birds, 0.5, 600)
        expect(streams).toStrictEqual(['forest', 'birds'])
        expect(levels().map((gain) => gain.value)).toStrictEqual([0.6, 0.5])
      })
    })
  })

  await describe('AudioService at its end', async () => {
    await it('is silent at once and says when music that still loads is let go', async () => {
      await withFakeAudio(async ({ service }) => {
        const made: LoadingAudio[] = []
        class LoadingAudio extends EventTarget {
          networkState = 2
          readyState = 0
          src = 'forest'
          isPaused = false
          play = async () => {}
          pause = () => {
            this.isPaused = true
          }
          constructor() {
            super()
            made.push(this)
          }
        }
        Object.assign(globalThis, { Audio: LoadingAudio })
        service.startMusic({ id: 'forest' } as SoundEntry, 1, 0)
        const [element] = made
        let isOver = false
        const ends = service.dispose().then(() => (isOver = true))
        await tick()
        expect([element.isPaused, element.src, isOver]).toStrictEqual([true, 'forest', false])
        element.dispatchEvent(new Event('canplaythrough'))
        await ends
        expect(element.src).toBe('')
      })
    })
  })

  await describe('soundUrlResolver', async () => {
    await it('puts builtin sounds under the asset root as file URLs', async () => {
      const url = soundUrlResolver('/pkg/engine/', (p) => p)(entry('builtin:chest'))
      expect(url).toBe('file:///pkg/engine/assets/sounds/chest.ogg')
    })

    await it('says nothing for a builtin without a root or an unknown id', async () => {
      expect(soundUrlResolver(undefined, (p) => p)(entry('builtin:chest'))).toBeUndefined()
      expect(soundUrlResolver('/r', (p) => p)(entry('builtin:nope'))).toBeUndefined()
    })

    await it('resolves project paths through the project', async () => {
      expect(soundUrlResolver(undefined, (p) => `/proj/${p}`)(entry('sounds/a.ogg'))).toBe('file:///proj/sounds/a.ogg')
    })
  })
}
