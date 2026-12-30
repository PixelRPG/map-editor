/**
 * Tasks in a played project: what the pause page lists, and the line at the
 * top through a door, after a load, in a new run and with the switch off.
 */

import { describe, expect, it } from '@gjsify/unit'

import { GameSaveStateComponent, HudStateComponent, MenuStateComponent } from '../components/index.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { TASKS_PAGE, TASKS_ROW } from '../services/menu-build.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { applyGameSystemsSet, applyTaskUpsert } from '../sync/project-operations.ts'
import { TASK_SLOT } from '../systems/task.system.ts'
import type { TaskData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open } from './played-project.ts'

const LINE_FRAMES = 200
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const KEEPER: TaskData = { id: 'keeper', title: 'Meet the keeper', doneWhen: { type: 'flag-is', flag: 'met' } }
const LANTERN: TaskData = {
  id: 'lantern',
  title: 'Find the lantern',
  note: 'Look near the pond.',
  showWhen: { type: 'flag-is', flag: 'met' },
  doneWhen: { type: 'flag-is', flag: 'lit' },
}

async function play({ on = true, tasks = [KEEPER, LANTERN] } = {}) {
  const game = await open((maps) => {
    for (const map of Object.values(maps)) map.objectPlacements = []
  })
  for (const task of tasks) applyTaskUpsert(game.data, task)
  applyGameSystemsSet(game.data, { tasks: { enabled: on } })
  await game.engine.loadMap('room')
  game.engine.setSaveStore(memorySaves())
  const line = () => {
    const value = SessionState.get(game.scene(), HudStateComponent)?.values.get(TASK_SLOT)
    return value && typeof value === 'object' && 'text' in value ? value.text : null
  }
  game.engine.setRuntimeMode(true)
  game.frame()
  return {
    ...game,
    line,
    set: (flag: string, value = true) => game.engine.events.emit(EngineEvent.FLAG_SET, { flag, value }),
    lines(frames = LINE_FRAMES) {
      const seen: string[] = []
      for (let i = 0; i < frames; i++) {
        game.frame()
        const now = line()
        if (now !== null && now !== seen.at(-1)) seen.push(now)
      }
      return seen
    },
    door: async (map: string) => {
      await game.engine.loadMap(map, { keepRuntimeMode: true })
      game.frame()
    },
    async save() {
      game.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await game.engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      return content.file
    },
    pauseRows() {
      game.engine.pauseRun()
      const menu = SessionState.get(game.scene(), MenuStateComponent)
      return menu ? topMenuPage(menu).rows.map(({ id }) => id) : []
    },
  }
}

export default async () => {
  await describe('tasks in a run', async () => {
    if (!DOM_AVAILABLE) return

    await it('tells in one line what is done and what is new, and nothing at the start', async () => {
      const game = await play()
      expect(game.lines()).toStrictEqual([])
      game.set('met')
      expect(game.lines(2 * LINE_FRAMES)).toStrictEqual(['Done: Meet the keeper', 'To do: Find the lantern'])
      expect(game.lines()).toStrictEqual([])
    })

    await it('says behind a door what happened on the way out, and nothing twice', async () => {
      const game = await play()
      game.set('met')
      await game.door('cave')
      expect(game.lines(2 * LINE_FRAMES)).toStrictEqual(['Done: Meet the keeper', 'To do: Find the lantern'])
      await game.door('room')
      expect(game.lines()).toStrictEqual([])
    })

    await it('keeps a line through a door for the rest of its time', async () => {
      const game = await play({ tasks: [KEEPER] })
      game.set('met')
      game.lines(100)
      await game.door('cave')
      expect(game.lines(50)).toStrictEqual(['Done: Meet the keeper'])
      // Less than a whole line from the door on.
      game.lines(90)
      expect(game.line()).toBe(null)
    })

    await it('stands still in a pause', async () => {
      const game = await play({ tasks: [KEEPER] })
      game.set('met')
      game.lines(60)
      game.engine.pauseRun()
      game.frame(LINE_FRAMES)
      game.engine.resumeRun()
      expect(game.lines(100)).toStrictEqual(['Done: Meet the keeper'])
      game.lines(60)
      expect(game.line()).toBe(null)
    })

    await it('says nothing old after a load, and writes nothing into the save', async () => {
      const game = await play()
      game.set('met')
      game.lines(2 * LINE_FRAMES)
      const file = await game.save()
      expect(JSON.stringify(file).includes('lantern')).toBe(false)
      game.set('lit')
      game.lines(LINE_FRAMES)
      expect(await game.engine.loadSave(file)).toBe(null)
      expect(game.lines()).toStrictEqual([])
      game.set('lit')
      expect(game.lines()).toStrictEqual(['Done: Find the lantern'])
    })

    await it('says nothing when a new run begins in the middle of a line', async () => {
      const game = await play()
      game.set('met')
      game.lines(60)
      expect(await game.engine.newGame()).toBe(true)
      expect(game.lines()).toStrictEqual([])
    })

    await it('lists them on a page of the pause, the open ones first', async () => {
      const game = await play()
      game.set('met')
      game.frame()
      expect(game.pauseRows().includes(TASKS_ROW)).toBe(true)
      const menu = () => topMenuPage(SessionState.get(game.scene(), MenuStateComponent) as MenuStateComponent)
      menu().cursor = menu().rows.findIndex(({ id }) => id === TASKS_ROW)
      const system = (game.scene() as unknown as { gameSystems: object[] }).gameSystems.find(
        (s) => s.constructor.name === 'MenuSystem',
      ) as unknown as { pick(scene: unknown, index: number): void }
      system.pick(game.scene(), menu().cursor)
      expect([menu().id, ...menu().rows.map(({ id }) => id)]).toStrictEqual([
        TASKS_PAGE,
        'back',
        'task-lantern',
        'task-keeper',
      ])
    })

    await it('has no page and no line while the switch is off, and keeps the tasks', async () => {
      const game = await play({ on: false })
      game.set('met')
      expect(game.lines()).toStrictEqual([])
      expect(game.pauseRows().includes(TASKS_ROW)).toBe(false)
      expect(game.data.tasks).toStrictEqual([KEEPER, LANTERN])
      expect(SessionState.get(game.scene(), GameSaveStateComponent)?.flags.met).toBe(true)
    })
  })
}
