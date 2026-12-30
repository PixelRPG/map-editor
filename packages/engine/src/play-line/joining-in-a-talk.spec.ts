import { Logger } from 'excalibur'
import { describe, expect, it, on } from '@gjsify/unit'
import { crossTheForest, GAME, openTheGlasshouse, splashTheKing, wakeEverybody } from '../utils/harvest-game.fixture.ts'
import { DOM_AVAILABLE, playthrough } from '../utils/shipped-game.fixture.ts'
import { WHOLE_KIND } from './messages.ts'
import { differences, joiners, twoDevices, watched } from './two-devices.fixture.ts'

/** So many come in during the last fight. */
const JOINS = 24
const EVERY_FRAMES = 60

export default async () => {
  await on('Gjs', async () => {
    Logger.getInstance().clearAppenders()
    if (!DOM_AVAILABLE) return
    await describe('a talk that is on while somebody comes in', async () => {
      await it('is shown to them once from the text that is open, whatever frame they come in', async () => {
        const rig = await twoDevices(GAME)
        const wrong: string[] = []
        const there: { device: ReturnType<typeof rig.device>; from: number; frame: number }[] = []
        let frame = 0
        const stop = rig.eachFrame(() => {
          if (++frame % 2 !== 0) return
          const device = rig.device()
          device.join()
          // The moment the state is taken is the one that counts, not the one they knock.
          const { host } = device.line
          const { send } = host
          const one = { device, from: -1, frame }
          Object.assign(host, {
            send: (message: Parameters<typeof send>[0]) => {
              if (message.kind === WHOLE_KIND) {
                const last = rig.said.findLastIndex((words) => !words.startsWith('answer '))
                // A question is two words: that one is asked, and its text.
                const isAsked = rig.said[last - 1]?.startsWith('ask ')
                one.from = rig.isTextOpen ? last - (isAsked ? 1 : 0) : rig.said.length
              }
              send(message)
            },
          })
          there.push(one)
        })
        rig.played.talk('granny', 'yes')
        stop()
        rig.rest()
        for (const { device, from, frame: at } of there) {
          const [should, is] = [rig.said.slice(from), device.said].map((said) => said.join(' | '))
          if (from < 0 || should !== is) wrong.push(`frame ${at}: should be "${should}", is "${is}"`)
          wrong.push(...differences(rig, device).map((words) => `frame ${at}: ${words}`))
        }
        expect(wrong).toStrictEqual([])
        expect(there.length).toBeGreaterThan(60)
        // Some came in while a text was open, and some between two.
        expect(new Set(there.map(({ from }) => from)).size).toBeGreaterThan(3)
      })

      await it('leaves no box open, also in the middle of the last fight', async () => {
        const first = await playthrough(GAME)
        await crossTheForest(first)
        await openTheGlasshouse(first)
        await wakeEverybody(first)
        first.talk('p-valve')
        first.talk('p-king-door-2', 'small')
        await first.go('hall')
        const { tileX: x, tileY: y } = first.here.tileOf()
        const rig = await twoDevices(GAME, { mapId: 'hall', record: first.here.saveFile(), at: { x, y } })
        const weather = { delayMs: 60, jitterMs: 30, loss: 0.02 }
        const all = joiners(rig, { count: JOINS, seed: 11, everyFrames: 2 * EVERY_FRAMES, weather })
        await splashTheKing(watched(rig, all.look))
        expect(all.found).toStrictEqual([])
        expect(all.count()).toBeGreaterThan(JOINS / 2)
      })
    })
  })
}
