import { describe, expect, it } from '@gjsify/unit'
import type { ComponentData, GameProjectData, MapData } from '@pixelrpg/engine'

import blankStarter from '../../../../games/blank-starter/game-project.json' with { type: 'json' }
import blankScene from '../../../../games/blank-starter/maps/blank-scene.json' with { type: 'json' }
import zeldaLike from '../../../../games/zelda-like/game-project.json' with { type: 'json' }
import kokiri from '../../../../games/zelda-like/maps/kokiri-forest.json' with { type: 'json' }
import treeHouse from '../../../../games/zelda-like/maps/tree-house.json' with { type: 'json' }
import { ENTITY_TEMPLATES } from './entity-templates.ts'
import { withoutWords } from './without-words.ts'

const partsOf = (id: string) => ENTITY_TEMPLATES.find((template) => template.id === id)?.components ?? []
const project = {
  entityLibrary: ['npc', 'sign', 'chest'].map((id) => ({ id, name: id.toUpperCase(), components: partsOf(id) })),
} as unknown as GameProjectData
const place = (defId: string, ...components: ComponentData[]) => ({
  id: `${defId}-${components.length}`,
  layerId: 'l',
  tileX: 0,
  tileY: 0,
  defId,
  ...(components.length > 0 && { overrides: { components } }),
})
const mapWith = (...objectPlacements: ReturnType<typeof place>[]) =>
  ({ id: 'wood', objectPlacements }) as unknown as MapData

export default async () => {
  await describe('who has no words yet', async () => {
    await it('is a person and a sign as they come from "New thing", where they stand on a map', async () => {
      expect(withoutWords(project, [])).toStrictEqual([])
      expect(withoutWords(project, [mapWith(place('npc'), place('sign'), place('chest'))])).toStrictEqual([
        { mapId: 'wood', placementId: 'npc-0', name: 'NPC' },
        { mapId: 'wood', placementId: 'sign-0', name: 'SIGN' },
      ])
    })

    await it('is nobody who got words on the map', async () => {
      expect(withoutWords(project, [mapWith(place('npc', { type: 'dialogue', lines: ['Hi'] }))])).toStrictEqual([])
    })

    await it('is nobody in the games that come with the app', async () => {
      const maps = (...all: unknown[]) => all as MapData[]
      expect(withoutWords(blankStarter as unknown as GameProjectData, maps(blankScene))).toStrictEqual([])
      expect(withoutWords(zeldaLike as unknown as GameProjectData, maps(kokiri, treeHouse))).toStrictEqual([])
    })
  })
}
