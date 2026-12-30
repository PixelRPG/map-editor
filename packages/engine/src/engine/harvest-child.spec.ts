/** The child who plays "Runaway Harvest" in the scripts and the random games, where another hero stands in the only way. */

import { describe, expect, it } from '@gjsify/unit'
import { child } from '../../../../scripts/browser/harvest-child.mjs'
import { keyboard } from '../../../../scripts/browser/player.mjs'
import { madeUpLine } from '../play-line/made-up-line.fixture.ts'
import { harvestPage } from './harvest-page.fixture.ts'
import { pageTime } from './page-time.fixture.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { SECOND } from './seated-rig.ts'

/** Right before the only door of the kitchen, which is at 5, 8. */
const BEFORE_THE_DOOR = [5, 7] as const
/** Much less than a child tries it for (`TASK_MS`). */
const SOON_MS = 20_000
/** Two whole games are opened for each. */
const PATIENT = { timeout: 60_000 }
const nothing = async () => {}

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
  await ben.arrive('kitchen')
  return { time, mia, ben }
}

export default async () => {
  await describe('A child who plays "Runaway Harvest" at a device of their own', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }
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
  })
}
