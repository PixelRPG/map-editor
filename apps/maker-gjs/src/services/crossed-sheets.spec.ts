import { describe, expect, it } from '@gjsify/unit'
import { createSpriteSetRemoveOp } from '@pixelrpg/engine'

import { CrossedSheets } from './crossed-sheets.ts'

const removal = createSpriteSetRemoveOp({ peerId: 'tom', seq: 1, spriteSetId: 'trees' })

export default async () => {
  await describe('a delete that comes from a friend', async () => {
    await it('is crossed as long as they had not got the sheet that was sent to them', async () => {
      const [ours, theirs] = [new CrossedSheets(), new CrossedSheets()]
      const isCrossed = () => ours.isCrossed(theirs.removing(removal))
      const seen = [isCrossed()]
      ours.sending('trees')
      seen.push(isCrossed())
      theirs.arrived()
      seen.push(isCrossed())
      ours.sending('water')
      seen.push(isCrossed())
      ours.sending('trees')
      theirs.arrived()
      seen.push(isCrossed())
      theirs.arrived()
      seen.push(isCrossed())
      expect(seen).toStrictEqual([false, true, false, false, true, false])
    })

    await it('counts from an older app, which does not say what it had got', async () => {
      const ours = new CrossedSheets()
      ours.sending('trees')
      expect(ours.isCrossed(removal)).toBe(false)
    })
  })
}
