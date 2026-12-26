import { describe, expect, it } from '@gjsify/unit'
import {
  type EntityDefinition,
  type MapData,
  type ObjectPlacement,
  PaintCellsCommand,
  PlaceObjectCommand,
} from '@pixelrpg/engine'
import { type DoneHow, NewDoorQuestion } from './new-door-question.ts'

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

const map = (id: string, objectPlacements: ObjectPlacement[]): MapData =>
  ({ id, objectPlacements }) as unknown as MapData

const setup = ({ room = true, others = [] as MapData[] } = {}) => {
  const asked: string[] = []
  const gone: string[] = []
  const things = new Map<string, ObjectPlacement>()
  const hand = { emptied: 0 }
  const question = new NewDoorQuestion({
    library: () => LIBRARY,
    maps: () => [...others, map('here', [...things.values()])],
    placementNow: (id) => things.get(id) ?? null,
    hasRoomToOffer: () => room,
    show: (id, about) => {
      asked.push(`${id}: ${about}`)
      return { dismiss: () => gone.push(id) }
    },
    emptyTheHand: () => hand.emptied++,
  })
  const put = (placement: ObjectPlacement, how: DoneHow = {}): void => {
    const replaced = things.get(placement.id)
    things.set(placement.id, placement)
    question.commandDone(new PlaceObjectCommand({ placement, ...(replaced && { replaced }) }), how)
    question.thingsChanged()
  }
  return { asked, gone, things, hand, question, put }
}

const WALLS = new PaintCellsCommand({ layerId: 'l', label: { verb: 'stamp' }, cells: [] })

export default async () => {
  await describe('NewDoorQuestion', async () => {
    await it('asks once about a door that leads nowhere', async () => {
      const { asked, gone, put } = setup()
      put(thing('a'))
      expect(asked).toStrictEqual(['a: leads-nowhere'])
      // Moved, still without an answer.
      put({ ...thing('a'), tileX: 4 })
      expect(asked.length).toBe(1)
      expect(gone).toStrictEqual([])
    })

    await it('stays quiet about a door that leads somewhere, about other things and about what others place', async () => {
      const { asked, put } = setup()
      put(thing('a', 'door', 'house'))
      put(thing('b', 'sign'))
      put(thing('c'), { origin: 'peer' })
      expect(asked).toStrictEqual([])
    })

    await it('takes the question back once the door has an answer or is gone', async () => {
      const { gone, things, question, put } = setup()
      put(thing('a'))
      put(thing('a', 'door', 'house'))
      expect(gone).toStrictEqual(['a'])
      put(thing('b'))
      things.delete('b')
      question.thingsChanged()
      expect(gone).toStrictEqual(['a', 'b'])
    })

    await it('asks one question about several doors laid at once', async () => {
      const { asked, gone, put } = setup()
      put(thing('a'), { partOf: WALLS })
      put(thing('b'), { partOf: WALLS })
      expect(asked).toStrictEqual(['a: leads-nowhere', 'b: leads-nowhere'])
      expect(gone).toStrictEqual(['a'])
    })

    await it('says of a copied house that its door leads into the same room', async () => {
      const { asked, gone, put } = setup()
      put(thing('first', 'door', 'house'))
      put(thing('copy', 'door', 'house'), { partOf: WALLS })
      expect(asked).toStrictEqual(['copy: same-room'])
      put(thing('copy', 'door', 'room of its own'))
      expect(gone).toStrictEqual(['copy'])
    })

    await it('knows the first house on another map too', async () => {
      const { asked, put } = setup({ others: [map('village', [thing('first', 'door', 'house')])] })
      put(thing('copy', 'door', 'house'), { partOf: WALLS })
      expect(asked).toStrictEqual(['copy: same-room'])
    })

    await it('says nothing of a copy where there is no room to offer', async () => {
      const { asked, put } = setup({ room: false })
      put(thing('first', 'door', 'house'))
      put(thing('copy', 'door', 'house'), { partOf: WALLS })
      expect(asked).toStrictEqual([])
    })

    await it('goes once something else is done, but not for the rest of its own step or a friend', async () => {
      const { gone, question, put } = setup()
      put(thing('a'), { partOf: WALLS })
      question.commandDone(WALLS, { partOf: WALLS })
      question.commandDone(WALLS, { origin: 'peer' })
      expect(gone).toStrictEqual([])
      question.commandDone(WALLS)
      expect(gone).toStrictEqual(['a'])
    })

    await it('empties the hand after a house, and not after a redo or a tree', async () => {
      const { hand, question, put } = setup()
      question.commandDone(WALLS)
      put(thing('sign', 'sign'), { partOf: WALLS })
      put(thing('again'), { partOf: WALLS, redo: true })
      expect(hand.emptied).toBe(0)
      put(thing('a', 'door', 'house'), { partOf: WALLS })
      expect(hand.emptied).toBe(1)
    })
  })
}
