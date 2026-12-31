/** What a walk through each game that comes with the app has to say of those who play together: nothing. */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData, MapResource, SpriteSetData } from '@pixelrpg/engine'

import { beyondTheEdge } from '../beyond-the-edge.ts'
import { flagsNeverSet } from '../flags-never-set.ts'
import { leadBeyond } from '../leads-beyond.ts'
import { GonePictures, picturesGone, tilesGone } from '../pictures-gone.ts'
import { thingsGone } from '../things-gone.ts'
import { atOnce } from './can-be-finished.ts'
import { forSeveral, NOTHING_FOR_SEVERAL } from './for-several.ts'
import { outOfReach } from './out-of-reach.ts'
import { readWorld } from './reach-world.ts'
import { startShutIn } from './start-shut-in.ts'
import { walk } from './walk.ts'

const GAMES = '../../games'
const IDS = readdirSync(GAMES).filter((id) => existsSync(`${GAMES}/${id}/game-project.json`))

/** The game in the folder `id`, for as many as `players` where that is given. */
function read(id: string, players?: number) {
  const json = <T>(file: string): T => JSON.parse(readFileSync(`${GAMES}/${id}/${file}`, 'utf8')) as T
  const project = json<GameProjectData>('game-project.json')
  const sheets = new Map(project.spriteSets.map((set) => [set.id, { data: json<SpriteSetData>(set.path) }]))
  const maps = project.maps.map(
    ({ path }) =>
      ({
        mapData: json<MapData>(path),
        tileMaps: () => [],
        getTileMapForLayer: () => undefined,
        getSpriteSetResource: (set: string) => sheets.get(set),
      }) as unknown as MapResource,
  )
  if (players) project.gameSystems = { ...project.gameSystems, 'game-ui': { enabled: true, config: { players } } }
  return { project, maps, sheets }
}

export default async () => {
  await describe('the games that come with the app', async () => {
    for (const id of IDS) {
      await it(`have nothing two are needed for and cannot do, and nothing that stops one alone: ${id}`, async () => {
        for (const players of [undefined, 1, 2, 4]) {
          const world = atOnce(readWorld(read(id, players)))
          if (!world) throw new Error('the game cannot be read')
          expect({ ...atOnce(forSeveral(world)), players: 1 }).toStrictEqual(NOTHING_FOR_SEVERAL)
        }
      })
    }

    await it('have nothing that is there only at times and stays in the way for good', async () => {
      const looked = IDS.flatMap((id) => {
        const world = atOnce(readWorld(read(id)))
        if (!world) throw new Error('the game cannot be read')
        const { open } = atOnce(walk(world, { goesOn: true }))
        return world.things
          .filter((thing) => thing.presence && thing.isInTheWay)
          .map((thing) => ({ at: `${id} ${thing.place.mapId}/${thing.place.placementId}`, isOpen: open.has(thing) }))
      })
      expect(looked.length > 0).toBe(true)
      expect(looked.filter(({ isOpen }) => !isOpen).map(({ at }) => at)).toStrictEqual([])
    })

    await it('have nothing that is not there: beyond an edge, shut in by walls, or without its entry or picture', async () => {
      const wrong = IDS.flatMap((id) => {
        const { project, maps, sheets } = read(id)
        const input = { project, maps: maps.map(({ mapData }) => mapData), characterIds: [] }
        const gone = new GonePictures([...sheets].map(([set, { data }]) => [set, data]))
        const world = atOnce(readWorld({ project, maps }))
        if (!world) throw new Error('the game cannot be read')
        return [
          ...beyondTheEdge(input),
          ...thingsGone(project, input.maps),
          ...picturesGone(input, gone),
          ...tilesGone(input.maps, gone),
          ...Object.values(atOnce(outOfReach(world))).flat(),
        ].map((one) => `${id}: ${JSON.stringify(one)}`)
      })
      expect(wrong).toStrictEqual([])
    })

    await it('begin where the hero gets on', async () => {
      const wrong = IDS.filter((id) => {
        const world = atOnce(readWorld(read(id)))
        return !world || atOnce(startShutIn(world)) !== null
      })
      expect(wrong).toStrictEqual([])
    })

    await it('have nobody who waits for what never happens, and nothing that leads beyond a map', async () => {
      const wrong = IDS.flatMap((id) => {
        const { project, maps } = read(id)
        const input = { project, maps: maps.map(({ mapData }) => mapData), characterIds: [] }
        return [...flagsNeverSet(input).map(({ asker }) => asker), ...leadBeyond(input)].map(
          ({ ownerName }) => ownerName,
        )
      })
      expect(wrong).toStrictEqual([])
    })

    await it('are walked through to the end', async () => {
      const world = atOnce(readWorld(read('harvest')))
      expect(world && atOnce(walk(world)).ended).toBe(true)
    })
  })
}
