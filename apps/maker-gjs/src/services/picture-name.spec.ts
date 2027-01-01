import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData } from '@pixelrpg/engine'

import { nameHere, nameOfPicture, namesOfLook } from './picture-name.ts'
import type { ProjectStore } from './project-store.ts'

const look = (spriteSetId: string, spriteId: number) => [{ type: 'visual', spriteSetId, spriteId }]
const data = {
  languages: { default: 'en', others: ['de'] },
  entityLibrary: [
    { id: 'hero', name: 'Child', names: { de: 'Kind' }, components: look('people', 0) },
    { id: 'robin', name: 'Robin', components: look('people', 0) },
    {
      id: 'chest',
      name: 'Chest',
      names: { de: 'Truhe' },
      components: look('garden', 1),
      states: [{ id: 'open', components: look('garden', 2) }],
    },
    { id: 'oak', name: 'Oak', names: { de: 'Eiche' }, components: look('garden', 14) },
  ],
  items: [
    { id: 'spoon', name: { en: 'Big spoon', de: 'Großer Löffel' }, icon: { spriteSetId: 'garden', spriteId: 3 } },
  ],
} as unknown as GameProjectData
const sprites = [
  { id: 1, name: 'Box' },
  { id: 2, name: 'Open box' },
  { id: 3, name: 'Spoon' },
  { id: 4, name: 'Oak tree' },
]
const store = {
  data,
  resource: { spriteSets: new Map([['garden', { data: { sprites } }]]) },
} as unknown as Pick<ProjectStore, 'data' | 'resource'>
/** A sheet we ship has names that were translated. */
const translated = (name: string) => (name === 'Open box' ? 'Offene Kiste' : null)
const named = (spriteId: number, locale: string) =>
  nameOfPicture(store, { spriteSetId: 'garden', spriteId }, locale, translated)

export default async () => {
  await describe('what a picture is called', async () => {
    await it('has the name of the thing or the item that looks like it, in the language of the app', async () => {
      expect([named(1, 'de-AT'), named(3, 'de'), named(1, 'en')]).toStrictEqual(['Truhe', 'Großer Löffel', 'Chest'])
      // A language the game does not have.
      expect(named(1, 'fr')).toBe('Chest')
    })

    await it('has the name of the thing that stands on any of its tiles', async () => {
      const tree = { spriteSetId: 'garden', spriteIds: [4, 14], columns: 1 }
      expect(nameOfPicture(store, tree, 'de', translated)).toBe('Eiche')
    })

    await it('has the name of the sheet where nobody looks like it', async () => {
      expect([named(2, 'de'), named(4, 'de'), named(9, 'de')]).toStrictEqual(['Offene Kiste', 'Oak tree', undefined])
    })

    await it('is for a figure the name of everybody who wears it', async () => {
      expect(namesOfLook(data, 'people', 'de')).toStrictEqual(['Kind', 'Robin'])
      // A name somebody gave in the only language they write.
      expect(nameHere({ name: 'Mia' }, {}, 'de')).toBe('Mia')
    })
  })
}
