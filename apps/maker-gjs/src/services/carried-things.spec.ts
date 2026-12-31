import { describe, expect, it } from '@gjsify/unit'
import type { ComponentData, EntityDefinition, GameProjectData, MapData, ObjectPlacement } from '@pixelrpg/engine'

import {
  type CarriedHome,
  carriedRows,
  type CarriedStore,
  carryingRegistry,
  isCarried,
  leavesHole,
  NotCarried,
  setCarried,
  whyNotCarried,
} from './carried-things.ts'
import { PictureKind } from './loose-picture.ts'
import { offeredTemplates } from './entity-templates.ts'
import { SHIPPED_GAMES } from './shipped-games.test-data.ts'

const ON = { carrying: { enabled: true } }
const ALL_ON = { ...ON, economy: { enabled: true }, 'combat-action': { enabled: true } }
const registry = carryingRegistry({ gameSystems: ALL_ON })
const thing = (id: string, ...more: ComponentData[]): EntityDefinition => ({
  id,
  name: id,
  components: [{ type: 'visual', spriteSetId: 'things', spriteId: 1 }, { type: 'collision' }, ...more],
})
/** One like somebody makes in "New thing". */
const madeFrom = (id: string): EntityDefinition => {
  const template = offeredTemplates({ gameSystems: ALL_ON }).find((one) => one.id === id)
  if (!template) throw new Error(`no template ${id}`)
  const components = template.components.map((one) => (one.type === 'visual' ? { ...one, spriteSetId: 'things' } : one))
  return { id, name: id, components, states: template.states, editorData: { template: id } }
}
const TAGS = (words: readonly string[]) => () => words

/** The part of a store that is written through here; `writes` says what went to it. */
function gameWith(library: EntityDefinition[], gameSystems: GameProjectData['gameSystems'] = ON) {
  const data = { id: 'g', name: 'G', entityLibrary: library, gameSystems } as unknown as GameProjectData
  const maps = [
    {
      id: 'wood',
      name: 'Wood',
      objectPlacements: [
        { id: 'a', defId: 'bale', layerId: 'l', tileX: 0, tileY: 0 },
        { id: 'b', defId: 'bale', layerId: 'l', tileX: 1, tileY: 0 },
        { id: 'c', inline: thing('c'), layerId: 'l', tileX: 2, tileY: 0 },
      ],
    } as unknown as MapData,
  ]
  const writes: string[] = []
  const store = {
    data,
    mapDatas: () => maps,
    findEntity: (id: string) => data.entityLibrary?.find((one) => one.id === id) ?? null,
    upsertEntities(edited: EntityDefinition[]) {
      writes.push(`library ${edited.length}`)
      data.entityLibrary = data.entityLibrary?.map((one) => edited.find(({ id }) => id === one.id) ?? one)
      return true
    },
    changePlacement(mapId: string, id: string, change: (now: ObjectPlacement) => ObjectPlacement | null) {
      writes.push(`${mapId} ${id}`)
      const map = maps[0]
      map.objectPlacements = map.objectPlacements?.map((one) => (one.id === id ? (change(one) ?? one) : one))
      return true
    },
    setGameSystemEnabled(id: string, enabled: boolean) {
      writes.push(`${id} ${enabled}`)
      data.gameSystems = { ...data.gameSystems, [id]: { enabled } }
    },
    setGameSystems(next: GameProjectData['gameSystems']) {
      writes.push('systems')
      data.gameSystems = next
    },
  }
  return { store: store as unknown as CarriedStore, data, maps, writes }
}
const at = (id: string): CarriedHome => ({ kind: 'thing', id })

export default async () => {
  await describe('what can be carried', async () => {
    await it('is what stands about and what is only read', async () => {
      expect(whyNotCarried(thing('bale'), registry)).toBe(null)
      expect(whyNotCarried(madeFrom('sign'), registry)).toBe(null)
      expect(whyNotCarried(thing('note', { type: 'dialogue', lines: ['Hi'] }), registry)).toBe(null)
    })

    await it('says of everything else what is in the way', async () => {
      const why = (id: string) => whyNotCarried(madeFrom(id), registry)
      expect(why('npc')).toBe(NotCarried.Somebody)
      expect(why('enemy')).toBe(NotCarried.Enemy)
      expect(why('item')).toBe(NotCarried.PickedUp)
      expect(why('door')).toBe(NotCarried.LeadsAway)
      expect(why('shop')).toBe(NotCarried.Sells)
      expect(why('inn')).toBe(NotCarried.Bed)
      expect(why('lock')).toBe(NotCarried.Opens)
      const lever = { type: 'actions', actions: [{ id: 'a', type: 'set-flag', flag: 'f', value: true }] }
      expect(whyNotCarried(thing('lever', lever), registry)).toBe(NotCarried.DoesSomething)
      expect(whyNotCarried(thing('plate', { type: 'trigger', on: 'walk-onto' }), registry)).toBe(NotCarried.SteppedOn)
      const speaker = { type: 'dialogue', lines: ['Hi'], speaker: 'Mia' }
      expect(whyNotCarried(thing('hidden', speaker), registry)).toBe(NotCarried.DoesSomething)
      const bare = { ...thing('bare'), components: [{ type: 'collision' }] }
      expect(whyNotCarried(bare, registry)).toBe(NotCarried.Unseen)
    })

    await it('is a chest, too, but only once it is open', async () => {
      const { data, maps } = gameWith([madeFrom('chest'), madeFrom('sign')], ALL_ON)
      const rows = carriedRows(data, maps).map(({ thing, whyNot, isLater }) => [thing.id, whyNot, isLater])
      expect(rows.slice(0, 2)).toStrictEqual([
        ['chest', null, true],
        ['sign', null, false],
      ])
    })

    await it('counts the places, has a row for what only one map has, and leaves out what stands nowhere', async () => {
      const start = { ...madeFrom('spawn-point'), id: 'start' }
      const hidden = { ...madeFrom('teleport'), id: 'hidden' }
      const { data, maps } = gameWith([thing('hero'), thing('bale'), thing('pot'), start, hidden])
      data.playerActorId = 'hero'
      const rows = carriedRows(data, maps).map(({ homes: [home], places, mapName }) => [home.id, places, mapName])
      expect(rows).toStrictEqual([
        ['bale', 2, null],
        ['pot', 0, null],
        ['c', 1, 'Wood'],
      ])
    })

    await it('is loose when one bumps into it, and the game neither changes it nor makes it come and go', async () => {
      const flat = { ...thing('flower'), components: [{ type: 'visual', spriteSetId: 'things', spriteId: 1 }] }
      const later = thing('later', { type: 'presence', when: { type: 'flag-is', flag: 'f', equals: true } })
      const house = thing('house')
      house.components[0] = { type: 'visual', spriteSetId: 'houses', spriteId: 1 }
      const window = thing('window')
      window.components[0] = { type: 'visual', spriteSetId: 'houses', spriteId: 2 }
      const { data } = gameWith(
        [thing('bale'), madeFrom('sign'), madeFrom('chest'), flat, later, house, window],
        ALL_ON,
      )
      const kindOf = ({ spriteSetId, spriteId }: { spriteSetId: string; spriteId: number }) =>
        spriteSetId === 'things' ? PictureKind.Alone : spriteId === 1 ? PictureKind.Part : PictureKind.BuiltIn
      const rows = carriedRows(data, [], kindOf).map(({ thing, isLoose, whyNot }) => [thing.id, isLoose, whyNot])
      expect(rows).toStrictEqual([
        ['bale', true, null],
        ['sign', true, null],
        ['chest', false, null],
        ['flower', false, null],
        ['later', false, null],
        ['house', false, NotCarried.PartOfMore],
        ['window', false, null],
      ])
    })

    await it('is one row for those of one map that look the same', async () => {
      const { data, maps } = gameWith([])
      const lamp = (id: string, tileX: number) => ({ id, inline: thing('lamp'), layerId: 'l', tileX, tileY: 5 })
      maps[0].objectPlacements = [lamp('x', 1), lamp('y', 2), { ...lamp('z', 3), inline: thing('other') }]
      const rows = carriedRows(data, maps).map(({ homes, places }) => [homes.map(({ id }) => id).join(), places])
      expect(rows).toStrictEqual([
        ['x,y', 2],
        ['z', 1],
      ])
    })

    await it('is the same as in the run, for everything of the games that come with the app', async () => {
      for (const { project, maps } of SHIPPED_GAMES) {
        for (const { thing, isCarried, whyNot } of carriedRows(project, maps)) {
          const says = `${thing.id}: ${isCarried} ${whyNot}`
          if (isCarried) expect(says).toBe(`${thing.id}: true null`)
        }
      }
    })
  })

  await describe('letting the hero carry things', async () => {
    await it('gives each what it lacks, in one write, and takes it all back', async () => {
      const { store, data, writes } = gameWith([thing('bale'), thing('pot'), madeFrom('lock')])
      const before = structuredClone(data)
      const change = setCarried(store, [at('bale'), at('pot'), at('lock')], true, TAGS([]))
      expect(change?.count).toBe(2)
      expect(writes).toStrictEqual(['library 2'])
      expect(data.entityLibrary?.map((one) => isCarried(one, registry))).toStrictEqual([true, true, false])
      expect(data.entityLibrary?.[0].components.map(({ type }) => type)).toStrictEqual([
        'visual',
        'collision',
        'carriable',
        'trigger',
      ])
      expect(setCarried(store, [at('bale')], true, TAGS([]))).toBe(null)
      change?.undo()
      expect(data).toStrictEqual(before)
    })

    await it('leaves a hole below a sign and a plant, and none below a barrel or a flower pot', async () => {
      const { store, data } = gameWith([madeFrom('sign'), thing('bale')])
      setCarried(store, [at('sign')], true, TAGS([]))
      setCarried(store, [at('bale')], true, TAGS(['nature', 'bush']))
      const leaves = data.entityLibrary?.map(
        ({ components }) => components.find(({ type }) => type === 'carriable')?.leaves,
      )
      expect(leaves).toStrictEqual(['hole', 'hole'])
      const holes = [['prop', 'barrel'], ['prop', 'flower'], ['nature', 'rock'], ['nature', 'flower', 'pot'], []]
      expect(holes.some(leavesHole)).toBe(false)
      expect(leavesHole(['prop', 'sign'])).toBe(true)
    })

    await it('turns carrying on where the game had none, and off again with its undo', async () => {
      const { store, data, writes } = gameWith([thing('bale')], {})
      const change = setCarried(store, [at('bale')], true, TAGS([]))
      expect(change?.turnedOn).toBe(true)
      expect(writes).toStrictEqual(['carrying true', 'library 1'])
      const left = change?.left()
      change?.undo()
      expect(data.gameSystems).toStrictEqual({})
      expect(change?.left() === left).toBe(false)
    })

    await it('says how many are carried now, also those that were given to be carried before the game carried', async () => {
      const { store, data } = gameWith([thing('bale'), thing('pot'), madeFrom('lock')])
      const homes = [at('bale'), at('pot'), at('lock')]
      setCarried(store, homes, true, TAGS([]))
      data.gameSystems = {}
      const again = setCarried(store, homes, true, TAGS([]))
      expect([again?.count, again?.turnedOn]).toStrictEqual([2, true])
      data.gameSystems = {}
      setCarried(store, [at('pot')], false, TAGS([]))
      expect(setCarried(store, homes, true, TAGS([]))?.count).toBe(2)
    })

    await it('changes what only one map has on that map', async () => {
      const { store, maps, writes } = gameWith([])
      const home: CarriedHome = { kind: 'placement', mapId: 'wood', id: 'c' }
      const inline = () => maps[0].objectPlacements?.[2].inline as EntityDefinition
      const change = setCarried(store, [home], true, TAGS([]))
      expect(isCarried(inline(), registry)).toBe(true)
      change?.undo()
      expect(inline()).toStrictEqual(thing('c'))
      expect(writes).toStrictEqual(['wood c', 'wood c'])
    })

    await it('leaves nothing of it behind when it is not to be carried any more', async () => {
      const { store, data } = gameWith([thing('bale')])
      setCarried(store, [at('bale')], true, TAGS([]))
      setCarried(store, [at('bale')], false, TAGS([]))
      expect(data.entityLibrary).toStrictEqual([thing('bale')])
    })
  })
}
