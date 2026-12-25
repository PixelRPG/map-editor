import { describe, expect, it } from '@gjsify/unit'
import { mergeCharacterIntoEntity } from '../entity/convert.ts'
import type { ActionData, EntityDefinition } from '../types/data/index.ts'
import { renamedThing } from './rename-thing.ts'

const say = (id: string, speaker: unknown) => ({ id, type: 'show-text', text: 'Pip', speaker }) as ActionData

const pip = (): EntityDefinition => ({
  id: 'npc-1',
  name: 'Pip',
  components: [
    { type: 'dialogue', lines: ['I am Pip'], speaker: 'Pip' },
    {
      type: 'actions',
      actions: [
        say('a', '???'),
        // biome-ignore lint/suspicious/noThenProperty: `then` is the format of an `if`
        { id: 'b', type: 'if', condition: { type: 'has-item', itemId: 'bell' }, then: [say('c', 'Pip')] },
      ],
    },
  ],
  states: [{ components: [{ type: 'dialogue', lines: [], speaker: { en: 'Pip', de: 'Piep' } }] }] as never,
})

export default async () => {
  await describe('renamedThing', async () => {
    await it('speaks under the new name, in every branch and state', async () => {
      const def = pip()
      const now = JSON.parse(JSON.stringify(renamedThing(def, 'Pippa')))
      expect(now.name).toBe('Pippa')
      expect(now.components[0]).toStrictEqual({ type: 'dialogue', lines: ['I am Pip'], speaker: 'Pippa' })
      expect(now.components[1].actions[1].then[0].speaker).toBe('Pippa')
      expect(now.states[0].components[0].speaker).toStrictEqual({ en: 'Pippa', de: 'Piep' })
      expect(def).toStrictEqual(pip())
    })

    await it('leaves a speaker who was called something else', async () => {
      const now = JSON.parse(JSON.stringify(renamedThing(pip(), 'Pippa')))
      expect(now.components[1].actions[0].speaker).toBe('???')
    })

    await it('is what a new name of a character does too', async () => {
      const now = mergeCharacterIntoEntity(pip(), { id: 'npc-1', name: 'Pippa', spriteSetId: 'people' } as never)
      expect(now.name).toBe('Pippa')
      expect(now.components.find(({ type }) => type === 'dialogue')?.speaker).toBe('Pippa')
    })
  })
}
