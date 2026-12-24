/** The shipped game a beginner takes the first steps in, as the maker sees it. */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { hasItemInside, isChest, isOwnFlag, firstStepsMark } from './first-steps.model.ts'
import { buildGameCheckup } from './game-checkup.model.ts'
import { collectAtlasTeleports } from './project-loader.ts'
import { parseStarterPacks } from './starter-packs.ts'

const GAMES = '../../games'
const read = <T>(file: string): T => JSON.parse(readFileSync(`${GAMES}/${file}`, 'utf8')) as T

export default async () => {
  await describe('the first forest', async () => {
    const project = read<GameProjectData>('first-forest/game-project.json')
    const maps = project.maps.map((ref) => ({ ref, mapData: read<MapData>(`first-forest/${ref.path}`) }))
    const library = project.entityLibrary ?? []

    await it('offers the first steps', async () => {
      const mark = firstStepsMark(project, (id) => maps.find(({ ref }) => ref.id === id)?.mapData)
      expect(mark).toStrictEqual(project.editorData?.firstSteps)
    })

    await it('has an empty chest with a picture to place, and things to put in', async () => {
      const chests = library.filter(isChest)
      expect(chests.length).toBe(1)
      const [chest] = chests
      expect(hasItemInside(chest, project)).toBe(false)
      expect(isOwnFlag(chest, 'chest-open')).toBe(true)
      const pack = parseStarterPacks(read('starter-packs.json')).find(({ id }) => id === 'roguelike')
      const pictures = [chest.components, ...(chest.states ?? []).map((state) => state.components)]
        .flat()
        .filter((component) => component.type === 'visual')
        .map((component) => component.spriteId)
      expect(pictures).toStrictEqual([...(pack?.pictures.chest ?? [])])
      // None stands on the map: placing one is the task.
      expect(maps.some(({ mapData }) => mapData.objectPlacements?.some(({ defId }) => defId === chest.id))).toBe(false)
      const gifts = (project.items ?? []).filter(({ kind, icon }) => kind === 'thing' && icon)
      expect(gifts.length >= 3).toBe(true)
    })

    await it('passes the checkup', async () => {
      const rows = buildGameCheckup({
        playerActorId: project.playerActorId,
        startMapId: project.startup.initialMapId,
        maps: maps.map(({ ref }) => ref),
        doors: collectAtlasTeleports(
          maps.map(({ mapData }) => mapData),
          library,
        ),
        characterIds: library.filter((def) => def.editorData?.template === 'character').map(({ id }) => id),
      })
      expect(rows.map(({ id }) => id)).toStrictEqual(['ready'])
    })
  })
}
