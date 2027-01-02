import { AudioContextFactory, Sound } from 'excalibur'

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

interface Patched {
  load(): Promise<unknown>
  start(): unknown
}

/** A device that plays nothing and only takes notes, for all sound that is made until {@link end}. */
export function madeUpAudio() {
  const gains: ReturnType<typeof param>[] = []
  const streams: string[] = []
  const loads: string[] = []
  const played: string[] = []
  const unreadable = new Set<string>()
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
  const factory = AudioContextFactory as unknown as { _INSTANCE?: unknown; create(): unknown }
  const host = globalThis as unknown as { Audio?: unknown; AudioContext?: unknown }
  const effects = Sound.prototype as unknown as Patched
  const before = { Audio: host.Audio, AudioContext: host.AudioContext }
  const { create } = factory
  const { load, start } = effects
  factory.create = () => context
  host.AudioContext ??= class {}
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
  effects.load = async function (this: Sound) {
    loads.push(this.path)
    if (unreadable.has(this.path)) throw new Error('not here')
    return {}
  }
  effects.start = function (this: Sound) {
    played.push(this.path)
    return null
  }
  return {
    gains,
    /** The address of each piece of music that was begun, and of each short sound that was read and played. */
    streams,
    loads,
    played,
    unreadable,
    end() {
      Object.assign(effects, { load, start })
      Object.assign(host, before)
      factory.create = create
      factory._INSTANCE = undefined
    },
  }
}
