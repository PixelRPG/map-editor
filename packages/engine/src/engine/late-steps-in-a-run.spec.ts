/** The words of somebody who plays along come late where the run is led, all of them: two whole engines. */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import { child } from '../../../../scripts/browser/harvest-child.mjs'
import { look, mapOf, until } from '../../../../scripts/browser/player.mjs'
import { InputSourceComponent } from '../components/index.ts'
import { madeUpLine } from '../play-line/made-up-line.fixture.ts'
import type { RunLeader } from '../play-line/run-leader.ts'
import type { InputIntent } from '../utils/player-input.ts'
import { harvestPage } from './harvest-page.fixture.ts'
import { pageTime } from './page-time.fixture.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { SECOND } from './seated-rig.ts'
import { GUEST, playTwo } from './two-devices-rig.ts'

type Rig = Awaited<ReturnType<typeof playTwo>>
type Button = 'actionHeld' | 'attackHeld'
const RIGHT = { moveX: 1, moveY: 0 }
const DOWN = { moveX: 0, moveY: 1 }
/** World pixels a hero goes in a ms. */
const SPEED = 0.096
/** As far behind the leader follows somebody. */
const FOLLOWED_MS = 1000
/** Two frames of each, in which a place is still on its way. */
const NEAR_PX = 4

const hero = (rig: Rig, at: 'leader' | 'guest'): Actor => {
  const found = rig.hero(rig[at], GUEST)
  if (!found) throw new Error(`The guest has no hero at the ${at}`)
  return found
}
const wish = (rig: Rig, wish: Partial<InputIntent>, ms: number) => {
  rig.guest.wish = wish
  return rig.pass(ms)
}

/** Up to which moment the guest's hero has walked where the run is led. */
function playedMs({ leader }: Rig): number {
  const { leader: led } = leader.game.engine.together as unknown as { leader: RunLeader }
  const { guests } = led as unknown as { guests: Set<{ hands: { playedMs: number | null } | null }> }
  return [...guests][0]?.hands?.playedMs ?? 0
}

/**
 * Watch from now on: how far the leader goes on by the clock of the guest in one frame, how far
 * the guest's hero is moved back or aside in one frame at their device, and how often, and the presses the leader does.
 */
function watch(rig: Rig) {
  const seen = { leap: 0, back: 0, backs: 0, actionHeld: 0, attackHeld: 0 }
  const was = { actionHeld: false, attackHeld: false }
  let played = playedMs(rig)
  let { x, y } = hero(rig, 'guest').pos
  rig.eachFrame(() => {
    seen.leap = Math.max(seen.leap, playedMs(rig) - played)
    played = playedMs(rig)
    const now = hero(rig, 'guest').pos
    // All of them go right or down here.
    const back = Math.hypot(Math.min(0, now.x - x), Math.min(0, now.y - y))
    seen.back = Math.max(seen.back, back)
    if (back > 1) seen.backs++
    ;({ x, y } = now)
    const input = hero(rig, 'leader').get(InputSourceComponent)
    for (const button of ['actionHeld', 'attackHeld'] as Button[]) {
      if (input?.[button] && !was[button]) seen[button]++
      was[button] = Boolean(input?.[button])
    }
  })
  return seen
}

/** While `meanwhile` goes on the leader draws and tells, and what the guest says waits. Then all of it comes at once. */
async function late(rig: Rig, meanwhile: () => Promise<void>): Promise<void> {
  rig.line.sleep('host')
  await meanwhile()
  rig.line.sleep(null)
}

const open = () => playTwo({ size: [60, 40], isSmooth: true, weather: { delayMs: 20 } })

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('somebody whose words come late where the run is led', async () => {
    for (const ms of [1100, 1600])
      await it(`is put back once, by what is over the second and not by all of it, when they are ${ms} ms late`, async () => {
        const rig = await open()
        await wish(rig, RIGHT, 400)
        const from = hero(rig, 'guest').pos.x
        const seen = watch(rig)
        await late(rig, () => rig.pass(ms))
        await rig.pass(1000)
        // A frame of the leader, and the 66 ms they go on without a word.
        expect(seen.leap).toBeGreaterThan(30)
        expect(seen.leap).toBeLessThan(ms - FOLLOWED_MS + 20)
        expect(seen.back).toBeLessThan(seen.leap * SPEED)
        // Less than a tile is spread over some frames, in which they still go on.
        expect(seen.backs).toBe(ms > 1200 ? 1 : 0)
        await wish(rig, {}, 1500)
        const now = hero(rig, 'guest').pos.x
        expect(Math.abs(now - hero(rig, 'leader').pos.x)).toBeLessThan(1)
        // All the rest was gone.
        expect(now - from).toBeGreaterThan((ms + 1000 - seen.leap) * SPEED - NEAR_PX)
      })

    for (const button of ['actionHeld', 'attackHeld'] as Button[])
      for (const isStanding of [false, true])
        await it(`presses a button once (${button}) in the part that is left out, ${isStanding ? 'standing' : 'on the way'}`, async () => {
          const rig = await open()
          const way = isStanding ? {} : RIGHT
          await wish(rig, way, 400)
          const seen = watch(rig)
          await late(rig, async () => {
            await wish(rig, way, 150)
            await wish(rig, { ...way, [button]: true }, 60)
            await wish(rig, way, 1500)
          })
          await rig.pass(1500)
          const other = button === 'actionHeld' ? 'attackHeld' : 'actionHeld'
          expect([seen[button], seen[other]]).toStrictEqual([1, 0])
        })

    await it('goes on the way they hold where it is cut, though they took it in the part that is left out', async () => {
      const rig = await open()
      await wish(rig, RIGHT, 400)
      const there = hero(rig, 'leader')
      const before = { x: there.pos.x, y: there.pos.y }
      await late(rig, async () => {
        await wish(rig, RIGHT, 200)
        await wish(rig, DOWN, 1400)
      })
      await wish(rig, DOWN, 300)
      // Down for the last second and since then, and no step to the right any more.
      expect(there.pos.x - before.x).toBeLessThan(150 * SPEED)
      expect(there.pos.y - before.y).toBeGreaterThan(250 * SPEED)
      await wish(rig, {}, 1500)
      expect(there.pos.y - before.y).toBeGreaterThan(1200 * SPEED)
      const here = hero(rig, 'guest')
      expect(Math.hypot(here.pos.x - there.pos.x, here.pos.y - there.pos.y)).toBeLessThan(1)
    })

    await it('goes on from where they are after the line was gone, and does nothing of before', async () => {
      const rig = await open()
      await wish(rig, RIGHT, 400)
      const seen = watch(rig)
      rig.line.cut(true)
      await wish(rig, { ...RIGHT, attackHeld: true }, 60)
      await wish(rig, RIGHT, 1340)
      const there = hero(rig, 'leader')
      const before = there.pos.x
      rig.line.cut(false)
      await wish(rig, {}, 1000)
      // What they held when it was back, until they let go: a way there and back, and no second of old steps.
      expect(there.pos.x - before).toBeLessThan(100 * SPEED)
      expect(seen.attackHeld).toBe(0)
      expect(Math.abs(hero(rig, 'guest').pos.x - there.pos.x)).toBeLessThan(1)
    })

    await it('is through the door they walked to, and not put back while they stand on it', async () => {
      let deliver = () => {}
      let watches = () => {}
      const time = pageTime(() => deliver())
      const line = madeUpLine(() => time.now(), { delayMs: 20 })
      deliver = line.deliver
      const leader = await harvestPage(2, { time })
      const guest = await harvestPage(2, { time, me: SECOND, onFrame: () => watches() })
      leader.engine.together.lead(line.host)
      const along = guest.engine.together.playAlong(line.guest)
      const wait = async (ms: number) => leader.page.clock?.wait(ms)
      while (!along.isLooking || !guest.find(SECOND)) await wait(100)
      const nothing = async () => {}
      await (await child(leader.page, nothing)).settle()
      // Six tiles above the door to the village, which is at 14, 22.
      await (await child(guest.page, nothing)).walkOnto(14, 16)
      await wait(500)
      let back = 0
      let last = 0
      const since = time.now()
      line.sleep('host')
      await guest.page.keyDown('ArrowDown')
      watches = () => {
        const y = guest.engine.currentMapId === 'garden' ? (guest.find(SECOND)?.pos.y ?? last) : last
        back = Math.max(back, last - y)
        last = y
      }
      await until(guest.page, 'the door', (run) => Number(run.playerTile?.y) >= 22)
      await guest.page.keyUp('ArrowDown')
      const walked = time.now() - since
      await wait(1600 - walked)
      // They went for less than a second, and stood for the rest.
      expect(walked).toBeLessThan(FOLLOWED_MS + 100)
      expect(mapOf(await look(guest.page))).toBe('garden')
      line.sleep(null)
      await wait(2500)
      expect(back).toBeLessThan(1)
      expect(mapOf(await look(guest.page))).toBe('village')
    })
  })
}
