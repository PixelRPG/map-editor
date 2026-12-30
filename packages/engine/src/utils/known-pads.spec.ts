/** Which gamepads the one who plays alone is not asked about. */

import { describe, expect, it } from '@gjsify/unit'
import { standInPad } from './gamepad.fixture.ts'
import { readGamepad } from './gamepad.ts'
import { followKnown, isKnown, type KnownPads, withKnown, withoutKnown } from './known-pads.ts'

const look = (known: KnownPads, ...makes: (string | null)[]) =>
  followKnown(
    known,
    makes.map((id) => (id === null ? null : readGamepad(standInPad([], [0, 0], { id })))),
  )
const places = (known: KnownPads, ...makes: (string | null)[]) => {
  const now = look(known, ...makes)
  return makes.flatMap((_, place) => (isKnown(now, place) ? [place] : []))
}

export default async () => {
  await describe('a gamepad that is known', async () => {
    const one = withKnown([], 0, 'A')

    await it('stays known at its place, and the list the same', async () => {
      expect(look(one, 'A', 'A') === one).toBe(true)
      expect(places(one, 'A', 'A')).toStrictEqual([0])
      expect(withKnown(one, 0, 'A') === one).toBe(true)
    })

    await it('is known again when it comes back, wherever', async () => {
      const gone = look(one, null)
      expect(places(gone, null, null, 'A')).toStrictEqual([2])
      expect(places(gone, 'B')).toStrictEqual([])
      expect(places(look(gone, 'B'), 'B', 'A')).toStrictEqual([1])
    })

    await it('is one for one: a second of its make is another one', async () => {
      expect(places(look(one, null), 'A', 'A')).toStrictEqual([0])
      const both = withKnown(one, 1, 'A')
      expect(places(look(both, null, null), 'A', 'A', 'A')).toStrictEqual([0, 1])
      expect(places(withoutKnown(both, 0), 'A', 'A')).toStrictEqual([1])
    })
  })
}
