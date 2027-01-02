/** What is another one on a map is there for a friend as well, and not only the tiles: after a break, and at once. */

import { describe, expect, it } from '@gjsify/unit'
import { PaintTileCommand } from '../commands/index.ts'
import type { MapData, SpriteSetData } from '../types/data/index.ts'
import { building, contentAt, mapAt } from './building-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST, playTwo } from './two-devices-rig.ts'

const TILES = { id: 'tiles', type: 'spriteset', firstGid: 1, path: 'tiles.json' } as const
const FLOWERS = { id: 'flowers', type: 'spriteset', firstGid: 100, path: 'flowers.json' } as const
const SHEET = {
  version: '1.0.0',
  id: 'flowers',
  name: 'Flowers',
  spriteWidth: 16,
  spriteHeight: 16,
  columns: 1,
  rows: 1,
  sprites: [{ id: 0, col: 0, row: 0 }],
} as unknown as SpriteSetData
const TULIP = new PaintTileCommand({ layerId: 'ground', tileX: 2, tileY: 2, spriteId: 100, previousSprites: [] })

const CHANGES: Record<string, Partial<MapData>> = {
  'its mood': { mood: 'night' },
  'its music': { music: { soundId: 'forest' } },
  'another tileset': { spriteSets: [TILES, FLOWERS] },
  'its name': { name: 'Somewhere else' },
  'its ground': { floor: { layerId: 'ground', spriteSetId: 'tiles', spriteId: 0 } },
  'its colour': { backgroundColor: '#203040' },
  'what only a newer app knows': { weather: 'rain' } as Partial<MapData>,
}

/** The line breaks, `meanwhile` is done, and the friend is back. */
async function awayFor(meanwhile: (leader: MapData, guest: MapData) => void | Promise<void>) {
  const rig = await playTwo({ canPaint: true })
  const { engine } = rig.leader.game
  rig.leave()
  await rig.pass(300)
  const [leader, guest] = [rig.leader, rig.guest].map((device) => mapAt(device, 'room')?.mapData as MapData)
  await engine.gameProjectResource?.takeSheet('flowers', SHEET, null)
  await meanwhile(leader, guest)
  const line = rig.newLine()
  engine.together.lead(line.host, { name: 'Fox', place: 1 })
  const along = rig.guest.game.engine.together.playAlong(line.guest)
  await rig.pass(1500)
  return { ...rig, along, leads: leader, has: mapAt(rig.guest, 'room')?.mapData }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a map that is another one after a break', async () => {
    for (const [what, change] of Object.entries(CHANGES))
      await it(`comes with ${what}`, async () => {
        const { along, has } = await awayFor((leader) => void Object.assign(leader, structuredClone(change)))
        expect([along.problem, along.plays]).toStrictEqual([null, GUEST])
        const [key] = Object.keys(change) as (keyof MapData)[]
        expect(has?.[key]).toStrictEqual(change[key])
      })

    await it('is drawn from a tileset the friend did not have on it', async () => {
      const { guest } = await awayFor((leader) => void Object.assign(leader, { spriteSets: [TILES, FLOWERS] }))
      expect(mapAt(guest, 'room')?.getAllSpriteSetResources().has('flowers')).toBe(true)
    })

    await it('has no music and no mood any more when they were taken away', async () => {
      const { along, has } = await awayFor(
        (_, guest) => void Object.assign(guest, { ...CHANGES['its mood'], music: {} }),
      )
      expect([along.problem, along.plays]).toStrictEqual([null, GUEST])
      expect([has?.mood, has?.music]).toStrictEqual([undefined, undefined])
    })

    await it('keeps what only the editor of the friend knows', async () => {
      const { leads, has } = await awayFor((leader, guest) => {
        leader.mood = 'night'
        leader.editorData = { atlasX: 1 }
        guest.editorData = { atlasX: 7 }
      })
      expect([leads.editorData, has?.editorData, has?.mood]).toStrictEqual([{ atlasX: 1 }, { atlasX: 7 }, 'night'])
    })
  })

  await describe('a tileset that is put on a map while a friend plays', async () => {
    /** Somebody adds the flowers and paints with them in the same moment. */
    const planted = async (mapId: 'room' | 'cave') => {
      const rig = await building()
      const { engine } = rig
      await Promise.all([rig.leader, rig.guest].map(({ game }) => game.engine.gameProjectResource?.loadMap(mapId)))
      engine.together.sheetChanged('flowers', () => SHEET)
      await engine.gameProjectResource?.takeSheet('flowers', SHEET, null)
      const map = mapAt(rig.leader, mapId)
      if (map) map.mapData.spriteSets = [TILES, FLOWERS]
      map?.takeSpriteSets()
      engine.mapSheetsChanged(mapId)
      if (mapId === 'room') engine.executeCommand(TULIP)
      else if (map) engine.editOtherMap(map, mapId, { command: TULIP, direction: 'apply' })
      await rig.pass(1000)
      return rig
    }

    for (const mapId of ['room', 'cave'] as const)
      await it(`shows them what is painted with it, in the ${mapId}`, async () => {
        const rig = await planted(mapId)
        expect(contentAt(rig.guest, mapId)).toStrictEqual(contentAt(rig.leader, mapId))
        const there = mapAt(rig.guest, mapId)
        expect(there?.mapData.layers[0].sprites?.filter(({ spriteSetId }) => spriteSetId === 'flowers').length).toBe(1)
        expect([there?.getAllSpriteSetResources().has('flowers'), rig.along.problem]).toStrictEqual([true, null])
      })

    await it('is gone at the friend as well when it is taken off', async () => {
      const rig = await planted('room')
      rig.engine.undo()
      const map = mapAt(rig.leader, 'room')
      if (map) map.mapData.spriteSets = [TILES]
      rig.engine.mapSheetsChanged('room')
      await rig.pass(500)
      const there = mapAt(rig.guest, 'room')
      expect(there?.mapData.spriteSets).toStrictEqual([TILES])
      expect([there?.getAllSpriteSetResources().has('flowers'), rig.along.problem]).toStrictEqual([false, null])
    })
  })
}
