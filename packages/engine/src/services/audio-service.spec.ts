import { describe, expect, it } from '@gjsify/unit'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { AudioContextFactory } from 'excalibur'
import { AudioService, soundUrlResolver } from './audio-service.ts'

const entry = (path: string) => ({ id: 'x', path, kind: 'sfx' }) as unknown as SoundEntry

/** A gain that remembers the ramp it was asked for and is at its end at once. */
const param = () => ({
  value: 1,
  until: 0,
  setValueAtTime(value: number) {
    this.value = value
    this.until = 0
  },
  linearRampToValueAtTime(value: number, until: number) {
    this.value = value
    this.until = until
  },
  setTargetAtTime(value: number) {
    this.value = value
  },
  cancelScheduledValues() {},
})

/** A service over a graph that only takes notes: what was streamed and which gains were made. */
async function withFakeAudio(
  run: (rig: {
    service: AudioService
    streams: string[]
    levels: () => ReturnType<typeof param>[]
  }) => void | Promise<void>,
) {
  const gains: ReturnType<typeof param>[] = []
  const streams: string[] = []
  const node = () => ({ connect: () => {}, disconnect: () => {} })
  const context = {
    currentTime: 0,
    state: 'running',
    destination: node(),
    createGain: () => {
      const gain = param()
      gains.push(gain)
      return { gain, ...node() }
    },
    createMediaElementSource: node,
    close: async () => {},
  }
  const factory = AudioContextFactory as unknown as { _INSTANCE?: unknown }
  const host = globalThis as unknown as { Audio?: unknown }
  const before = host.Audio
  factory._INSTANCE = context
  host.Audio = class {
    loop = false
    volume = 1
    src = ''
    constructor(url: string) {
      streams.push(url)
    }
    play = async () => {}
    pause() {}
    load() {}
  }
  const bank = ['forest', 'birds'].map((id) => ({ id, path: id, kind: 'music' }) as unknown as SoundEntry)
  const service = new AudioService(bank, (e) => e.path)
  try {
    await service.load()
    const made = gains.length
    // Every start of a deck makes its level first, then the person's trim.
    await run({ service, streams, levels: () => gains.slice(made).filter((_, i) => i % 2 === 0) })
  } finally {
    service.dispose()
    host.Audio = before
    factory._INSTANCE = undefined
  }
}

export default async () => {
  await describe('AudioService effects', async () => {
    await it('play although one of them cannot be read', async () => {
      await withFakeAudio(async () => {
        const [bad, good] = ['bad.ogg', 'good.wav'].map((id) => ({ ...entry(id), id }))
        const service = new AudioService([bad, good], (e) => e.path)
        const { manager } = service as unknown as {
          manager: { getSounds(): { name: string; load(): Promise<unknown> }[]; start(id: string): unknown }
        }
        const started: string[] = []
        manager.start = (id) => started.push(id)
        for (const sound of manager.getSounds())
          sound.load = async () => (sound.name === 'bad.ogg' ? Promise.reject() : {})
        await service.load()
        service.play(bad)
        service.play(good)
        service.dispose()
        expect(started).toStrictEqual(['good.wav'])
      })
    })

    await it('are there once their file has come, without a second load of the others', async () => {
      await withFakeAudio(async () => {
        const [late, good] = ['late.ogg', 'good.wav'].map((id) => ({ ...entry(id), id }))
        const service = new AudioService([late, good], (e) => e.path)
        const { manager } = service as unknown as {
          manager: { getSounds(): { name: string; load(): Promise<unknown> }[]; start(id: string): unknown }
        }
        const [started, loads]: [string[], string[]] = [[], []]
        let isHere = false
        manager.start = (id) => started.push(id)
        for (const sound of manager.getSounds())
          sound.load = async () => {
            loads.push(sound.name)
            return sound.name === 'late.ogg' && !isHere ? Promise.reject() : {}
          }
        await service.load()
        await service.loadMissing()
        service.play(late)
        isHere = true
        await service.loadMissing()
        service.play(late)
        service.dispose()
        expect([started, loads]).toStrictEqual([['late.ogg'], ['late.ogg', 'good.wav', 'late.ogg', 'late.ogg']])
      })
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
        await new Promise((passed) => setTimeout(passed, 0))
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
