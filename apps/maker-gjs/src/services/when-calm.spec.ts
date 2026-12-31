import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

import { whenCalm } from './when-calm.ts'

export default async () => {
  await describe('what waits until it is calm', async () => {
    await it('is done once for all that comes right after each other, and again for what comes later', async () => {
      let done = 0
      const call = whenCalm(() => done++, 10)
      for (let i = 0; i < 5; i++) call()
      expect(done).toBe(0)
      await until(() => done > 0)
      expect(done).toBe(1)
      call()
      await until(() => done > 1)
      expect(done).toBe(2)
    })
  })
}
