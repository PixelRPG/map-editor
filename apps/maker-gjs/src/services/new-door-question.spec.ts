import { describe, expect, it } from '@gjsify/unit'
import { type EntityDefinition, type ObjectPlacement, PlaceObjectCommand } from '@pixelrpg/engine'
import { NewDoorQuestion } from './new-door-question.ts'

const DOOR = { id: 'door', name: 'Door', components: [{ type: 'teleport', targetMapId: '' }] }
const SIGN = { id: 'sign', name: 'Sign', components: [{ type: 'dialogue' }] }
const LIBRARY = [DOOR, SIGN] as unknown as EntityDefinition[]

const thing = (id: string, defId = 'door', targetMapId?: string): ObjectPlacement =>
  ({
    id,
    defId,
    layerId: 'l',
    tileX: 1,
    tileY: 1,
    ...(targetMapId ? { overrides: { components: [{ type: 'teleport', targetMapId }] } } : {}),
  }) as unknown as ObjectPlacement

const setup = () => {
  const asked: string[] = []
  const gone: string[] = []
  const map = new Map<string, ObjectPlacement>()
  const question = new NewDoorQuestion({
    library: () => LIBRARY,
    placementNow: (id) => map.get(id) ?? null,
    show: (id) => {
      asked.push(id)
      return { dismiss: () => gone.push(id) }
    },
  })
  const put = (placement: ObjectPlacement, origin?: string): void => {
    const replaced = map.get(placement.id)
    map.set(placement.id, placement)
    question.commandDone(new PlaceObjectCommand({ placement, ...(replaced && { replaced }) }), origin)
    question.thingsChanged()
  }
  return { asked, gone, map, question, put }
}

export default async () => {
  await describe('NewDoorQuestion', async () => {
    await it('asks once about a door that leads nowhere', async () => {
      const { asked, gone, put } = setup()
      put(thing('a'))
      expect(asked).toStrictEqual(['a'])
      // Moved, still without an answer.
      put({ ...thing('a'), tileX: 4 })
      expect(asked).toStrictEqual(['a'])
      expect(gone).toStrictEqual([])
    })

    await it('stays quiet about a copy that leads somewhere, about other things and about what others place', async () => {
      const { asked, put } = setup()
      put(thing('a', 'door', 'house'))
      put(thing('b', 'sign'))
      put(thing('c'), 'peer')
      expect(asked).toStrictEqual([])
    })

    await it('takes the question back once the door has an answer or is gone', async () => {
      const { gone, map, question, put } = setup()
      put(thing('a'))
      put(thing('a', 'door', 'house'))
      expect(gone).toStrictEqual(['a'])
      put(thing('b'))
      map.delete('b')
      question.thingsChanged()
      expect(gone).toStrictEqual(['a', 'b'])
    })

    await it('asks one question about several doors laid at once', async () => {
      const { asked, gone, put } = setup()
      put(thing('a'))
      put(thing('b'))
      expect(asked).toStrictEqual(['a', 'b'])
      expect(gone).toStrictEqual(['a'])
    })
  })
}
