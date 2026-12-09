import { describe, expect, it } from '@gjsify/unit'
import { AUDIO_SETTING_DEFAULTS, clampUnit, effectiveGain, mixLevels } from './audio-mix.ts'

const settings = (over: Partial<Record<string, number | boolean>>) =>
  ({ ...AUDIO_SETTING_DEFAULTS, ...over }) as typeof AUDIO_SETTING_DEFAULTS

export default async () => {
  await describe('clampUnit', async () => {
    const table: Array<[unknown, number]> = [
      [0.5, 0.5],
      [0, 0],
      [1, 1],
      [-0.1, 0],
      [-100, 0],
      [1.5, 1],
      [Infinity, 1],
      [-Infinity, 0],
      [Number.NaN, 0.3],
      ['0.9', 0.3],
      [undefined, 0.3],
      [null, 0.3],
    ]
    for (const [input, expected] of table) {
      await it(`${String(input)} -> ${expected}`, async () => {
        expect(clampUnit(input, 0.3)).toBe(expected)
      })
    }
  })

  await describe('mixLevels', async () => {
    await it('passes in-range values through', async () => {
      expect(JSON.stringify(mixLevels(settings({ volumeMaster: 0.5, volumeMusic: 0.25, volumeEffects: 1 })))).toBe(
        JSON.stringify({ master: 0.5, music: 0.25, effects: 1 }),
      )
    })

    await it('clamps out-of-range values per node', async () => {
      expect(JSON.stringify(mixLevels(settings({ volumeMaster: 7, volumeMusic: -2, volumeEffects: 1.01 })))).toBe(
        JSON.stringify({ master: 1, music: 0, effects: 1 }),
      )
    })

    await it('falls back to the default for a non-number', async () => {
      const levels = mixLevels(
        settings({ volumeMaster: Number.NaN, volumeMusic: Number.NaN, volumeEffects: Number.NaN }),
      )
      expect(JSON.stringify(levels)).toBe(JSON.stringify({ master: 0.8, music: 0.6, effects: 0.8 }))
    })

    await it('mute is master 0 and leaves the channel gains alone', async () => {
      expect(JSON.stringify(mixLevels(settings({ muted: true, volumeMusic: 0.4 })))).toBe(
        JSON.stringify({ master: 0, music: 0.4, effects: 0.8 }),
      )
    })

    await it('the defaults are 0.8 / 0.6 / 0.8, unmuted, cue off', async () => {
      expect(JSON.stringify(AUDIO_SETTING_DEFAULTS)).toBe(
        JSON.stringify({
          volumeMaster: 0.8,
          volumeMusic: 0.6,
          volumeEffects: 0.8,
          muted: false,
          cueVisible: false,
        }),
      )
    })
  })

  await describe('effectiveGain', async () => {
    const table: Array<[number, number, boolean, number]> = [
      [1, 1, false, 1],
      [0.5, 0.5, false, 0.25],
      [0.8, 0, false, 0],
      [0, 1, false, 0],
      [1, 1, true, 0],
      [2, 2, false, 1],
      [-1, 1, false, 0],
    ]
    for (const [master, channel, muted, expected] of table) {
      await it(`master ${master} x channel ${channel}${muted ? ' muted' : ''} = ${expected}`, async () => {
        expect(effectiveGain(master, channel, muted)).toBe(expected)
      })
    }
  })
}
