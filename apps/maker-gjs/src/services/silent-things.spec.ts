import { describe, expect, it } from '@gjsify/unit'
import {
  type ComponentData,
  type EntityDefinition,
  type GameProjectData,
  type MapData,
  validateEntityDefinition,
} from '@pixelrpg/engine'

import blankStarter from '../../../../games/blank-starter/game-project.json' with { type: 'json' }
import blankScene from '../../../../games/blank-starter/maps/blank-scene.json' with { type: 'json' }
import zeldaLike from '../../../../games/zelda-like/game-project.json' with { type: 'json' }
import kokiri from '../../../../games/zelda-like/maps/kokiri-forest.json' with { type: 'json' }
import { ENTITY_TEMPLATES } from './entity-templates.ts'
import { mendSilent, silentThings } from './silent-things.ts'

const WORDS = { type: 'dialogue', lines: ['Woof!'] }
const JOINS = { type: 'actions', actions: [{ id: 'a', type: 'friend-join', target: 'this' }] }
const BUTTON = { type: 'trigger', on: 'action-button' }

const thing = (id: string, components: ComponentData[], states?: EntityDefinition['states']): EntityDefinition => ({
  id,
  name: id.toUpperCase(),
  components,
  ...(states && { states }),
})

const game = (...entityLibrary: EntityDefinition[]) =>
  ({ entityLibrary, playerActorId: 'hero', gameSystems: {} }) as unknown as GameProjectData

const place = (id: string, defId: string, ...components: ComponentData[]) => ({
  id,
  layerId: 'l',
  tileX: 0,
  tileY: 0,
  defId,
  ...(components.length > 0 && { overrides: { components } }),
})
const map = (...objectPlacements: ReturnType<typeof place>[]) =>
  ({ id: 'wood', objectPlacements }) as unknown as MapData

function storeOf(data: GameProjectData) {
  const written: string[] = []
  const store = {
    data,
    upsertEntity(entity: EntityDefinition) {
      written.push(entity.id)
      data.entityLibrary = data.entityLibrary?.map((known) => (known.id === entity.id ? entity : known))
    },
  }
  return { store: store as unknown as Parameters<typeof mendSilent>[0], written }
}

/** What is found, those of the library by their names. */
const named = (...input: Parameters<typeof silentThings>) => {
  const { library, placed } = silentThings(...input)
  return { library: library.map(({ name }) => name), placed }
}

export default async () => {
  await describe('things nothing ever starts', async () => {
    await it('are those with words or actions and no trigger, also when the words are in a state', async () => {
      const data = game(
        thing('hero', [WORDS]),
        thing('dog', [WORDS]),
        thing('cat', [JOINS]),
        thing('door', [], [{ id: 'open', components: [JOINS] }]),
        thing('ann', [WORDS, BUTTON]),
        thing('stone', []),
      )
      expect(named(data, [])).toStrictEqual({ library: ['DOG', 'CAT', 'DOOR'], placed: [] })
    })

    await it('are none that wait for a word, chose "Never", or start in one of their states', async () => {
      const data = game(
        thing('new', [
          { type: 'dialogue', lines: ['', { en: ' ' }] },
          { type: 'actions', actions: [] },
        ]),
        thing('never', [WORDS, { type: 'trigger', on: 'none' }]),
        thing('later', [WORDS], [{ id: 'awake', components: [BUTTON] }]),
      )
      expect(named(data, []).library).toStrictEqual([])
    })

    await it('are not in the library when each on a map has its trigger, and are shown on the map when only one there is', async () => {
      const data = game(thing('dog', [WORDS]), thing('ann', []))
      expect(named(data, [map(place('p', 'dog', BUTTON))])).toStrictEqual({ library: [], placed: [] })
      expect(named(data, [map(place('p', 'dog', BUTTON), place('q', 'dog'))]).library).toStrictEqual(['DOG'])
      expect(named(data, [map(place('p', 'dog', BUTTON), place('q', 'ann', WORDS))])).toStrictEqual({
        library: [],
        placed: [{ mapId: 'wood', placementId: 'q', name: 'ANN' }],
      })
    })

    await it('are those that wait for a defeat and are no enemy any more, and get the button instead', async () => {
      const defeated = { type: 'trigger', on: 'defeated' }
      const data = game(thing('ann', [WORDS, defeated, JOINS]), thing('ogre', [JOINS, defeated, { type: 'hostile' }]))
      expect(named(data, [])).toStrictEqual({ library: ['ANN'], placed: [] })
      const offer = mendSilent(storeOf(data).store, [])
      expect(data.entityLibrary?.[0].components).toStrictEqual([WORDS, BUTTON, JOINS])
      expect(named(data, []).library).toStrictEqual([])
      offer?.undo()
      expect(data.entityLibrary?.[0].components).toStrictEqual([WORDS, defeated, JOINS])
    })

    await it('are mended in one step, and Undo takes only that back', async () => {
      const data = game(thing('dog', [WORDS, JOINS]), thing('ann', [WORDS, BUTTON]))
      const before = structuredClone(data.entityLibrary)
      const { store, written } = storeOf(data)
      const offer = mendSilent(store, [])
      expect(written).toStrictEqual(['dog'])
      expect(data.entityLibrary?.[0].components).toStrictEqual([WORDS, JOINS, BUTTON])
      expect(named(data, []).library).toStrictEqual([])
      expect((data.entityLibrary ?? []).flatMap((entity) => validateEntityDefinition(entity))).toStrictEqual([])
      offer?.undo()
      expect(data.entityLibrary).toStrictEqual(before)
    })

    await it('are not in any game we ship, nor in any ready-made thing', async () => {
      const shipped = [
        [blankStarter, blankScene],
        [zeldaLike, kokiri],
      ] as unknown as [GameProjectData, MapData][]
      for (const [project, scene] of shipped) {
        expect(named(project, [scene])).toStrictEqual({ library: [], placed: [] })
      }
      const told = (words: string) => JSON.parse(words.replaceAll('""', '"x"').replaceAll('[]', '["x"]'))
      const made = ENTITY_TEMPLATES.map(({ id, components, states }) =>
        // With every blank filled in, so that nothing is left out for being empty.
        thing(id, told(JSON.stringify(components)), states),
      )
      expect(named(game(...made), []).library).toStrictEqual([])
    })
  })
}
