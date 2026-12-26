import { describe, expect, it } from '@gjsify/unit'
import { optionRows, PLAYER_OPTION_DEFAULTS, type SoundEntry } from '@pixelrpg/engine'

import { playerOptionsSummary } from './player-options-summary.model.ts'

const SOUNDS: SoundEntry[] = [
  { id: 'step', name: 'Step', path: 'builtin:step', kind: 'sfx' },
  { id: 'song', name: 'Song', path: 'song.ogg', kind: 'music' },
]
const WITH_SOUND = { gameSystems: { audio: { enabled: true } }, sounds: SOUNDS }

export default async () => {
  await describe('player options summary', async () => {
    await it('has only the side of the buttons for a silent game in one language', async () => {
      expect(playerOptionsSummary({}, 'en')).toStrictEqual({ always: ['Large letters'], touch: ['Buttons'] })
    })

    await it('names the languages of a game with several by their own names', async () => {
      const languages = { default: 'de', others: ['en'] }
      expect(playerOptionsSummary({ languages }, 'en').always).toStrictEqual([
        'Language (Deutsch, English)',
        'Large letters',
      ])
    })

    await it('lists every row the engine gives, in the language of the editor', async () => {
      const found = playerOptionsSummary(WITH_SOUND, 'de')
      const rows = optionRows({
        options: PLAYER_OPTION_DEFAULTS,
        sounds: new Set(['music', 'sfx']),
        touch: true,
      })
      expect([...found.always, ...found.touch].length).toBe(rows.length)
      expect(found.always).toStrictEqual([
        'Große Schrift',
        'Ton',
        'Lautstärke',
        'Musik',
        'Geräusche',
        'Geräusche als Wörter zeigen',
      ])
      expect(found.touch).toStrictEqual(['Knöpfe'])
    })

    await it('leaves the sounds of a switched-off Sound system out', async () => {
      expect(playerOptionsSummary({ sounds: SOUNDS }, 'en').always).toStrictEqual(['Large letters'])
    })
  })
}
