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

    await it('says nothing for a kind it does not know', async () => {
      expect(commandWords({ kind: 'no.such', payload: {} })).toBeNull()
    })
  })
}
