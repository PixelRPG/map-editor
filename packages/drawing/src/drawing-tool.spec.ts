import { describe, expect, it } from '@gjsify/unit'

import { drawing, type Place } from './drawing.ts'
import { DrawingTool, placesReached } from './drawing-tool.ts'
import { pictureOf } from './picture.ts'

const at = (row: number, column: number) => ({ row, column })
const sorted = (places: readonly Place[]) => [...new Set(places.map(({ row, column }) => `${row},${column}`))].sort()

/** Two rooms with a wall between them. */
const rooms = pictureOf(drawing(['..#..', '..#a.', '..#..'], { '#': '#000000', a: '#ff0000' }))

export default async () => {
  await describe('what a drawing tool reaches', async () => {
    await it('is a line without a gap, however fast the hand is', async () => {
      const move = { from: at(0, 0), to: at(0, 3) }
      expect(sorted(placesReached(DrawingTool.Pencil, rooms, move, false))).toStrictEqual(['0,0', '0,1', '0,2', '0,3'])
      expect(placesReached(DrawingTool.Eraser, rooms, move, false).length).toBe(4)
    })

    await it('is the same on both sides with the mirror', async () => {
      const move = { from: at(1, 0), to: at(2, 0) }
      expect(sorted(placesReached(DrawingTool.Pencil, rooms, move, true))).toStrictEqual(['1,0', '1,4', '2,0', '2,4'])
    })

    await it('ends at the wall for a fill, and leaves out what is drawn on the other side', async () => {
      const move = { from: at(0, 0), to: at(0, 0) }
      const room = ['0,0', '0,1', '1,0', '1,1', '2,0', '2,1']
      expect(sorted(placesReached(DrawingTool.Fill, rooms, move, false))).toStrictEqual(room)
      const other = ['0,3', '0,4', '1,4', '2,3', '2,4']
      expect(sorted(placesReached(DrawingTool.Fill, rooms, move, true))).toStrictEqual([...room, ...other].sort())
    })

    await it('is nothing for the one that picks a colour', async () => {
      expect(placesReached(DrawingTool.Pick, rooms, { from: at(0, 0), to: at(2, 2) }, true)).toStrictEqual([])
    })
  })
}
