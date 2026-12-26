import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import type { LayerPlane, MapData, SpriteSetData } from '@pixelrpg/engine'

import { BridgeNotice, type BridgeNoticeHost } from './bridge-notice.ts'
import { mendOldBridges } from './old-bridges.ts'

const read = () =>
  JSON.parse(
    new TextDecoder().decode(readFileSync('../../games/blank-starter/spritesets/roguelike.json')),
  ) as SpriteSetData
const STARTER = read()
const PIER = 737
const WALL = STARTER.sprites.find(({ solid, tags }) => solid && tags?.includes('wall'))?.id ?? 0
const STAIRS = STARTER.sprites.find(({ tileProperties, tags }) => tileProperties?.carries && tags?.includes('stairs'))

type Painted = readonly [spriteId: number, plane?: LayerPlane, solid?: boolean]

/** An old game with these pictures one above the other on (3, 4), and a pier elsewhere. */
function run(...painted: Painted[]) {
  const sheet = read()
  for (const sprite of sheet.sprites) {
    if (!sprite.tileProperties?.carries) continue
    delete sprite.tileProperties
    sprite.solid = true
  }
  const layers = [[PIER, 'ground'] as Painted, ...painted].map(([spriteId, plane, solid], i) => ({
    id: `l${i}`,
    ...(plane && { plane }),
    sprites: [{ x: i === 0 ? 0 : 3, y: 4, spriteSetId: 's', spriteId, ...(solid && { solid }) }],
  }))
  const maps = [{ id: 'm', layers }] as unknown as MapData[]
  const set = { data: sheet, path: 's.json' }
  const said: boolean[] = []
  const store = {
    resource: { spriteSets: new Map([['s', set]]) },
    mapDatas: () => maps,
    sheets: {
      changeTiles(_id: string, ids: readonly number[], change: (def: SpriteSetData['sprites'][number]) => void) {
        for (const sprite of set.data.sprites) if (ids.includes(sprite.id)) change(sprite)
        return { left: () => '', undo() {} }
      },
    },
  } as unknown as BridgeNoticeHost['store'] & Parameters<typeof mendOldBridges>[0]
  const starterOf = () => STARTER
  const notice = new BridgeNotice({ store, starterOf, say: (isBridge) => void said.push(isBridge) })
  return {
    said,
    notice,
    stop: (tileX = 3, mapId = 'm') => notice.blocked({ mapId, tiles: [{ tileX, tileY: 4 }] }),
    mend: () => mendOldBridges(store, starterOf),
  }
}

export default async () => {
  await describe('the hero stops before a bridge of an older game', async () => {
    await it('is told once in a run, and again in the next', async () => {
      const game = run([PIER])
      game.stop(5)
      game.stop(3, 'elsewhere')
      expect(game.said).toStrictEqual([])
      game.stop()
      game.stop()
      expect(game.said).toStrictEqual([true])
      game.notice.runBegan()
      game.stop()
      expect(game.said.length).toBe(2)
    })

    await it('is not said once it is mended', async () => {
      const game = run([PIER])
      game.mend()
      game.stop()
      expect(game.said).toStrictEqual([])
    })

    await it('calls stairs no bridge', async () => {
      const game = run([STAIRS?.id ?? 0])
      game.stop()
      expect(game.said).toStrictEqual([false])
    })

    await it('is not said where "Fix" would not open the way', async () => {
      const closed: Painted[][] = [
        [[WALL]],
        [[PIER], [WALL]],
        [[PIER], [WALL, 'hero']],
        [[PIER, 'overlay'], [WALL]],
        [[PIER, undefined, true]],
      ]
      for (const painted of closed) {
        const game = run(...painted)
        game.stop()
        expect({ painted, said: game.said }).toStrictEqual({ painted, said: [] })
      }
      const over = run([WALL], [PIER])
      over.stop()
      expect(over.said.length).toBe(1)
    })
  })
}
