import { BUILT_IN_COMMANDS } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { commandWords } from './undo-words.ts'

export default async () => {
  await describe('commandWords', async () => {
    await it('has words for every built-in command', async () => {
      const silent = Object.entries(BUILT_IN_COMMANDS)
        .map(([, factory]) => factory({}))
        .filter((command) => !commandWords(command))
        .map((command) => command.kind)
      expect(silent).toStrictEqual([])
    })

    await it('says what the brush did', async () => {
      expect(commandWords({ kind: 'tile.cells', payload: { label: { verb: 'erase' } } })).toBe('Erase')
    })

    await it('tells a new thing from one that moved and one that changed', async () => {
      const placement = { id: 'a', tileX: 1, tileY: 1 }
      const say = (replaced?: object) => commandWords({ kind: 'object.place', payload: { placement, replaced } })
      expect(say()).toBe('Place thing')
      expect(say({ ...placement, tileX: 2 })).toBe('Move thing')
      expect(say({ ...placement, overrides: {} })).toBe('Change thing')
    })

    await it('tells a stop of a round that was set from one that was taken away', async () => {
      const stops = (count: number) => ({
        id: 'a',
        tileX: 1,
        tileY: 1,
        overrides: {
          components: [
            { type: 'npc-route', waypoints: Array.from({ length: count }, (_, i) => ({ tileX: i, tileY: 0 })) },
          ],
        },
      })
      const say = (before: number, after: number) =>
        commandWords({ kind: 'object.place', payload: { placement: stops(after), replaced: stops(before) } })
      expect([say(0, 1), say(2, 3), say(3, 2), say(1, 0)]).toStrictEqual([
        'Set stop',
        'Set stop',
        'Remove stop',
        'Remove stop',
      ])
      expect(say(0, 3)).toBe('Change round')
      expect(say(2, 2)).toBe('Change thing')
    })

    await it('says nothing for a kind it does not know', async () => {
      expect(commandWords({ kind: 'no.such', payload: {} })).toBeNull()
    })
  })
}
