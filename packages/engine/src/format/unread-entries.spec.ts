/** One entry of the project file that does not read costs that entry, and is still there after a save. */

import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '../types/data/index.ts'
import { GameProjectFormat } from './GameProjectFormat.ts'
import { migrateMapItems } from './migrate-items.ts'
import { dropStandIns, unreadEntriesOf, unreadNameOf } from './unread-entries.ts'

const person = (id: string, name: string) => ({ id, name, components: [{ type: 'visual', spriteSetId: 'people' }] })
const BROKEN_PERSON = { id: 'pip', name: 'Pip', components: 'gone' }
const HALF_A_PERSON = { id: 'mo' }
const BROKEN_SOUND = { id: 'bell' }
const BROKEN_ITEM = { id: 'key', name: 7 }

const file = () => ({
  version: '1.0.0',
  id: 'game',
  name: 'Game',
  startup: { initialMapId: 'm' },
  maps: [{ id: 'm', path: './maps/m.json', type: 'map' }],
  spriteSets: [],
  entityLibrary: [
    person('tom', 'Tom'),
    BROKEN_PERSON,
    person('mira', 'Mira'),
    HALF_A_PERSON,
    person('tom', 'Tom again'),
  ],
  sounds: [BROKEN_SOUND],
  items: [BROKEN_ITEM],
})

export default async () => {
  await describe('a project file with entries that do not read', async () => {
    await it('opens with all the others', async () => {
      const data = GameProjectFormat.open(JSON.stringify(file()))
      expect(data.entityLibrary?.map(({ name }) => name)).toStrictEqual(['Tom', 'Mira'])
      expect(data.sounds).toStrictEqual([])
      expect(unreadEntriesOf(data).map(unreadNameOf)).toStrictEqual(['Pip', 'mo', 'Tom again', 'bell', 'key'])
    })

    await it('is saved with every one of them in its place', async () => {
      const data = GameProjectFormat.open(JSON.stringify(file()))
      expect(JSON.parse(GameProjectFormat.serialize(data))).toStrictEqual(file())
      data.entityLibrary?.push(person('olaf', 'Olaf') as never)
      const saved = JSON.parse(GameProjectFormat.serialize({ ...data })) as ReturnType<typeof file>
      expect(saved.entityLibrary).toStrictEqual([...file().entityLibrary, person('olaf', 'Olaf')])
      expect(saved.sounds).toStrictEqual([BROKEN_SOUND])
    })

    await it('does not declare an item anew that a map names and the file still has', async () => {
      const data = GameProjectFormat.open(JSON.stringify(file()))
      const chest = { id: 'c', name: 'Chest', components: [{ type: 'item', itemId: 'key' }] }
      const map = { objectPlacements: [{ id: 'p', tileX: 0, tileY: 0, inline: chest }] } as unknown as MapData
      migrateMapItems(data, map)
      expect(data.items?.map(({ id }) => id)).toStrictEqual(['key'])
      dropStandIns(data)
      expect(JSON.parse(GameProjectFormat.serialize(data)).items).toStrictEqual([BROKEN_ITEM])
    })

    await it('is still refused where a file is checked and not opened', async () => {
      expect(() => GameProjectFormat.deserialize(JSON.stringify(file()))).toThrow()
    })
  })
}
