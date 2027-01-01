/**
 * Player-character resolution on map load.
 *
 * Every branch here is a fallback path: the map must still load — with
 * the scene's procedural placeholder hero — when the project names no
 * player, names one that no longer exists, or names an entity with no
 * appearance to render.
 */

import { describe, expect, it } from '@gjsify/unit'

import { wholeGame } from '../utils/shipped-game.fixture.ts'
import type { EntityDefinition, GameProjectData } from '../types/data/index.ts'
import { heroIds, heroOfPlayer } from './hero-ids.ts'
import { resolvePlayerCharacter } from './player-character.ts'

const hero: EntityDefinition = {
  id: 'hero',
  name: 'Hero',
  components: [
    { type: 'visual', spriteSetId: 'people-child', animationId: 'idle-up' },
    { type: 'movement', tilesPerSec: 5 },
  ],
  editorData: { template: 'character' },
}

function project(overrides: Partial<GameProjectData>): GameProjectData {
  return {
    version: '1',
    id: 'proj',
    name: 'Project',
    startup: { initialMapId: 'town' },
    maps: [],
    spriteSets: [],
    ...overrides,
  }
}

export default async () => {
  await describe('resolvePlayerCharacter', async () => {
    await it('maps the entity named by playerActorId to the view model', async () => {
      const character = resolvePlayerCharacter(project({ entityLibrary: [hero], playerActorId: 'hero' }))
      expect(character?.id).toBe('hero')
      expect(character?.spriteSetId).toBe('people-child')
      expect(character?.defaultAnimation).toBe('idle-up')
      expect(character?.speedTilesPerSec).toBe(5)
      expect(character?.isPlayer).toBe(true)
    })

    // WHY: the shipped hero's pace is a data contract, not the movement
    // component's 4-tile fallback — a project regeneration must not drop
    // the explicit 6 tiles/sec the child of the example carries.
    await it('resolves the shipped example hero to 6 tiles per second', async () => {
      const character = resolvePlayerCharacter(wholeGame('harvest').project)
      expect(character?.id).toBe('hero')
      expect(character?.speedTilesPerSec).toBe(6)
    })

    await it('returns null when the project names no player', async () => {
      expect(resolvePlayerCharacter(project({ entityLibrary: [hero] }))).toBe(null)
    })

    await it('returns null when playerActorId resolves to nothing', async () => {
      expect(resolvePlayerCharacter(project({ entityLibrary: [hero], playerActorId: 'ghost' }))).toBe(null)
    })

    await it('returns null when the project has no entity library at all', async () => {
      expect(resolvePlayerCharacter(project({ playerActorId: 'hero' }))).toBe(null)
    })

    await it('returns null when the named entity carries no sprite set', async () => {
      const faceless: EntityDefinition = { id: 'hero', name: 'Nobody', components: [] }
      expect(resolvePlayerCharacter(project({ entityLibrary: [faceless], playerActorId: 'hero' }))).toBe(null)
    })

    await it('knows the figure of each further player, and takes the first for one who has none or whose is gone', async () => {
      const bo = { ...hero, id: 'bo' }
      const data = project({ entityLibrary: [hero, bo], playerActorId: 'hero', moreHeroes: ['gone', '', 'bo'] })
      const figures = (of: GameProjectData) => [1, 2, 3, 4, 5].map((player) => resolvePlayerCharacter(of, player)?.id)
      expect(figures(data)).toStrictEqual(['hero', 'hero', 'hero', 'bo', 'hero'])
      expect([1, 2, 3, 4, 5].map((player) => heroOfPlayer(data, player))).toStrictEqual([
        'hero',
        'gone',
        null,
        'bo',
        null,
      ])
      expect([...heroIds(data)]).toStrictEqual(['hero', 'gone', 'bo'])
      const broken = project({ ...data, moreHeroes: 'bo' as unknown as string[] })
      expect(figures(broken)).toStrictEqual(Array(5).fill('hero'))
    })

    await it('tolerates an absent project', async () => {
      expect(resolvePlayerCharacter(null)).toBe(null)
      expect(resolvePlayerCharacter(undefined)).toBe(null)
    })
  })
}
