import { describe, expect, it } from '@gjsify/unit'

import { type BakeJob, BakeQueue } from './bake-queue.ts'

export default async () => {
  await describe('BakeQueue', async () => {
    const setUp = () => {
      const done: string[] = []
      let woken = 0
      const queue = new BakeQueue(() => woken++)
      const job = (name: string, rank: number, steps = 1): BakeJob => ({
        rank,
        *bake() {
          for (let step = 1; step < steps; step++) {
            done.push(`${name}${step}`)
            yield
          }
          done.push(name)
        },
      })
      return { done, queue, job, woken: () => woken }
    }

    await it('does the lowest rank first, and wakes once for all of them', async () => {
      const { done, queue, job, woken } = setUp()
      for (const [name, rank] of [
        ['far', 2],
        ['near', 0],
        ['next', 1],
      ] as const)
        queue.add(job(name, rank))
      expect(queue.run(() => false)).toBe(false)
      expect([done.join(' '), woken()]).toStrictEqual(['near next far', 1])
      queue.add(job('again', 0))
      expect(woken()).toBe(2)
    })

    await it('stops when its turn is over, in the middle of a job, and goes on there', async () => {
      const { done, queue, job } = setUp()
      queue.add(job('long', 0, 3))
      expect([queue.run(() => true), done.join(' ')]).toStrictEqual([true, 'long1'])
      expect([queue.run(() => false), done.join(' ')]).toStrictEqual([false, 'long1 long2 long'])
    })

    await it('forgets a job that is taken out, also one at work', async () => {
      const { done, queue, job } = setUp()
      const [first, second] = [job('first', 0, 3), job('second', 1)]
      queue.add(first)
      queue.add(second)
      queue.run(() => true)
      queue.remove(first)
      queue.remove(second)
      expect([queue.isIdle, queue.run(() => false), done.join(' ')]).toStrictEqual([true, false, 'first1'])
    })

    await it('goes on with the next one after a job that fails', async () => {
      const { done, queue, job } = setUp()
      const warn = console.warn
      let warnings = 0
      console.warn = () => warnings++
      queue.add({
        rank: 0,
        // biome-ignore lint/correctness/useYield: it fails before it could
        *bake() {
          throw new Error('no picture')
        },
      })
      queue.add(job('next', 1))
      queue.run(() => false)
      console.warn = warn
      expect([done.join(' '), warnings]).toStrictEqual(['next', 1])
    })
  })
}
