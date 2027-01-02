import { describe, expect, it } from '@gjsify/unit'

import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import type { GameProjectData, ItemDefinition } from '../types/index.ts'
import { classifyOp } from './op-category.ts'
import {
  applyItemRemove,
  applyItemUpsert,
  createItemRemoveOp,
  createItemUpsertOp,
  isProjectOp,
  ITEM_REMOVE_KIND,
  ITEM_UPSERT_KIND,
} from './project-operations.ts'

const potion: ItemDefinition = { id: 'potion', name: { en: 'Potion', de: 'Trank' }, kind: 'thing', price: 5, stack: 10 }

function project(items?: ItemDefinition[]): GameProjectData {
  return {
    id: 'p',
    name: 'P',
    version: '1',
    spriteSets: [],
    maps: [],
    startup: { initialMapId: 'm' },
    items,
  } as unknown as GameProjectData
}

export default async () => {
  await describe('item.upsert / item.remove', async () => {
    await it('build project ops recognised by isProjectOp and classified as project', async () => {
      const up = createItemUpsertOp({ peerId: 'p1', seq: 1, item: potion })
      const rm = createItemRemoveOp({ peerId: 'p1', seq: 2, itemId: potion.id })
      expect(up.kind).toBe(ITEM_UPSERT_KIND)
      expect(up.kind).toBe('__project/item.upsert')
      expect(rm.kind).toBe(ITEM_REMOVE_KIND)
      expect(rm.kind).toBe('__project/item.remove')
      expect(isProjectOp(up)).toBe(true)
      expect(classifyOp(rm)).toBe('project')
    })

    await it('upsert creates, then replaces by id, survives a JSON wire round trip, and applied twice changes nothing', async () => {
      const data = project()
      const wire = JSON.parse(JSON.stringify(createItemUpsertOp({ peerId: 'p', seq: 1, item: potion }))) as ReturnType<
        typeof createItemUpsertOp
      >
      applyItemUpsert(data, wire.payload.item)
      applyItemUpsert(data, wire.payload.item)
      expect(data.items).toStrictEqual([potion])
      applyItemUpsert(data, { ...potion, kind: 'key' })
      expect(data.items).toStrictEqual([{ ...potion, kind: 'key' }])
    })

    await it('an item that is gone in a run is in no file of a game', async () => {
      const file = { ...project(), maps: [{ id: 'm', name: 'M', path: 'maps/m.json', type: 'map' }] }
      const opened = GameProjectFormat.open(
        JSON.stringify({ ...file, items: [potion, { ...potion, id: 'old', isGone: true }] }),
      )
      expect(opened.items).toStrictEqual([potion])
    })

    await it('a peer sending a malformed entry changes nothing', async () => {
      const data = project([potion])
      for (const bad of [
        null,
        'x',
        { ...potion, id: 'No Good' },
        { ...potion, name: ' ' },
        // Only the project of a run says that of one.
        { ...potion, isGone: true },
        { ...potion, kind: 'weapon' },
        { ...potion, price: -2 },
        { ...potion, stack: 0 },
      ]) {
        expect(applyItemUpsert(data, bad)).toBe(null)
      }
      expect(data.items).toStrictEqual([potion])
    })

    await it('remove drops by id, applied twice is a no-op, unknown id is false', async () => {
      const data = project([potion])
      expect(applyItemRemove(data, 'potion')).toBe(true)
      expect(data.items).toStrictEqual([])
      expect(applyItemRemove(data, 'potion')).toBe(false)
      expect(applyItemRemove(project(), 'potion')).toBe(false)
    })
  })
}
