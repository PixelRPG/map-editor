import { describe, expect, it, on } from '@gjsify/unit'
import type { MapResource } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { EndWatch } from './end-watch.ts'
import type { ReachInput } from './reach-world.ts'
import { walkAnswers } from './walk-answers.ts'

/** A row of maps, each with a door to the next and the end on the last; `isOpen`: whether the last door is there. */
function game(count: number, isOpen: boolean): ReachInput {
  const size = 30
  const thing = (id: string, ...components: object[]) => ({
    id,
    tileX: 3,
    tileY: 3,
    inline: { id, name: id, components },
  })
  const maps = Array.from({ length: count }, (_, i) => {
    const isLast = i === count - 1
    const door = { type: 'teleport', targetMapId: `m${i + 1}`, targetTileX: 0, targetTileY: 0 }
    const end = { type: 'actions', actions: [{ id: 'e', type: 'end-game' }] }
    const things = isLast ? [thing('end', end)] : isOpen || i < count - 2 ? [thing(`d${i}`, door)] : []
    return {
      mapData: { id: `m${i}`, columns: size, rows: size, layers: [], objectPlacements: things },
      tileMaps: () => [],
    } as unknown as MapResource
  })
  const project = { startup: { initialMapId: 'm0' }, maps: maps.map(({ mapData }) => ({ id: mapData?.id })) }
  return { project, maps } as unknown as ReachInput
}

export default async () => {
  await on('Gjs', async () => {
    await describe('watching whether a game can be finished', async () => {
      await it('knows it of a small game at once', async () => {
        const watch = new EndWatch(() => {}, Number.POSITIVE_INFINITY)
        expect(watch.look('a', game(1, true)).end).toBe(null)
        expect(watch.look('b', game(2, false)).end?.why).toBe('no-way')
      })

      await it('goes through a large one in pieces, and tells only when the answer is another one', async () => {
        let told = 0
        const watch = new EndWatch(() => told++, 0)
        expect(watch.look('a', game(4, false)).end).toBe(null)
        await until(() => told === 1)
        // The last answer holds until there is a new one; the same one again is no news.
        expect(watch.look('a', game(4, false)).end?.why).toBe('no-way')
        expect(watch.look('a', game(4, true)).end?.why).toBe('no-way')
        await until(() => told === 2)
        expect(watch.look('a', game(4, true)).end).toBe(null)
        // Another game has nothing of this one.
        watch.look('a', game(2, false))
        expect(watch.look('b', game(4, false)).end).toBe(null)
        watch.stop()
      })

      await it('goes through it once, also for whoever comes back for the answer', async () => {
        const { project, maps } = game(4, false)
        const heard: unknown[] = []
        let reads = 0
        const counted = {
          project,
          get maps() {
            reads++
            return maps
          },
        }
        const watch: EndWatch = new EndWatch(() => heard.push(watch.look('a', counted).end?.why), 0)
        watch.look('a', counted)
        await until(() => heard.length > 0)
        const once = reads
        expect(heard).toStrictEqual(['no-way'])
        // Asked by anybody else it begins again: the game may be another one by now.
        watch.look('a', counted)
        expect(reads).toBeGreaterThan(once)
        watch.stop()
        reads = 0
        for (const _piece of walkAnswers(counted));
        expect(once).toBe(reads)
      })
    })
  })
}
