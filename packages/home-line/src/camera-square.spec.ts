import { describe, expect, it } from '@gjsify/unit'

import { cameraSquare } from './camera-square.ts'

const TEXT = 'HTTP://192.168.178.2:4280/K7M2X9PQ'
/** What `qrencode -v 2 -l M` makes of that text. */
const KNOWN = [
  '####### #   # # # #######',
  '#     # #   # #   #     #',
  '# ### # #  ###### # ### #',
  '# ### #  ##  #    # ### #',
  '# ### # ####   #  # ### #',
  '#     #    #      #     #',
  '####### # # # # # #######',
  '          #  # #         ',
  '#  #######  # ####  # ###',
  ' ##  #   # # ## #######  ',
  '####  ##  # ## # #  #   #',
  '   #   ####  ## #  # # # ',
  '#  # #### ## ### # #   # ',
  '#   ## ## # ######  # #  ',
  '### ####  #       ##  #  ',
  '#  ### #### ### #### # ##',
  '# #####  # ###  ##### ###',
  '        #### #  #   ##   ',
  '####### ##  # ### # #####',
  '#     # #  # # ##   # ###',
  '# ### # ## #### ####### #',
  '# ### # # # # #       ###',
  '# ### #   ####  # ##   ##',
  '#     #    #####  ###  # ',
  '####### ####   #### # ###',
]
/** What stands in the two rows and the column every reader looks for first. */
const FINDER = ['#######', '#     #', '# ### #', '# ### #', '# ### #', '#     #', '#######']

export default async () => {
  await describe('the square for a camera', async () => {
    await it('is field for field the one another program makes', async () => {
      expect(cameraSquare(TEXT)).toStrictEqual(KNOWN)
    })

    await it('has the longest address of a home network in the same size', async () => {
      const square = cameraSquare('HTTP://192.168.178.161:4284/K7M2X9PQ')
      expect([square.length, ...new Set(square.map((row) => row.length))]).toStrictEqual([25, 25])
      const corner = (rows: readonly string[], from: number) => rows.map((row) => row.slice(from, from + 7))
      expect(corner(square.slice(0, 7), 0)).toStrictEqual(FINDER)
      expect(corner(square.slice(0, 7), 18)).toStrictEqual(FINDER)
      expect(corner(square.slice(18), 0)).toStrictEqual(FINDER)
    })

    await it('is not made of what would not fit, or could not be read', async () => {
      for (const text of ['http://192.168.178.2', 'A'.repeat(39)]) {
        let problem: unknown = null
        try {
          cameraSquare(text)
        } catch (error) {
          problem = error
        }
        expect(problem instanceof RangeError).toBe(true)
      }
    })
  })
}
