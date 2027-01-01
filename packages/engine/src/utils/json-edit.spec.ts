import { describe, expect, it } from '@gjsify/unit'

import { editedById, editedLike, type OnOverruled, type Overruled, takenBack } from './json-edit.ts'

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

    await it('keeps the lines both of them added', async () => {
      const lines = (now: string, was: string, to: string) =>
        editedLike(now.split(' '), was.split(' '), to.split(' ')).join(' ')
      expect(lines('new a b', 'a b', 'A b')).toBe('new A b')
      expect(lines('a b x', 'a b', 'a b y')).toBe('a b x y')
      expect(lines('a x b', 'a b', 'y a b')).toBe('y a x b')
      // Taken away by one, and the same words added by both.
      expect(lines('a c', 'a b c', 'a b c d')).toBe('a c d')
      expect(lines('a b x', 'a b', 'a b x y')).toBe('a b x y')
      expect(editedLike<{ l?: string[] }>({ l: ['x'] }, {}, { l: ['y'] })).toStrictEqual({ l: ['x', 'y'] })
    })

    await it('takes a list nobody writes by hand as one value, with or without ids', async () => {
      const long = Array.from({ length: 501 }, (_, i) => ({ id: `step-${i}` }))
      expect(editedLike([{ id: 'mine' }], [], long)).toStrictEqual(long)
      const lines = long.map(({ id }) => id)
      expect(editedLike(['mine'], [], lines)).toStrictEqual(lines)
    })

    await it('keeps the steps both of them added, also two of one id', async () => {
      const step = (id: string, text = id) => ({ id, type: 'show-text', text })
      const [say, ask] = [step('say'), step('ask')]
      const [mine, theirs] = [step('say-2', 'mine'), step('say-2', 'theirs')]
      const both = editedLike([say, theirs, ask], [say, ask], [say, mine, ask])
      expect(both).toStrictEqual([say, theirs, { ...mine, id: 'say-2-2' }, ask])
      expect(editedLike(both, [say, ask], [say, mine, ask])).toStrictEqual(both)
      expect(editedLike([theirs], [], [mine])).toStrictEqual([theirs, { ...mine, id: 'say-2-2' }])
    })

    await it('keeps the order of who moved a step, and the new one behind its neighbour', async () => {
      const list = (ids: string) => [...ids].map((id) => ({ id }))
      const order = (now: string, was: string, to: string) =>
        editedLike(list(now), list(was), list(to))
          .map(({ id }) => id)
          .join('')
      expect(order('abxc', 'abc', 'cab')).toBe('cabx')
      expect(order('cab', 'abc', 'abxc')).toBe('cabx')
      expect(order('abcx', 'abc', 'abc')).toBe('abcx')
      expect(order('ac', 'abc', 'abyc')).toBe('ayc')
    })

    await it('leaves a step that one took away and the other changed', async () => {
      const [was, changed] = [
        { id: 'a', text: 'old' },
        { id: 'a', text: 'new' },
      ]
      expect(editedLike([changed], [was], [])).toStrictEqual([changed])
      expect(editedLike([], [was], [changed])).toStrictEqual([changed])
      expect(editedLike([was], [was], [])).toStrictEqual([])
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

    await it('takes how a picture moves as one choice, whoever made it last', async () => {
      const steps = (...ids: number[]) => ({ frames: ids.map((spriteId) => ({ spriteId, duration: 200 })) })
      const was = { id: 1, moves: steps(1, 2) }
      const moving = (moves: unknown) => ({ id: 1, moves })
      const told: unknown[] = []
      const tell: OnOverruled = ({ path }) => told.push(path)
      const now = editedLike(moving(steps(1, 2, 3)) as typeof was, was, moving(steps(4, 1, 2)) as typeof was, tell)
      expect(now).toStrictEqual(moving(steps(4, 1, 2)))
      expect(told).toStrictEqual([['moves']])
      const fast = { way: 'flows', speed: 'fast' }
      expect(editedLike<object>(moving(fast), { id: 1 }, moving({ way: 'sways' }))).toStrictEqual(
        moving({ way: 'sways' }),
      )
      // Whoever takes their choice back leaves the other one alone.
      expect(takenBack(moving(fast), moving({ way: 'sways' }), moving(steps(1, 2)))).toStrictEqual(moving(fast))
    })

    await it('keeps the steps both of two people drew for one picture, and nobody else wins over a stroke', async () => {
      const steps = (...all: [id: string, duration: number, colour?: string][]) => ({
        id: 1,
        moves: {
          steps: all.map(([id, duration, a]) => ({ id, duration, ...(a && { colours: { a }, rows: ['a'] }) })),
        },
      })
      const was = steps(['picture', 400], ['one', 200, '#111111'])
      const now = steps(['picture', 400], ['one', 200, '#222222'], ['mine', 200])
      const told: unknown[] = []
      const tell: OnOverruled = ({ path }) => told.push(path)
      const theirs = steps(['picture', 400], ['theirs', 100, '#333333'], ['one', 300, '#111111'])
      const both = editedLike<object>(now, was, theirs, tell) as typeof was
      expect(both.moves.steps.map(({ id, duration, colours }) => [id, duration, colours?.a])).toStrictEqual([
        ['picture', 400, undefined],
        ['theirs', 100, '#333333'],
        ['one', 300, '#222222'],
        ['mine', 200, undefined],
      ])
      expect(told).toStrictEqual([])
      // One that went is gone, and a ready-made way is still one choice.
      expect(editedLike<object>(now, was, steps(['picture', 400]))).toStrictEqual(
        steps(['picture', 400], ['mine', 200]),
      )
      const sways = { id: 1, moves: { way: 'sways' } }
      expect(editedLike<object>(now, was, sways)).toStrictEqual(sways)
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
