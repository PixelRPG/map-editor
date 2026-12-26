import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { textsWithOldName } from './old-name-in-words.ts'
import type { NamesStore, Renamed } from './same-name.ts'

const says = (id: string, name: string, ...lines: unknown[]) => ({
  id,
  name,
  components: [{ type: 'dialogue', speaker: 'Jonte', lines }],
})

/** Somebody who was Jonte and is `now`, and what everybody says. */
const count = (now: string, lines: unknown[], others: unknown[] = [], before = 'Jonte') => {
  const data = {
    id: 'g',
    name: 'G',
    languages: { default: 'en', others: ['de'] },
    entityLibrary: [says('smith', now), says('sign', 'Sign', ...lines), ...others],
    items: [],
  } as unknown as GameProjectData
  const placement = { id: 'p', layerId: 'l', tileX: 0, tileY: 0, defId: 'sign' }
  const maps = [{ id: 'm', objectPlacements: [placement] }] as unknown as MapData[]
  const store = {
    data,
    mapDatas: () => maps,
    findEntity: (id: string) => data.entityLibrary?.find((one) => one.id === id) ?? null,
    items: () => [],
  } as unknown as NamesStore
  const renamed: Renamed = { holder: { kind: 'thing', id: 'smith' }, own: before, before }
  return textsWithOldName(store, renamed)
}

export default async () => {
  await describe('textsWithOldName', async () => {
    await it('counts the words of others that say the old name, in every language', async () => {
      expect(count('Ole', ['Jonte stands at the gate.', 'Hello!', "That is Jonte's hat."])).toBe(2)
      expect(count('Ole', [{ en: 'He is there.', de: 'Das ist Jontes Hut.' }])).toBe(1)
    })

    await it('means the whole word, whatever is in the name', async () => {
      expect(count('Ole', ['Jontenland', 'jonte'])).toBe(0)
      expect(count('Ole', ['Ask Mr. X (old).', 'Ask Mra X'], [], 'Mr. X (old)')).toBe(1)
    })

    await it('is quiet while somebody is called so, and where the new name has the old one in it', async () => {
      const lines = ['Jonte stands at the gate.']
      expect(count('Ole', lines, [says('other', 'Jonte')])).toBe(0)
      expect(count('Jonte', lines)).toBe(0)
      expect(count('Old Jonte', lines)).toBe(0)
    })
  })
}
