import { describe, expect, it } from '@gjsify/unit'
import { Color } from 'excalibur'

import { RimmedRectangle } from './rimmed-rectangle.ts'

export default async () => {
  await describe('RimmedRectangle', async () => {
    if (typeof document === 'undefined') {
      await it.skip('needs a document for a picture')
    } else {
      await it('draws a dark line on the inside of its own', async () => {
        const frame = new RimmedRectangle({
          width: 16,
          height: 16,
          color: Color.Transparent,
          strokeColor: Color.Blue,
          lineWidth: 2,
        })
        const drawn: unknown[] = []
        const ctx = {
          lineWidth: 2,
          strokeStyle: Color.Blue.toString(),
          fillRect() {},
          strokeRect(...box: number[]) {
            drawn.push([ctx.strokeStyle, ctx.lineWidth, ...box])
          },
        }
        frame.execute(ctx as unknown as CanvasRenderingContext2D)
        expect(drawn).toStrictEqual([
          [Color.Blue.toString(), 2, 0, 0, 16, 16],
          [Color.fromHex('#1a1a1a').toString(), 1, 1.5, 1.5, 13, 13],
        ])
      })
    }
  })
}
