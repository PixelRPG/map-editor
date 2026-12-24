import { describe, expect, it } from '@gjsify/unit'

import { initialSaveRecord } from '../components/game-save-state.component.ts'
import { emptyPlayerRecord } from '../format/save-record.ts'
import type { Condition, ConditionLeaf, FlagValue, TaskData } from '../types/data/index.ts'
import { shownTasks, taskStatuses } from './task-list.ts'

const task = (id: string, doneWhen: Condition, showWhen?: Condition): TaskData => ({
  id,
  title: id,
  showWhen,
  doneWhen,
})
const flag = (id: string): ConditionLeaf => ({ type: 'flag-is', flag: id })

function record(flags: Record<string, FlagValue>, bag: Record<string, number> = {}) {
  const made = initialSaveRecord([])
  Object.assign(made.world.flags, flags)
  made.players.me = { ...emptyPlayerRecord(), bag }
  return made
}

export default async () => {
  await describe('how a task stands', async () => {
    await it('follows every kind of condition', async () => {
      const now = record({ on: true, off: false, coins: 5, mood: 'glad' }, { shell: 2 })
      const cases: [Condition, boolean][] = [
        [{ flag: 'on' }, true],
        [{ flag: 'mood', equals: 'glad' }, true],
        [flag('off'), false],
        [flag('gone'), false],
        [{ type: 'counter', flag: 'coins', op: '≥', value: 5 }, true],
        [{ type: 'counter', flag: 'coins', op: '>', value: 5 }, false],
        [{ type: 'has-item', itemId: 'shell', qty: 2 }, true],
        [{ type: 'has-item', itemId: 'gone' }, false],
        [{ type: 'all', of: [flag('on'), flag('off')] }, false],
        [{ type: 'any', of: [flag('on'), flag('off')] }, true],
        [{ type: 'not', of: flag('off') }, true],
      ]
      for (const [when, holds] of cases) {
        expect(taskStatuses([task('t', when)], now, 'me').get('t')).toBe(holds ? 'done' : 'open')
        expect(taskStatuses([task('t', flag('off'), when)], now, 'me').get('t')).toBe(holds ? 'open' : 'hidden')
      }
    })

    await it('keeps a task to itself that the player does not know of, though it is done', async () => {
      expect(taskStatuses([task('t', flag('on'), flag('off'))], record({ on: true }), 'me').get('t')).toBe('hidden')
    })

    await it('knows a fresh game without a record', async () => {
      expect([...taskStatuses([task('t', flag('on'))], null, 'me')]).toStrictEqual([['t', 'open']])
    })
  })

  await describe('the tasks a player sees', async () => {
    await it('are the open ones, then the done ones, in the order of the author', async () => {
      const tasks = [
        task('a', flag('on')),
        task('b', flag('off')),
        task('c', flag('off'), flag('off')),
        task('d', flag('on')),
        task('e', flag('off')),
      ]
      const shown = shownTasks(tasks, taskStatuses(tasks, record({ on: true }), 'me'))
      expect(shown.map((entry) => `${entry.task.id} ${entry.isDone}`)).toStrictEqual([
        'b false',
        'e false',
        'a true',
        'd true',
      ])
    })
  })
}
