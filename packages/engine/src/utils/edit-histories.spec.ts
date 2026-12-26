import { describe, expect, it } from '@gjsify/unit'
import type { Command } from '../commands/types.ts'
import { EditHistories } from './edit-histories.ts'

/** A step that holds `values` values. */
const step = (name: string, values = 1): Command => ({
  kind: 'test',
  label: name,
  payload: Array(values - 1).fill(0),
  apply() {},
  revert() {},
})

/** Do `commands` on `mapId`, as the map on screen. */
function work(histories: EditHistories, mapId: string, ...commands: Command[]): void {
  const stack = histories.open(mapId)
  for (const command of commands) {
    stack.commands.push(command)
    stack.cursor = stack.commands.length
    histories.trim()
  }
}

const labels = (histories: EditHistories, mapId: string) => histories.open(mapId).commands.map(({ label }) => label)

export default async () => {
  await describe('EditHistories', async () => {
    await it('keeps the newest steps of a map', async () => {
      const histories = new EditHistories({ steps: 2, values: 100 })
      work(histories, 'village', step('a'), step('b'), step('c'))
      expect(labels(histories, 'village')).toStrictEqual(['b', 'c'])
      expect(histories.open('village').cursor).toBe(2)
    })

    await it('lets go of the map left longest ago when all hold too much', async () => {
      const histories = new EditHistories({ steps: 10, values: 10 })
      work(histories, 'village', step('a', 4), step('b', 4))
      work(histories, 'cave', step('c', 4))
      expect(labels(histories, 'village')).toStrictEqual(['b'])
      work(histories, 'cave', step('d', 9))
      expect(labels(histories, 'cave')).toStrictEqual(['d'])
      expect(labels(histories, 'village')).toStrictEqual([])
    })

    await it('keeps the newest step, however large', async () => {
      const histories = new EditHistories({ steps: 10, values: 10 })
      work(histories, 'village', step('a'), step('fill', 500))
      expect(labels(histories, 'village')).toStrictEqual(['fill'])
    })

    await it('drops steps that were all taken back together', async () => {
      const histories = new EditHistories({ steps: 10, values: 10 })
      work(histories, 'village', step('a', 4), step('b', 4))
      histories.open('village').cursor = 0
      work(histories, 'cave', step('c', 4))
      // "b" could not be done again without "a".
      expect(labels(histories, 'village')).toStrictEqual([])
    })

    await it('forgets a map that is gone', async () => {
      const histories = new EditHistories()
      work(histories, 'village', step('a'))
      histories.forget('village')
      expect(labels(histories, 'village')).toStrictEqual([])
    })

    await it('drops a step that was taken back another way, wherever it is', async () => {
      const histories = new EditHistories()
      const [gone, here] = [step('gone'), step('here')]
      work(histories, 'village', step('a'), gone, step('b'), here)
      histories.open('village').cursor = 3
      histories.drop(gone)
      expect(labels(histories, 'village')).toStrictEqual(['a', 'b', 'here'])
      expect(histories.open('village').cursor).toBe(2)
      histories.drop(here)
      expect(histories.open('village').cursor).toBe(2)
    })

    await it('takes a step out of its map when it joins one of another', async () => {
      const histories = new EditHistories()
      const [door, back] = [step('door'), step('door back')]
      work(histories, 'village', step('a'), back)
      work(histories, 'cave', door)
      histories.join(door, { mapId: 'village', command: back })
      expect(labels(histories, 'village')).toStrictEqual(['a'])
      expect(histories.open('village').cursor).toBe(1)
      expect(histories.joinedTo(door)).toStrictEqual([{ mapId: 'village', command: back }])
    })
  })
}
