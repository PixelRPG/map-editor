import { describe, expect, it } from '@gjsify/unit'
import { type EntityDefinition, type GameProjectData, type MapData, validateEntityDefinition } from '@pixelrpg/engine'

import { halfEnemies, mendEnemies } from './half-enemies.ts'

const LOOK = { type: 'visual', spriteSetId: 's', spriteId: 0 }
const FOE = { type: 'hostile', behaviour: 'chase' }
const HEARTS = { type: 'stats', maxHp: 5, hp: 5, attack: 0, defense: 0 }

const someone = (id: string, ...components: EntityDefinition['components']): EntityDefinition => ({
  id,
  name: id.toUpperCase(),
  components: [LOOK, ...components],
})

function game(fights = true): GameProjectData {
  return {
    entityLibrary: [
      someone('hero', FOE),
      someone('nils', FOE),
      someone('king', FOE, HEARTS),
      someone('slime', FOE, HEARTS, { type: 'hurtbox' }),
      someone('ann'),
    ],
    playerActorId: 'hero',
    gameSystems: { 'combat-action': { enabled: fights } },
  } as unknown as GameProjectData
}

const place = (defId: string, ...components: EntityDefinition['components']) => ({
  id: `p-${defId}`,
  layerId: 'l',
  tileX: 0,
  tileY: 0,
  defId,
  ...(components.length > 0 && { overrides: { components } }),
})
const harbour = {
  id: 'harbour',
  objectPlacements: [place('nils'), place('ann', FOE), place('slime')],
} as unknown as MapData

/** The part of the store that is written through, with everything that was written. */
function storeOf(data: GameProjectData) {
  const written: string[] = []
  const store = {
    data,
    upsertEntity(entity: EntityDefinition) {
      written.push(entity.id)
      data.entityLibrary = data.entityLibrary?.map((known) => (known.id === entity.id ? entity : known))
    },
  }
  return { store: store as unknown as Parameters<typeof mendEnemies>[0], written }
}

/** What is found, those of the library by their names. */
const named = (...input: Parameters<typeof halfEnemies>) => {
  const { library, placed } = halfEnemies(...input)
  return { library: library.map(({ name }) => name), placed }
}

export default async () => {
  await describe('enemies nobody can beat', async () => {
    await it('are named, and one that is an enemy on its map only is shown there', async () => {
      expect(named(game(), [harbour])).toStrictEqual({
        library: ['NILS', 'KING'],
        placed: [{ mapId: 'harbour', placementId: 'p-ann', name: 'ANN' }],
      })
    })

    await it('are nobody while nobody fights', async () => {
      expect(named(game(false), [harbour])).toStrictEqual({ library: [], placed: [] })
    })

    await it('are mended in one step, keep what they have, and Undo takes only that back', async () => {
      const data = game()
      const before = structuredClone(data.entityLibrary)
      const { store, written } = storeOf(data)
      const offer = mendEnemies(store)
      expect(written).toStrictEqual(['nils', 'king'])
      expect(named(data, []).library).toStrictEqual([])
      const king = data.entityLibrary?.[2]
      expect(king?.components).toStrictEqual([LOOK, FOE, HEARTS, { type: 'hurtbox' }])
      expect((data.entityLibrary ?? []).flatMap((entity) => validateEntityDefinition(entity))).toStrictEqual([])
      offer?.undo()
      expect(data.entityLibrary).toStrictEqual(before)
      expect(mendEnemies(storeOf(game(false)).store)).toBe(null)
    })

    await it('that somebody changed meanwhile are left alone by the Undo', async () => {
      const data = game()
      const { store } = storeOf(data)
      const offer = mendEnemies(store)
      data.entityLibrary = data.entityLibrary?.map((e) => (e.id === 'nils' ? { ...e, name: 'Nils' } : e))
      offer?.undo()
      expect(named(data, []).library).toStrictEqual(['KING'])
    })
  })
}
