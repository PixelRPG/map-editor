import { describe, expect, it } from '@gjsify/unit'
import { createMapRemoveOp } from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'
import { until } from '@pixelrpg/engine/until'

import { twoGames, wait } from './two-games.test-data.ts'

export default async () => {
  await describe('the slow line of the tests with two games', async () => {
    const start = DOM_AVAILABLE ? it : it.skip

    await start('has a message under way until it has arrived', async () => {
      const rig = await twoGames()
      await rig.join()
      const isUnderWay = rig.slow(() => 10)
      // What they say to each other after joining.
      await until(() => !isUnderWay())
      await wait(20)
      const look = wait(10)
      rig.host.session?.sendProjectOp((ctx) => createMapRemoveOp({ ...ctx, mapId: 'gone' }))
      // Both timers are due by then: GJS runs the two, and only then what waits for either.
      const busyUntil = Date.now() + 40
      while (Date.now() < busyUntil);
      await look
      expect({ isUnderWay: isUnderWay(), arrived: rig.guest.projectOps.length }).toStrictEqual({
        isUnderWay: true,
        arrived: 0,
      })
      await until(() => !isUnderWay())
      expect(rig.guest.projectOps.length).toBe(1)
      await rig.close()
    })
  })
}
