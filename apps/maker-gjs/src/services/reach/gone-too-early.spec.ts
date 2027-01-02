import { describe, expect, it } from '@gjsify/unit'
import type {
  ActionData,
  ComponentData,
  Condition,
  EntityDefinition,
  GameProjectData,
  MapResource,
} from '@pixelrpg/engine'

import { atOnce } from './can-be-finished.ts'
import { goneFinding } from './gone-finding.ts'
import { type GoneTooEarly, goneTooEarly } from './gone-too-early.ts'
import { readWorld } from './reach-world.ts'

type Step = Record<string, unknown>
const on = (mode: string): ComponentData => ({ type: 'trigger', on: mode })
const steps = (list: Step[]) => list.map((step, i) => ({ id: `${step.type}${i}`, ...step })) as ActionData[]
const does = (...list: Step[]) => ({ type: 'actions', actions: steps(list) }) as ComponentData
const talks = (...list: Step[]): Pick<EntityDefinition, 'components'> => ({
  components: [on('action-button'), does(...list)],
})
const has = (itemId: string): Condition => ({ type: 'has-item', itemId })
const give: Step = { type: 'give-item', itemId: 'key' }
const leave: Step = { type: 'go-away', target: 'this' }
const when = (condition: Condition, then: Step[], otherwise?: Step[]): Step => ({
  type: 'if',
  condition,
  // biome-ignore lint/suspicious/noThenProperty: the action's own word for its first list
  then: steps(then),
  ...(otherwise && { otherwise: steps(otherwise) }),
})
const ask = (yes: Step[], no: Step[]): Step => ({
  type: 'ask',
  options: [
    { id: 'yes', actions: steps(yes) },
    { id: 'no', actions: steps(no) },
  ],
})
const gate = (itemId = 'key'): Pick<EntityDefinition, 'components' | 'states'> => ({
  components: [{ type: 'collision' }, on('action-button')],
  states: [{ id: 'open', when: has(itemId), components: [{ type: 'collision', blocking: false }] }],
})
const flags = [{ id: 'f', name: 'f', kind: 'yes-no', scope: 'game', initial: false }]

type Kind = Pick<EntityDefinition, 'components'> & Partial<EntityDefinition>

/** One row of letters, each the thing of that name; `S` is the start, `G` a gate for the key. */
function gameOf(row: string, things: Record<string, Kind>, more: Partial<GameProjectData> = {}) {
  const kinds: Record<string, Kind> = { S: { components: [{ type: 'spawn-point' }] }, G: gate(), ...things }
  const entityLibrary = Object.entries(kinds).map(([id, kind]) => ({ id, name: id, ...kind }))
  const objectPlacements = [...row].flatMap((letter, x) =>
    letter in kinds ? [{ id: `p${letter}`, defId: letter, tileX: x, tileY: 0 }] : [],
  )
  const mapData = { id: 'one', name: 'Meadow', columns: row.length, rows: 1, layers: [], objectPlacements }
  const map = { mapData, tileMaps: () => [], getSpriteSetResource: () => undefined } as unknown as MapResource
  const project = {
    ...{ startup: { initialMapId: 'one' }, maps: [{ id: 'one' }], entityLibrary, flags },
    items: ['key', 'cake'].map((id) => ({ id, name: id, kind: 'key' })),
    ...more,
  } as unknown as GameProjectData
  return { project, map, world: atOnce(readWorld({ project, maps: [map] })) }
}
function find(...game: Parameters<typeof gameOf>) {
  const { project, map, world } = gameOf(...game)
  const gone = world ? atOnce(goneTooEarly(world)) : []
  return { gone, row: goneFinding(gone, { project, maps: map.mapData ? [map.mapData] : [], characterIds: [] }) }
}
const short = (gone: readonly GoneTooEarly[]) =>
  gone.map(({ giver, itemId, sender }) => `${giver.owner.id} has ${itemId}, sent by ${sender.owner.id}`).join()
/** What is told of somebody with these steps, beside the start and a gate that needs the key. */
const of = (...list: Step[]) => short(find('.XS.G', { X: talks(...list) }).gone)

export default async () => {
  await describe('who may be gone too early', async () => {
    const TOLD = 'X has key, sent by X'

    await it('goes away at the end of a talk that did not give it', async () => {
      expect(of(when(has('cake'), [give]), leave)).toBe(TOLD)
      expect(of(when(has('cake'), [give], [{ type: 'show-text' }]), leave)).toBe(TOLD)
      expect(of(ask([give], []), leave)).toBe(TOLD)
      expect(of(ask([give, leave], [leave]))).toBe(TOLD)
      expect(of(ask([give], [leave, { type: 'stop' }]), give)).toBe(TOLD)
    })

    await it('is nobody who gives it on every way out', async () => {
      expect(of(give, leave)).toBe('')
      // The list goes on without them.
      expect(of(leave, give)).toBe('')
      expect(of(when(has('cake'), [give, leave], [{ type: 'show-text' }]))).toBe('')
      expect(of(ask([give, leave], []))).toBe('')
      expect(of(ask([give, leave], [{ type: 'stop' }]), leave)).toBe('')
      expect(of(when(has('cake'), [give]))).toBe('')
      expect(of(when(has('cake'), [give]), { type: 'friend-join', target: 'this' })).toBe('')
    })

    await it('is nobody where the game decides, and not the hero', async () => {
      // They may go only once they have given it.
      expect(of(when({ flag: 'f' }, [leave], [give]))).toBe('')
      expect(of(when({ flag: 'f' }, [give]), leave)).toBe('')
      expect(of(when({ flag: 'f' }, [leave, { type: 'stop' }]), when(has('cake'), [give]))).toBe('')
      // Both ways come out the same.
      expect(of(when({ flag: 'f' }, [leave], [leave]), when(has('cake'), [give]))).toBe(TOLD)
    })

    await it('is sent away by somebody else the hero can go to first', async () => {
      const Y = talks({ type: 'go-away', target: 'placement', targetPlacementId: 'pX' })
      const { gone, row } = find('YS.X.G', { X: talks(give), Y })
      expect(short(gone)).toBe('X has key, sent by Y')
      expect(row?.fact.kind === 'gone-too-early' && [row.fact.name, row.fact.itemName, row.fact.sender]).toStrictEqual([
        'X',
        'key',
        'Y',
      ])
      expect(row?.severity).toBe('hint')
      expect(row?.link).toStrictEqual({
        action: 'win.focus-placement',
        target: ['one', 'pY'],
        row: { kind: 'step', place: { path: [], action: 'go-away0' } },
      })
      // Behind the gate it is too late to lose it, and on one's own way nobody can be sure.
      expect(short(find('XS.G.Y', { X: talks(give), Y }).gone)).toBe('')
      const plate = { components: [on('walk-onto'), ...Y.components.slice(1)] }
      expect(short(find('XS.YG', { X: talks(give), Y: plate }).gone)).toBe('')
    })

    await it('is nobody whose gift nobody needs, or somebody else has as well', async () => {
      const X = talks(when(has('cake'), [give]), leave)
      expect(short(find('XS', { X }).gone)).toBe('')
      expect(short(find('XS.Z.G', { X, Z: talks(give) }).gone)).toBe('')
      expect(short(find('XSK.G', { X, K: { components: [{ type: 'item', itemId: 'key' }] } }).gone)).toBe('')
    })

    await it('is nobody a scene may have been with before, or who is there only at times', async () => {
      const X = talks(when(has('cake'), [give]), leave)
      const Z = { components: [on('auto'), does({ type: 'give-item', itemId: 'cake' })] }
      expect(short(find('XS.Z.G', { X, Z }).gone)).toBe('')
      const at = { components: [...X.components, { type: 'presence', when: { flag: 'f' } }] }
      expect(short(find('XS..G', { X: at }).gone)).toBe('')
      const changes: Kind = { ...X, states: [{ id: 's', when: { flag: 'f' }, components: [does(give)] }] }
      expect(short(find('XS..G', { X: changes }).gone)).toBe('')
      // The cake is in the way, so they have it by then.
      const cake = { components: [on('walk-onto'), { type: 'item', itemId: 'cake' }] }
      expect(short(find('X.CS.G', { X, C: cake }).gone)).toBe('')
    })

    await it('leaves in a routine, too', async () => {
      const routines = [{ id: 'bye', name: 'Bye', actions: steps([leave]) }]
      const X = talks(when(has('cake'), [give]), { type: 'call-routine', routineId: 'bye' })
      const { gone, row } = find('XS..G', { X }, { routines } as never)
      expect(short(gone)).toBe(TOLD)
      expect(row?.link?.action).toBe('win.edit-routine')
    })

    await it('hands over between the items, so that a game with many holds nobody up', async () => {
      const pieces = (count: number) => {
        const items = Array.from({ length: count }, (_, i) => ({ id: i ? `i${i}` : 'key', name: 'i', kind: 'key' }))
        const { world } = gameOf('.XS.G', { X: talks(give, leave) }, { items } as never)
        return world ? [...goneTooEarly(world)].length : 0
      }
      expect(pieces(41) - pieces(1)).toBe(40)
    })

    await it('is through at once with routines that call each other again and again', async () => {
      const call = (routineId: string): Step => ({ type: 'call-routine', routineId })
      const routines = Array.from({ length: 25 }, (_, i) => ({
        id: `r${i}`,
        name: `R${i}`,
        actions: steps(i === 24 ? [{ type: 'show-text' }] : [call(`r${i + 1}`), call(`r${i + 1}`)]),
      }))
      const began = Date.now()
      const { gone } = find('XS..G', { X: talks(when(has('cake'), [give]), call('r0'), leave) }, { routines } as never)
      expect(Date.now() - began < 2000).toBe(true)
      // What was not read to its end is not told.
      expect(short(gone)).toBe('')
    })
  })
}
