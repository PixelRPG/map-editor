/** Whoever leads a run changes its tasks, what it remembers, its lists and its languages while a friend plays. */

import { describe, expect, it } from '@gjsify/unit'
import { GameSaveStateComponent, HudStateComponent } from '../components/index.ts'
import { playerOptions } from '../services/player-options.ts'
import { shownTasks, taskStatuses } from '../services/task-list.ts'
import {
  applyFlagUpsert,
  applyGameSystemsSet,
  applyLanguagesSet,
  applyRoutineUpsert,
  applyTaskOrder,
  applyTaskRemove,
  applyTaskUpsert,
} from '../sync/project-operations.ts'
import { TASK_SLOT } from '../systems/task.system.ts'
import type { FlagData, LocalizedText, TaskData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { friendBefore } from './library-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { say } from './talk-rig.ts'
import type { TwoDevices } from './two-devices-rig.ts'

type Game = Parameters<NonNullable<TwoDevices['onOpened']>>[0]

const flag = (id: string, initial: FlagData['initial'] = false): FlagData => ({
  id,
  name: id,
  kind: typeof initial === 'number' ? 'number' : 'yes-no',
  initial,
  scope: 'game',
})
const task = (id: string, title: string, doneBy = 'never'): TaskData => ({
  id,
  title,
  doneWhen: { type: 'flag-is', flag: doneBy },
})
const list = (...texts: string[]) => ({ id: 'talk', name: 'talk', actions: texts.map(say) })

/** The friend stands before something that begins the list "talk". */
async function friendInGame() {
  const onOpened = ({ data, engine }: Game) => {
    applyGameSystemsSet(data, { ...data.gameSystems, tasks: { enabled: true } })
    for (const one of [flag('open'), flag('coins', 3), flag('never')]) applyFlagUpsert(data, one)
    for (const one of [task('hay', 'Cut the hay', 'open'), task('cow', 'Find the cow')]) applyTaskUpsert(data, one)
    applyRoutineUpsert(data, list('Hello', 'Bye'))
    engine.projectChanged()
  }
  const begins = [
    { type: 'collision' },
    { type: 'trigger', on: 'action-button' },
    { type: 'actions', actions: [{ id: 'call', type: 'call-routine', routineId: 'talk' }] },
  ]
  const rig = await friendBefore(begins, { onOpened })
  const devices = [rig.leader, rig.guest]
  const both = <T>(ask: (one: (typeof devices)[number], at: number) => T) => devices.map(ask)
  const record = (one: (typeof devices)[number]) => SessionState.get(one.game.scene(), GameSaveStateComponent)
  return {
    ...rig,
    flags: (id: string) => both((one) => record(one)?.flags[id]),
    set: async (id: string, value: boolean | number) => {
      rig.leader.game.scene().mapEvents.emit(EngineEvent.FLAG_SET, { flag: id, value })
      await rig.pass(300)
    },
    /** As the page of a pause lists them. */
    tasks: () =>
      both((one, at) => {
        const tasks = rig.runProjects()[at]?.tasks ?? []
        return shownTasks(tasks, taskStatuses(tasks, record(one))).map(
          ({ task: { title }, isDone }) => `${title}${isDone ? ' (done)' : ''}`,
        )
      }),
    /** The line at the top. */
    line: () =>
      both(({ game }) => {
        const value = SessionState.get(game.scene(), HudStateComponent)?.values.get(TASK_SLOT)
        return value && typeof value === 'object' && 'text' in value ? value.text : null
      }),
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the tasks in a run that goes on', async () => {
    await it('are there at once, and everybody is told of a new one', async () => {
      const rig = await friendInGame()
      await rig.edit((data) => void applyTaskUpsert(data, task('egg', 'Bring an egg')))
      expect(rig.tasks()).toStrictEqual(Array(2).fill(['Cut the hay', 'Find the cow', 'Bring an egg']))
      // Whoever builds knows it.
      expect(rig.line()).toStrictEqual([null, 'To do: Bring an egg'])
      expect(rig.along.problem).toBe(null)
    })

    await it('are called, ordered and taken away as in the game', async () => {
      const rig = await friendInGame()
      await rig.edit((data) => {
        applyTaskUpsert(data, task('egg', 'Bring an egg'))
        applyTaskUpsert(data, task('cow', 'Find the black cow'))
        applyTaskRemove(data, 'hay')
        applyTaskOrder(data, ['egg', 'cow'])
      })
      expect(rig.tasks()).toStrictEqual(Array(2).fill(['Bring an egg', 'Find the black cow']))
      await rig.goTo('cave')
      expect(rig.tasks()[1]).toStrictEqual(['Bring an egg', 'Find the black cow'])
      expect(rig.along.problem).toBe(null)
    })

    await it('stay done, whatever they ask for by now, and one is done at once when all it asks for is there', async () => {
      const rig = await friendInGame()
      await rig.set('open', true)
      await rig.edit((data) => void applyTaskUpsert(data, task('hay', 'Cut the hay', 'never')))
      expect(rig.tasks()).toStrictEqual(Array(2).fill(['Find the cow', 'Cut the hay (done)']))
      await rig.edit((data) => void applyTaskUpsert(data, task('cow', 'Find the cow', 'open')))
      expect(rig.tasks()).toStrictEqual(Array(2).fill(['Cut the hay (done)', 'Find the cow (done)']))
      // It is remembered, not only shown.
      const { players } = SessionState.get(rig.leader.game.scene(), GameSaveStateComponent) ?? {}
      expect(Object.values(players ?? {}).flatMap(({ doneTasks = [] }) => doneTasks)).toStrictEqual(['hay', 'cow'])
    })
  })

  await describe('what a run that goes on remembers', async () => {
    await it('begins from the new first value where nobody has set it, and else stays', async () => {
      const rig = await friendInGame()
      await rig.edit((data) => void applyFlagUpsert(data, flag('coins', 5)))
      expect(rig.flags('coins')).toStrictEqual([5, 5])
      await rig.set('coins', 9)
      await rig.edit((data) => void applyFlagUpsert(data, flag('coins', 1)))
      expect(rig.flags('coins')).toStrictEqual([9, 9])
    })

    await it('begins anew when it is of another kind', async () => {
      const rig = await friendInGame()
      await rig.set('coins', 9)
      await rig.edit((data) => void applyFlagUpsert(data, flag('coins', true)))
      expect([rig.flags('coins'), rig.along.problem]).toStrictEqual([[true, true], null])
    })
  })

  await describe('a list in a run that goes on', async () => {
    await it('ends as it began, and the next one who begins it gets the new one', async () => {
      const rig = await friendInGame()
      await rig.press()
      await rig.edit((data) => void applyRoutineUpsert(data, list('Good day', 'See you')))
      await rig.readOn()
      expect(rig.heard).toStrictEqual(['Hello', 'Bye'])
      expect([await rig.asks(), rig.along.problem]).toStrictEqual([['Good day', 'See you'], null])
    })
  })

  await describe('the languages of a run that goes on', async () => {
    await it('are there for a friend who reads one of them, in the same run', async () => {
      const rig = await friendInGame()
      const { engine } = rig.guest.game
      const scene = rig.guest.game.scene()
      const spoken: (string | undefined)[] = []
      const setLocale = scene.setLocale.bind(scene)
      scene.setLocale = (locale) => {
        spoken.push(locale)
        setLocale(locale)
      }
      playerOptions(engine.excalibur).set({ gameLanguage: 'de' })
      expect(engine.playLocale).toBe(undefined)
      const title = { en: 'Bring an egg', de: 'Bring ein Ei' } satisfies LocalizedText
      await rig.edit((data) => {
        applyLanguagesSet(data, { default: 'en', others: ['de'] })
        applyTaskUpsert(data, { ...task('egg', ''), title })
      })
      expect([engine.playLocale, spoken.at(-1)]).toStrictEqual(['de', 'de'])
      expect(rig.line()[1]).toBe('Zu tun: Bring ein Ei')
      expect(rig.along.problem).toBe(null)
    })

    await it('are the same ones the systems hold, also with another main one', async () => {
      const rig = await friendInGame()
      const held = rig.runProjects().map((project) => project?.languages)
      // As the systems got it when they were made.
      const contexts = [rig.leader, rig.guest].map(({ game }) => game.scene().systemContext())
      await rig.edit((data) => void applyLanguagesSet(data, { default: 'de', others: ['en'] }))
      const now = rig.runProjects()
      expect(now.map((project, at) => project?.languages === held[at])).toStrictEqual([true, true])
      expect(held).toStrictEqual(Array(2).fill({ default: 'de', others: ['en'] }))
      expect(contexts.map(({ plainTextLanguage }) => plainTextLanguage)).toStrictEqual(['en', 'en'])
    })
  })
}
