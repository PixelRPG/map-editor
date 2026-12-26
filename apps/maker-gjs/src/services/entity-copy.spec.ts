import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition } from '@pixelrpg/engine'

import { copiedName, copyEntity } from './entity-copy.ts'

const nils: EntityDefinition = {
  id: 'nils',
  name: 'Nils',
  components: [
    { type: 'visual', spriteSetId: 's', spriteId: 3 },
    {
      type: 'actions',
      actions: [
        // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
        { id: 'a', type: 'if', condition: { type: 'talked-to', entityId: 'nils' }, then: [] },
        // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
        { id: 'b', type: 'if', condition: { type: 'talked-to', entityId: 'ann' }, then: [] },
        {
          id: 'c',
          type: 'if',
          condition: { type: 'answered', askedBy: { kind: 'thing', id: 'nils' }, askId: 'q', optionId: 'yes' },
          // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
          then: [],
        },
      ],
    },
  ],
}

function rig() {
  let library = [nils]
  const maps: string[] = []
  const store = {
    data: null,
    entities: () => library,
    findEntity: (id: string) => library.find((entity) => entity.id === id) ?? null,
    takenThingIds: () => new Set(library.map(({ id }) => id)),
    idMark: () => undefined,
    upsertEntity: (entity: EntityDefinition) => {
      library = [...library.filter(({ id }) => id !== entity.id), entity]
    },
    removeEntity: (id: string) => {
      library = library.filter((entity) => entity.id !== id)
      return true
    },
    mapsWith: () => maps,
  }
  return { store: store as unknown as Parameters<typeof copyEntity>[0], library: () => library, maps }
}

export default async () => {
  await describe('the copy of a character or a thing', async () => {
    await it('has everything but the name, and asks about itself where the first did', async () => {
      const { store, library } = rig()
      const made = copyEntity(store, 'nils', 'Olaf')
      const [first, second] = library()
      expect(first).toStrictEqual(nils)
      expect([second.id, second.name]).toStrictEqual([made?.id, 'Olaf'])
      const expected = JSON.stringify(nils.components)
        .replace('"entityId":"nils"', `"entityId":"${made?.id}"`)
        .replace('"kind":"thing","id":"nils"', `"kind":"thing","id":"${made?.id}"`)
      expect(JSON.stringify(second.components)).toBe(expected)
    })

    await it('goes with one Undo, and stays once it was changed or stands on a map', async () => {
      const { store, library, maps } = rig()
      const offer = copyEntity(store, 'nils', 'Olaf')?.offer
      const was = offer?.left()
      maps.push('harbour')
      expect(offer?.left() === was).toBe(false)
      maps.pop()
      expect(offer?.left() === was).toBe(true)
      offer?.undo()
      expect(library()).toStrictEqual([nils])
    })

    await it('is offered a name of its own', async () => {
      const { store } = rig()
      expect(copiedName(store, 'nils', 'Copy of %s')).toBe('Copy of Nils')
      copyEntity(store, 'nils', 'Copy of Nils')
      expect(copiedName(store, 'nils', 'Copy of %s')).toBe('Copy of Nils 2')
    })

    await it('is nothing for somebody who is gone', async () => {
      expect(copyEntity(rig().store, 'eve', 'Eve')).toBeNull()
    })
  })
}
