import { describe, expect, it } from '@gjsify/unit'

import { editedById, editedLike, type Overruled } from './json-edit.ts'

const thing = (x: number, lines: string[], more: object[] = []) => ({
  x,
  components: [{ type: 'dialogue', lines }, ...more],
})
const light = { type: 'light', size: 2 }

export default async () => {
  await describe('an edit put on top of another one', async () => {
    const from = thing(1, ['a', 'b'])

    await it('changes what it changed and leaves the rest', async () => {
      expect(editedLike(thing(1, ['a', 'B']), from, thing(5, ['A', 'b']))).toStrictEqual(thing(5, ['A', 'B']))
    })

    await it('is the same when it comes twice', async () => {
      const to = thing(5, ['A', 'b'], [light])
      const once = editedLike(thing(1, ['a', 'B']), from, to)
      expect(editedLike(once, from, to)).toStrictEqual(once)
    })

    await it('leaves what it was given alone', async () => {
      const now = thing(1, ['a', 'B'])
      editedLike(now, from, thing(5, ['A', 'b']))
      expect(now).toStrictEqual(thing(1, ['a', 'B']))
    })

    await it('adds and takes away a component beside a changed one', async () => {
      const lit = thing(1, ['a', 'b'], [light])
      expect(editedLike(thing(1, ['a', 'B']), from, lit)).toStrictEqual(thing(1, ['a', 'B'], [light]))
      expect(editedLike(thing(1, ['a', 'B'], [light]), lit, from)).toStrictEqual(thing(1, ['a', 'B']))
    })

    await it('takes a list as a whole once its positions mean something else', async () => {
      expect(editedLike(thing(1, ['new', 'a', 'b']), from, thing(1, ['A', 'b']))).toStrictEqual(thing(1, ['A', 'b']))
    })

    await it('says which values it won over, and only those', async () => {
      const told: Overruled[] = []
      editedLike({ a: 2, b: { c: 'x' }, d: 5 }, { a: 1, b: { c: 'o' }, d: 5 }, { a: 1, b: { c: 'y' }, d: 6 }, (one) =>
        told.push(one),
      )
      expect(told).toStrictEqual([{ path: ['b', 'c'], was: 'x', next: 'y' }])
    })

    await it('knows the records of a list by their id', async () => {
      const list = (...ids: string[]) => ids.map((id) => ({ id, name: id }))
      const from = list('a', 'b')
      const both = editedById(list('b', 'x'), from, [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, ...list('y')])
      expect(both).toStrictEqual([{ id: 'b', name: 'B' }, ...list('y', 'x')])
      expect(editedById(from, from, list('b'))).toStrictEqual(list('b'))
      const mine: { id: string; path: string; licence?: string } = { id: 'n', path: '1', licence: 'l' }
      const theirs = { id: 'n', path: '2' }
      expect(editedById([mine], [], [theirs])).toStrictEqual([theirs])
    })

    await it('takes a key away', async () => {
      const [before, after] = [{ x: 1, overrides: { name: 'n' } }, { x: 1 }] as { x: number; overrides?: object }[]
      expect(editedLike({ ...before, x: 2 }, before, after)).toStrictEqual({ x: 2 })
    })

    await it('ends the same for both people when the edits cross', async () => {
      const steps = [
        [from, thing(1, ['A', 'b'])],
        [from, thing(2, ['a', 'b'])],
        [from, thing(1, ['a', 'c'], [light])],
        [from, thing(1, ['a', 'b', 'c'])],
        [from, thing(1, ['a', 'b'], [{ type: 'sound', id: 's' }])],
        [thing(1, ['a', 'b'], [light]), from],
      ] as const
      for (const [hostFrom, hostTo] of steps) {
        for (const [guestFrom, guestTo] of steps) {
          const start = thing(1, ['a', 'b'], hostFrom === from && guestFrom === from ? [] : [light])
          const byHost = (now: typeof start) => editedLike(now, hostFrom, hostTo)
          const byGuest = (now: typeof start) => editedLike(now, guestFrom, guestTo)
          // The guest puts its own edit on top again once the host's comes in.
          expect(byGuest(byHost(byGuest(start)))).toStrictEqual(byGuest(byHost(start)))
        }
      }
    })
  })
}
