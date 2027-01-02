/** The child who plays "Runaway Harvest" in the scripts and the random games, where another hero stands in the only way. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, vec } from 'excalibur'
import { child, groundOf } from '../../../../scripts/browser/harvest-child.mjs'
import { company, FIRST, shareTheKeyboard, walkNear } from '../../../../scripts/browser/harvest-company.mjs'
import { frames, keyboard, look, mapOf, pageOf, type PlayedPage, until } from '../../../../scripts/browser/player.mjs'
import { NpcRouteComponent, PlacementIdComponent, TileTransformComponent } from '../components/index.ts'
import { madeUpLine } from '../play-line/made-up-line.fixture.ts'
import { EngineEvent } from '../types/index.ts'
import { farPlayer } from './far-player.fixture.ts'
import { harvestPage } from './harvest-page.fixture.ts'
import { pageTime } from './page-time.fixture.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { SECOND } from './seated-rig.ts'

/** Right before the only door of the kitchen, which is at 5, 8. */
const BEFORE_THE_DOOR = [5, 7] as const
/** Much less than a child tries it for (`TASK_MS`). */
const SOON_MS = 20_000
/** Two whole games are opened for each. */
const PATIENT = { timeout: 60_000 }
const nothing = async () => {}
/** Three real devices that draw without a graphics card: eleven frames a second, and each word of the driver takes some. */
const SLOW_FRAME_MS = 90
const WORD_FRAMES = 2

/** The same page for a driver whose questions are answered late, by so many frames. */
const farAway = (page: PlayedPage, late = () => WORD_FRAMES): PlayedPage => ({
  ...page,
  async evaluate(expression) {
    const said = await page.evaluate(expression)
    await frames(page, late())
    return said
  },
})

/** Two devices in the kitchen. */
async function inTheKitchen() {
  let deliver = () => {}
  const time = pageTime(() => deliver())
  const line = madeUpLine(() => time.now(), { delayMs: 50 })
  deliver = line.deliver
  const leader = await harvestPage(2, { time })
  const guest = await harvestPage(2, { time, me: SECOND })
  leader.engine.together.lead(line.host)
  const along = guest.engine.together.playAlong(line.guest)
  while (!along.isLooking || !guest.find(SECOND)) await leader.page.clock?.wait(100)
  const mia = await child(leader.page, nothing, keyboard(leader.page))
  const ben = await child(guest.page, nothing, keyboard(guest.page))
  await mia.settle()
  await mia.go('kitchen')
  await ben.go('kitchen')
  return { time, mia, ben }
}

export default async () => {
  await describe('A child who plays "Runaway Harvest" at a device of their own', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }
    await it('plays in a garden that has its walls from the beginning', async () => {
      const { page } = await harvestPage(1)
      // The well, and the way beside it.
      expect((await groundOf(page))?.open[16]?.slice(8, 12)).toBe('.##.')
    })
    for (const who of ['leads', 'plays along'] as const)
      await it(
        `goes through the door where the other hero stands before it, and ${who}`,
        async () => {
          const { time, mia, ben } = await inTheKitchen()
          const [goes, stands] = who === 'leads' ? [mia, ben] : [ben, mia]
          await stands.walkOnto(...BEFORE_THE_DOOR)
          const since = time.now()
          await goes.go('garden')
          expect(time.now() - since < SOON_MS).toBe(true)
        },
        PATIENT,
      )
    await it(
      'asks again when whoever they meant walked off, and what is beside them answered',
      async () => {
        const { page, find, scene } = await harvestPage(1)
        const plum = () => scene().entities.find((one) => one.get(PlacementIdComponent)?.id === 'p-plum') as Actor
        const stands = (tileX: number, tileY: number) => {
          Object.assign(plum().get(TileTransformComponent) ?? {}, { tileX, tileY })
          plum().pos = vec((tileX + 0.5) * 16, (tileY + 0.5) * 16)
        }
        let isGone = false
        const keyDown = async (code: string) => {
          // Two tiles on in the moment of the press. An empty hole is on 17, 8.
          if (code === 'Space' && !isGone && find(FIRST)) {
            isGone = true
            stands(17, 12)
          }
          await page.keyDown(code)
        }
        const mia = await child(page, nothing, keyboard({ ...page, keyDown }))
        isGone = true
        await mia.settle()
        await mia.walkOnto(17, 9)
        Object.assign(plum().get(NpcRouteComponent) ?? {}, { behavior: 'still' })
        stands(17, 10)
        isGone = false
        await mia.talk('plum', 'carrot')
        expect(isGone).toBe(true)
        expect((await look(page))?.flags['plum-riddle']).toBe(true)
      },
      PATIENT,
    )
    await it(
      'asks again when the other one at this keyboard found something in that moment, and all look there',
      async () => {
        const { page, find, scene } = await harvestPage(2)
        let press = async () => {}
        const keyDown = async (code: string) => {
          if (code === 'KeyF') await press()
          await page.keyDown(code)
        }
        const players = await shareTheKeyboard({ ...page, keyDown })
        const handsOf = ({ turn }: { turn: string | null }) =>
          (players.find(({ who }) => who === turn) ?? players[0]).hands
        const place = { mapId: null, met: new Set<string>() }
        const [mia, ben] = await Promise.all(
          players.map(({ who, hands }) => child(pageOf(page, who), nothing, hands, { handsOf, place })),
        )
        await mia.settle()
        await mia.go('village')
        await until(page, 'both in the village', () => find(FIRST) && find(SECOND))
        await ben.walkOnto(24, 16)
        const mayor = scene().entities.find((one) => one.get(PlacementIdComponent)?.id === 'p-mayor') as Actor
        Object.assign(mayor.get(NpcRouteComponent) ?? {}, { behavior: 'still' })
        press = async () => {
          press = async () => {}
          await players[1].hands.steer(['ArrowDown'])
          await frames(page, 2)
          await players[1].hands.stop(['ArrowDown'])
          await players[1].hands.act()
        }
        await mia.talk('mayor')
        const run = await look(page)
        expect([run?.flags['tub-open'], run?.players[FIRST].talkedTo?.includes('mayor')]).toStrictEqual([true, true])
      },
      PATIENT,
    )
    await it(
      'comes along past a door on a slow device, and never goes through it',
      async () => {
        const { page, scene } = await harvestPage(1, { frameMs: SLOW_FRAME_MS })
        const mia = await child(page, nothing)
        await mia.settle()
        // Two tiles above the way back to the village, at 6, 28. The row they are in leads nowhere.
        const inTheForest = { targetMapId: 'forest', targetTileX: 6, targetTileY: 26, facing: 'down' } as const
        scene().mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, { ...inTheForest, playerId: FIRST })
        await until(page, 'the forest', (run) => mapOf(run) === 'forest' && run.playerTile)
        await (await child(page, nothing)).settle()
        const far = farAway(page)
        const goal = { x: 12, y: 27 }
        const end = Number(page.clock?.now()) + SOON_MS
        let run = await look(page)
        const isOver = () => Number(page.clock?.now()) > end
        const isThere = () => mapOf(run) !== 'forest' || Number(run?.playerTile?.x) >= goal.x - 2
        await walkNear(
          { who: FIRST, page: far, hands: keyboard(page) },
          async () => {
            run = await look(page)
            return goal
          },
          () => isOver() || isThere(),
          { mapId: 'forest' },
        )
        expect(mapOf(run)).toBe('forest')
        expect(isOver()).toBe(false)
      },
      PATIENT,
    )
    await it(
      'goes after the one who leads when it is their turn on another map',
      async () => {
        let deliver = () => {}
        const game = await harvestPage(2, { onFrame: () => deliver() })
        const far = farPlayer(game, SECOND, 'Fox')
        deliver = far.frame
        far.come()
        await until(game.page, 'the second hero', () => game.find(SECOND))
        const both = await company(game.page, nothing, [
          { who: FIRST, hands: keyboard(game.page) },
          { who: SECOND, hands: far.hands, page: far.page },
        ])
        await both.settle()
        // No door takes along whoever plays at another device, so the first is there alone.
        await both.go('kitchen')
        expect(game.find(SECOND)).toBe(undefined)
        await both.talk('p-flour-chest')
        expect(game.find(SECOND) !== undefined).toBe(true)
      },
      PATIENT,
    )
    await it(
      'is past the tile before a door on a slow device, and does not step back from the door',
      async () => {
        let deliver = () => {}
        const time = pageTime(() => deliver())
        const line = madeUpLine(() => time.now(), { delayMs: 30 })
        deliver = line.deliver
        const leader = await harvestPage(2, { time, frameMs: SLOW_FRAME_MS })
        const guest = await harvestPage(2, { time, me: SECOND, frameMs: SLOW_FRAME_MS })
        leader.engine.together.lead(line.host)
        const along = guest.engine.together.playAlong(line.guest)
        while (!along.isLooking || !guest.find(SECOND)) await leader.page.clock?.wait(100)
        await (await child(leader.page, nothing)).settle()
        const pressed: string[] = []
        const far = farAway(guest.page, () => 1)
        const keyDown = async (code: string) => {
          const run = await look(guest.page)
          if (mapOf(run) === 'garden' && Number(run?.playerTile?.y) < 10) pressed.push(code)
          await guest.page.keyDown(code)
        }
        const ben = await child(far, nothing, keyboard({ ...far, keyDown }))
        for (let turn = 0; turn < 3; turn++) {
          // The way of eight tiles ends on the tile before the door, which is at 7, 8.
          await ben.walkOnto(7, 17)
          pressed.length = 0
          await ben.go('kitchen')
          expect(pressed.includes('ArrowDown')).toBe(false)
          await ben.go('garden')
        }
      },
      PATIENT,
    )
    await it(
      'takes no step aside into the map that comes late, and so not out of its door again',
      async () => {
        let deliver = () => {}
        const time = pageTime(() => deliver())
        const line = madeUpLine(() => time.now(), { delayMs: 30 })
        deliver = line.deliver
        const leader = await harvestPage(2, { time })
        const guest = await harvestPage(2, { time, me: SECOND })
        leader.engine.together.lead(line.host)
        const along = guest.engine.together.playAlong(line.guest)
        while (!along.isLooking || !guest.find(SECOND)) await leader.page.clock?.wait(100)
        await (await child(leader.page, nothing)).settle()
        const { loader } = guest.engine as unknown as { loader: ProjectLoader }
        const show = loader.lookOn.bind(loader)
        let stands = () => {}
        const isBuilt = new Promise<void>((resolve) => {
          stands = resolve
        })
        loader.lookOn = async (start) => {
          await isBuilt
          await show(start)
        }
        const pressed: string[] = []
        let isAtTheDoor = false
        const keyDown = async (code: string) => {
          await guest.page.keyDown(code)
          if (!isAtTheDoor) return
          pressed.push(code)
          // Whoever leads has them through the door while they are still before it here.
          if (pressed.length === 1)
            leader.engine.mapEvents?.emit(EngineEvent.TELEPORT_REQUESTED, {
              ...{ targetMapId: 'kitchen', targetTileX: 5, targetTileY: 7, facing: 'up' },
              playerId: SECOND,
            })
          if (code === 'ArrowDown') stands()
        }
        const ben = await child(guest.page, nothing, keyboard({ ...guest.page, keyDown }))
        await ben.walkOnto(7, 11)
        isAtTheDoor = true
        await ben.go('kitchen')
        await leader.page.clock?.wait(2000)
        expect(pressed.includes('ArrowDown')).toBe(true)
        expect(mapOf(await look(guest.page))).toBe('kitchen')
      },
      PATIENT,
    )
    await it(
      'is past a door whose map comes late, and waits there instead of walking back',
      async () => {
        let deliver = () => {}
        const time = pageTime(() => deliver())
        const line = madeUpLine(() => time.now(), { delayMs: 200 })
        deliver = line.deliver
        const leader = await harvestPage(2, { time })
        const guest = await harvestPage(2, { time, me: SECOND, frameMs: SLOW_FRAME_MS })
        leader.engine.together.lead(line.host)
        const along = guest.engine.together.playAlong(line.guest)
        while (!along.isLooking || !guest.find(SECOND)) await leader.page.clock?.wait(100)
        await (await child(leader.page, nothing)).settle()
        const { loader } = guest.engine as unknown as { loader: ProjectLoader }
        const show = loader.lookOn.bind(loader)
        let isBack = false
        loader.lookOn = async (start) => {
          // As long as a slow device builds, or until they have turned round.
          for (const end = time.now() + buildsMs; !isBack && time.now() < end; ) await leader.page.clock?.wait(50)
          await show(start)
        }
        const keyDown = async (code: string) => {
          const run = await look(guest.page)
          // The door to the village is at 14, 22, and the meadow goes on behind it.
          if (code === 'ArrowUp' && mapOf(run) === 'garden' && Number(run?.playerTile?.y) > 22) isBack = true
          await guest.page.keyDown(code)
        }
        let [late, buildsMs] = [1, 1000]
        const far = farAway(guest.page, () => late)
        const ben = await child(far, nothing, keyboard({ ...far, keyDown }))
        const ends: unknown[] = []
        // From 13 on they look up once more a tile before the door, and a slower device is two past it by then.
        const ways = [
          { from: 18, slow: [1, 1000] },
          { from: 17, slow: [1, 1000] },
          { from: 16, slow: [1, 1000] },
          { from: 13, slow: [4, 2500] },
        ]
        for (const { from, slow } of ways) {
          await ben.walkOnto(14, from)
          ;[late, buildsMs] = slow
          await ben.go('village')
          ;[late, buildsMs] = [1, 1000]
          await leader.page.clock?.wait(2000)
          const end = [isBack, mapOf(await look(guest.page))]
          ends.push(end)
          if (end[0] || end[1] !== 'village') break
          await ben.go('garden')
        }
        expect(ends).toStrictEqual(ways.map(() => [false, 'village']))
      },
      PATIENT,
    )
    await it(
      'goes on soon when the leader puts them back from the door',
      async () => {
        let deliver = () => {}
        const time = pageTime(() => deliver())
        const line = madeUpLine(() => time.now(), { delayMs: 50 })
        deliver = line.deliver
        const leader = await harvestPage(2, { time })
        const guest = await harvestPage(2, { time, me: SECOND })
        leader.engine.together.lead(line.host)
        const along = guest.engine.together.playAlong(line.guest)
        while (!along.isLooking || !guest.find(SECOND)) await leader.page.clock?.wait(100)
        await (await child(leader.page, nothing)).settle()
        const ben = await child(guest.page, nothing, keyboard(guest.page))
        await ben.walkOnto(14, 15)
        const rows: number[] = []
        const row = (run: Awaited<ReturnType<typeof look>>) => Number(run?.playerTile?.y)
        // The door to the village is at 14, 22. The line is gone for the last steps, and the leader never hears of them.
        const breaks = async () => {
          await until(guest.page, 'near the door', (run) => row(run) >= 20)
          line.cut(true)
          rows.push(row(await until(guest.page, 'the door', (run) => row(run) >= 22)))
          await leader.page.clock?.wait(1500)
          line.cut(false)
          rows.push(row(await until(guest.page, 'before the door again', (run) => row(run) < 22)))
        }
        const since = time.now()
        await Promise.all([breaks(), ben.go('village')])
        expect(mapOf(await look(guest.page))).toBe('village')
        expect(rows[0]).toBe(22)
        expect(rows[1]).toBeLessThan(22)
        expect(time.now() - since).toBeLessThan(SOON_MS)
      },
      PATIENT,
    )
  })
}
