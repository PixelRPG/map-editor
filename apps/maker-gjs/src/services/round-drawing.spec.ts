import { describe, expect, it } from '@gjsify/unit'

import { RoundDrawing } from './round-drawing.ts'

/** An editor with `ann` and `bob` on the map, who walk a round, and a record of what it was told. */
function editor() {
  const walkers = new Set(['ann', 'bob'])
  const told: string[] = []
  let missed = 0
  const rounds = new RoundDrawing({
    canDraw: (id) => walkers.has(id),
    arm: (id) => told.push(`arm:${id}`),
    setDrawing: (drawing) => told.push(drawing ? 'bar' : 'no bar'),
    uncover: (id) => {
      told.push(`uncover:${id}`)
      return () => told.push('back')
    },
    missedStops: () => missed,
    showMissed: (count) => told.push(`missed:${count}`),
    refresh: (id) => told.push(`refresh:${id}`),
  })
  return {
    rounds,
    walkers,
    setMissed: (count: number) => {
      missed = count
    },
    /** What was told since the last call. */
    told: () => told.splice(0).join(' '),
  }
}

export default async () => {
  await describe('drawing a round in the map editor', async () => {
    await it('gives the taps to one round, says so, and gives them back once', async () => {
      const { rounds, told } = editor()
      rounds.start('ann')
      expect([told(), rounds.isDrawing]).toStrictEqual(['arm:ann bar missed:0 uncover:ann', true])
      rounds.start('ann')
      expect(told()).toBe('')
      rounds.finish()
      rounds.finish()
      expect([told(), rounds.isDrawing]).toStrictEqual(['arm:null no bar back', false])
    })

    await it('does not start for somebody who walks no round', async () => {
      const { rounds, told } = editor()
      rounds.start('chest')
      expect([told(), rounds.isDrawing]).toStrictEqual(['', false])
    })

    await it('refreshes the page on a tap for the one it draws, and only then', async () => {
      const { rounds, told } = editor()
      rounds.stopTapped('ann')
      rounds.start('ann')
      told()
      rounds.stopTapped('bob')
      rounds.stopTapped('ann')
      expect(told()).toBe('refresh:ann')
    })

    await it('goes on while the same one is shown, and follows its crosses', async () => {
      const { rounds, setMissed, told } = editor()
      rounds.start('ann')
      told()
      setMissed(2)
      rounds.selectionShown('ann')
      setMissed(0)
      rounds.thingsChanged()
      expect([told(), rounds.isDrawing]).toStrictEqual(['missed:2 missed:0', true])
    })

    await it('ends when something else is selected, or nothing', async () => {
      for (const shown of ['bob', null]) {
        const { rounds, told } = editor()
        rounds.start('ann')
        told()
        rounds.selectionShown(shown)
        expect([told(), rounds.isDrawing]).toStrictEqual(['arm:null no bar back', false])
      }
    })

    await it('ends when a friend takes the one away or lets it do something else', async () => {
      const { rounds, walkers, told } = editor()
      rounds.start('ann')
      told()
      walkers.delete('bob')
      rounds.thingsChanged()
      expect(rounds.isDrawing).toBe(true)
      told()
      walkers.delete('ann')
      rounds.thingsChanged()
      expect([told(), rounds.isDrawing]).toStrictEqual(['arm:null no bar back', false])
    })
  })
}
