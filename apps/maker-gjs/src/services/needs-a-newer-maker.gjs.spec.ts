/** Somebody in the library who can do what only a newer maker knows stays whole: in the game, in its file and at every friend. */

import { describe, expect, it } from '@gjsify/unit'
import { type EntityDefinition, projectDigest } from '@pixelrpg/engine'

import { readBinaryFile } from './file-io.ts'
import type { Person } from './random-game.test-data.ts'
import { openAgain, Two } from './two-people.test-data.ts'

const granny = (n: number, name = 'Granny'): EntityDefinition => ({
  id: 'granny',
  name,
  components: [
    { type: 'visual', spriteSetId: 'people', spriteId: 0 },
    { type: 'of-tomorrow', n },
  ],
})

const inGame = ({ store }: Person) => store.data?.entityLibrary?.filter(({ id }) => id === 'granny')

function inFile({ store }: Person): unknown[] {
  const bytes = readBinaryFile(store.resource?.path ?? '')
  const { entityLibrary } = JSON.parse(new TextDecoder().decode(bytes ?? undefined)) as {
    entityLibrary: EntityDefinition[]
  }
  return entityLibrary.filter(({ id }) => id === 'granny')
}

const allOf = (people: readonly Person[], now: EntityDefinition[]) => {
  for (const one of people) expect([inGame(one), inFile(one)]).toStrictEqual([now, now])
  expect(new Set(people.map(({ store }) => store.data && projectDigest(store.data))).size).toBe(1)
}

export default async () => {
  await describe('somebody who needs a newer maker', async () => {
    await it('is at a friend who builds along and at one who comes later, and every edit of them is', async () => {
      const two = await Two.meet(2)
      const { host, guest } = two
      host.store.upsertEntity(granny(1), 'objects')
      await two.quiet()
      allOf([host, guest], [granny(1)])

      const later = await two.joined()
      const all = [host, guest, later]
      await two.quiet()
      allOf(all, [granny(1)])

      host.store.upsertEntity(granny(2), 'objects', granny(1))
      await two.quiet()
      allOf(all, [granny(2)])
      later.store.upsertEntity(granny(2, 'Grandma'), 'objects', granny(2))
      await two.quiet()
      allOf(all, [granny(2, 'Grandma')])

      guest.store.removeEntity('granny', 'objects')
      await two.quiet()
      allOf(all, [])
      guest.store.upsertEntity(granny(3), 'objects')
      await two.quiet()
      allOf(all, [granny(3)])
    })

    await it('is there once after the game was opened again, however often it is saved', async () => {
      const two = await Two.meet()
      const { host, guest } = two
      guest.store.upsertEntity(granny(1), 'objects')
      await two.quiet()
      await openAgain(host)
      allOf([host], [granny(1)])
      for (const name of ['One', 'Two', 'Three']) {
        host.store.renameProject(name)
        allOf([host], [granny(1)])
      }
      host.store.upsertEntity(granny(1, 'Oma'), 'objects', granny(1))
      allOf([host], [granny(1, 'Oma')])
    })
  })
}
