import { Logger } from 'excalibur'
import { describe, expect, it, on } from '@gjsify/unit'
import { FigureComponent, PlacementIdComponent } from '../components/index.ts'
import { GAME, playToTheKing, toTheFeast } from '../utils/harvest-game.fixture.ts'
import { DOM_AVAILABLE, FRAME_MS } from '../utils/shipped-game.fixture.ts'
import type { Weather } from './made-up-line.fixture.ts'
import { differences, joiners, twoDevices, watched } from './two-devices.fixture.ts'

/** 100 to 180 ms there and back, and one in twenty is lost. */
const WEATHER: Weather = { delayMs: 50, jitterMs: 40, loss: 0.05 }

/** So many frames without a network: five seconds. */
const GONE_FRAMES = 300

export default async () => {
  await on('Gjs', async () => {
    Logger.getInstance().clearAppenders()
    if (!DOM_AVAILABLE) return
    await describe('somebody who looks on', async () => {
      await it('sees the whole story as it is played', async () => {
        const rig = await twoDevices(GAME)
        const device = rig.device(WEATHER)
        const found: string[] = []
        const look = (what: string) => {
          rig.rest()
          if (found.length === 0) found.push(...differences(rig, device).map((one) => `after ${what}: ${one}`))
        }
        // Whoever reads needs longer for the first text of a map than the others need to build it.
        rig.eachFrame(() => {
          if (!device.onlooker?.isLooking) rig.rest(500)
        })
        device.join()
        look('joining')
        rig.said.length = 0
        const from = device.said.length
        const walker = watched(rig, look)
        await playToTheKing(walker, { isSeeker: true })
        await walker.talk('small-king', 'cake')
        await toTheFeast(walker)
        await walker.talk('p-feast-granny', 'home')
        expect(found).toStrictEqual([])
        expect(device.said.slice(from)).toStrictEqual(rig.said)
        expect(rig.said.filter((words) => words.startsWith('end ')).length).toBe(1)
      })

      await it('sees people look at the hero who comes near', async () => {
        const rig = await twoDevices(GAME)
        const device = rig.device()
        device.join()
        const merchantLooks = () => {
          rig.rest()
          return [rig.scene, device.stage?.scene].map((scene) => {
            const all = scene?.world.entities ?? []
            const him = all.find((one) => one.get(PlacementIdComponent)?.id === 'p-merchant')
            return him?.get(FigureComponent)?.facing
          })
        }
        rig.played.walkOnto(6, 12)
        expect(merchantLooks()).toStrictEqual(['right', 'right'])
        rig.played.walkOnto(4, 14)
        expect(merchantLooks()).toStrictEqual(['down', 'down'])
        expect(differences(rig, device)).toStrictEqual([])
      })

      await it('can come in at any moment', async () => {
        const rig = await twoDevices(GAME)
        const all = joiners(rig, { count: 20, seed: 7, everyFrames: 1000, weather: WEATHER })
        await playToTheKing(watched(rig, all.look))
        expect(all.found).toStrictEqual([])
        expect(all.count()).toBe(20)
      })

      await it('is right again after five seconds without a network, on the same line and on a new one', async () => {
        const rig = await twoDevices(GAME)
        const [same, anew] = [rig.device(WEATHER), rig.device(WEATHER)]
        for (const device of [same, anew]) device.join()
        const found: string[] = []
        let [frames, gone, times] = [0, 0, 0]
        const back = () => {
          times++
          gone = 0
          same.line.cut(false)
          anew.join()
        }
        rig.eachFrame(() => {
          if (gone > 0 && ++gone > GONE_FRAMES) back()
          else if (gone === 0 && ++frames % 400 === 0) {
            gone = 1
            for (const { line } of [same, anew]) line.cut(true)
          }
        })
        const look = (what: string) => {
          if (gone > 0) {
            // The rest of the five seconds the leader stands still.
            rig.rest((GONE_FRAMES - gone) * FRAME_MS)
            back()
          }
          rig.rest()
          for (const [name, device] of Object.entries({ same, anew })) {
            found.push(...differences(rig, device).map((one) => `${name}, after ${what}: ${one}`))
          }
        }
        await playToTheKing(watched(rig, look))
        expect(found).toStrictEqual([])
        expect(times).toBeGreaterThan(5)
      })
    })
  })
}
