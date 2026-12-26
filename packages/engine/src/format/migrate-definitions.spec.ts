import { describe, expect, it } from '@gjsify/unit'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import type { MapData } from '../types'
import { GameProjectFormat } from './GameProjectFormat.ts'
import { MapFormat } from './MapFormat.ts'
import { castAnimationsOf } from './migrate-definitions.ts'

const project = (more: object) =>
  GameProjectFormat.open(
    JSON.stringify({
      version: '1.0.0',
      id: 'p',
      name: 'P',
      startup: { initialMapId: 'm', initialX: 0, initialY: 0, initialDirection: 'down' },
      maps: [{ id: 'm', name: 'M', path: './m.json', type: 'map' }],
      spriteSets: [{ id: 'people', path: './people.json', type: 'spriteset' }],
      ...more,
    }),
  )

const map = (objectPlacements: unknown[]): MapData =>
  MapFormat.deserialize(
    JSON.stringify({
      id: 'm',
      name: 'M',
      version: '1.0.0',
      tileWidth: 16,
      tileHeight: 16,
      columns: 9,
      rows: 9,
      spriteSets: [],
      layers: [{ id: 'l', name: 'L', visible: true, sprites: [] }],
      objectPlacements: objectPlacements.map((one) => ({ layerId: 'l', tileX: 1, tileY: 1, ...(one as object) })),
    }),
  )

const ROCK = { id: 'rock', kind: 'custom', name: 'Rock', sprite: { spriteSetId: 's', spriteId: 2 }, blocking: true }
const DOOR = {
  id: 'door',
  kind: 'teleport',
  name: 'Door',
  properties: { targetMapId: 'm', targetTileX: 1, targetTileY: 2 },
}

const cast = (id: string, isPlayer: boolean, animations: object[]) => ({
  id,
  name: id,
  kind: isPlayer ? 'hero' : 'npc',
  isPlayer,
  spriteSetId: 'people',
  speedTilesPerSec: 6,
  animations,
})

export default async () => {
  await describe('a game from before the component lists', async () => {
    await it('has its things and its cast in one library', async () => {
      const data = project({ objectLibrary: [ROCK], characters: [cast('ben', false, []), cast('hero', true, [])] })
      expect(data.entityLibrary?.map(({ id }) => id)).toStrictEqual(['rock', 'ben', 'hero'])
      expect(data.entityLibrary?.[0].components.map(({ type }) => type)).toStrictEqual(['visual', 'collision'])
      expect(data.playerActorId).toBe('hero')
      expect('objectLibrary' in data || 'characters' in data).toBe(false)
    })

    await it('gives the movements of its cast to their sheet, those of the hero first', async () => {
      const data = project({
        characters: [
          cast('ben', false, [
            { id: 'idle-up', frames: [9], durationMs: 100 },
            { id: 'wave', frames: [8], durationMs: 100 },
          ]),
          cast('hero', true, [{ id: 'idle-up', frames: [1], durationMs: 200 }]),
        ],
      })
      expect(castAnimationsOf(data).get('people')).toStrictEqual([
        { id: 'idle-up', frames: [{ spriteId: 1, duration: 200 }] },
        { id: 'wave', frames: [{ spriteId: 8, duration: 100 }] },
      ])
    })

    await it('keeps what stands on its maps', async () => {
      const [door] = map([{ id: 'p', inline: DOOR }]).objectPlacements ?? []
      expect(door.inline?.components).toStrictEqual([
        { type: 'teleport', targetMapId: 'm', targetTileX: 1, targetTileY: 2 },
      ])
    })

    await it('keeps what a map changed on a thing of the library', async () => {
      const library = project({ objectLibrary: [ROCK, DOOR] }).entityLibrary ?? []
      const [soft, other, named] =
        map([
          { id: 'a', defId: 'rock', overrides: { name: 'Soft', blocking: false } },
          {
            id: 'b',
            defId: 'door',
            overrides: { properties: { targetMapId: 'cave', targetTileX: 3, targetTileY: 4 } },
          },
          { id: 'c', defId: 'rock', overrides: { name: 'Big' } },
        ]).objectPlacements ?? []
      const rock = resolvePlacementDefinition(soft, library)
      expect(rock?.name).toBe('Soft')
      expect(rock?.components.find(({ type }) => type === 'collision')).toStrictEqual({
        type: 'collision',
        blocking: false,
      })
      expect(rock?.components.some(({ type }) => type === 'visual')).toBe(true)
      expect(resolvePlacementDefinition(other, library)?.components).toStrictEqual([
        { type: 'teleport', targetMapId: 'cave', targetTileX: 3, targetTileY: 4 },
      ])
      expect(named.overrides).toStrictEqual({ name: 'Big' })
    })
  })

  await describe('a game of today', async () => {
    await it('is read as it is', async () => {
      const rock = { id: 'rock', name: 'Rock', components: [{ type: 'collision' }] }
      const data = project({ entityLibrary: [rock], playerActorId: 'rock' })
      expect(data.entityLibrary).toStrictEqual([rock])
      expect(castAnimationsOf(data).size).toBe(0)
      const placed = { id: 'p', layerId: 'l', tileX: 1, tileY: 1, inline: rock }
      expect(map([placed]).objectPlacements).toStrictEqual([placed])
    })
  })
}
