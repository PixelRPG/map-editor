import { describe, expect, it } from '@gjsify/unit'
import { Scene } from 'excalibur'

import {
  AskStateComponent,
  ControlLockComponent,
  GameOverStateComponent,
  GameSaveStateComponent,
  HudStateComponent,
  TaskNewsComponent,
} from '../components/index.ts'
import { initialSaveRecord } from '../components/game-save-state.component.ts'
import { NEWS_CALM_MS, NEWS_LINE_MS, NEWS_READ_MS } from '../services/player-busy.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import type { FlagValue, TaskData } from '../types/data/index.ts'
import { taskStatuses } from '../services/task-list.ts'
import { SessionState } from '../utils/session-state.ts'
import { TASK_SLOT, TaskSystem } from './task.system.ts'

const FRAME = 20
const LANTERN: TaskData = {
  id: 'lantern',
  title: { en: 'Find the lantern', de: 'Finde die Laterne' },
  showWhen: { type: 'flag-is', flag: 'met' },
  doneWhen: { type: 'flag-is', flag: 'lit' },
}
const HOME: TaskData = {
  id: 'home',
  title: 'Go home',
  showWhen: { type: 'flag-is', flag: 'lit' },
  doneWhen: { type: 'flag-is', flag: 'home' },
}
const SHELLS: TaskData = {
  id: 'shells',
  title: 'Bring shells',
  doneWhen: { type: 'has-item', itemId: 'shell', qty: 2 },
}

function game(tasks: TaskData[] = [LANTERN, HOME], flags: Record<string, FlagValue> = {}) {
  const scene = new Scene()
  const record = initialSaveRecord([])
  Object.assign(record.world.flags, flags)
  const store = new GameSaveStateComponent(record)
  SessionState.set(scene, store)
  const system = new TaskSystem(tasks, { default: 'en', others: ['de'] }, undefined, 'me')
  system.onInitialize(scene.world, scene)
  applyRuntimeMode(scene, true)
  const line = () => {
    const value = SessionState.get(scene, HudStateComponent)?.values.get(TASK_SLOT)
    return value && typeof value === 'object' && 'text' in value ? value.text : null
  }
  /** Every line there was in `ms`, one after the other. */
  const lines = (ms: number) => {
    const seen: string[] = []
    let last: string | null = null
    for (let at = 0; at < ms; at += FRAME) {
      system.onUpdate(FRAME)
      const now = line()
      if (now !== null && now !== last) seen.push(now)
      last = now
    }
    return seen
  }
  return {
    scene,
    system,
    line,
    lines,
    set: (values: Record<string, FlagValue>) =>
      store.commit(({ world }) => {
        Object.assign(world.flags, values)
      }),
    carry: (playerId: string, qty: number) => {
      store.playerRecord(playerId)
      store.commit(({ players }) => {
        players[playerId].bag.shell = qty
      })
    },
  }
}

const LONG = 5 * NEWS_LINE_MS

export default async () => {
  await describe('the line about tasks', async () => {
    await it('says what there is to do, for three seconds, and once', async () => {
      const g = game()
      g.set({ met: true })
      expect(g.lines(NEWS_CALM_MS)).toStrictEqual(['To do: Find the lantern'])
      expect(g.lines(NEWS_LINE_MS - 2 * FRAME)).toStrictEqual(['To do: Find the lantern'])
      expect(g.lines(4 * FRAME).length <= 1).toBe(true)
      expect(g.line()).toBe(null)
      expect(g.lines(LONG)).toStrictEqual([])
    })

    await it('says nothing as a run begins, also one that goes on from a save', async () => {
      expect(game([SHELLS, LANTERN]).lines(LONG)).toStrictEqual([])
      expect(game([LANTERN, HOME], { met: true, lit: true }).lines(LONG)).toStrictEqual([])
    })

    await it('hears of what changes in the very first frame', async () => {
      const g = game()
      g.set({ met: true })
      expect(g.lines(LONG)).toStrictEqual(['To do: Find the lantern'])
    })

    await it('begins anew with every run', async () => {
      const g = game()
      g.set({ met: true })
      g.lines(NEWS_CALM_MS)
      applyRuntimeMode(g.scene, false)
      expect([g.line(), SessionState.get(g.scene, TaskNewsComponent)]).toStrictEqual([null, null])
      applyRuntimeMode(g.scene, true)
      expect(g.lines(LONG)).toStrictEqual([])
    })

    await it('tells of several changes one after the other, what is done first', async () => {
      const g = game([HOME, LANTERN, SHELLS], { met: true })
      g.set({ lit: true })
      g.carry('me', 2)
      expect(g.lines(LONG)).toStrictEqual(['Done: Find the lantern', 'Done: Bring shells', 'To do: Go home'])
    })

    await it('opens what waited for another task, and ticks off what waited for nothing else, at once', async () => {
      const after = (id: string, more: Partial<TaskData>): TaskData => ({ ...SHELLS, id, title: id, ...more })
      const done = (taskId: string) => ({ type: 'task-done', taskId }) as const
      const g = game([
        after('Last', { doneWhen: done('All') }),
        after('All', { doneWhen: done('shells') }),
        after('Next', { showWhen: done('shells'), doneWhen: { type: 'flag-is', flag: 'home' } }),
        SHELLS,
      ])
      g.carry('me', 2)
      expect(g.lines(LONG)).toStrictEqual(['Done: Last', 'Done: All', 'Done: Bring shells', 'To do: Next'])
      expect(SessionState.get(g.scene, GameSaveStateComponent)?.record.players.me.doneTasks?.length).toBe(3)
    })

    await it('takes a line away that is not true any more, and says what is', async () => {
      const g = game()
      g.set({ met: true })
      g.lines(NEWS_CALM_MS)
      g.set({ lit: true })
      expect(g.lines(FRAME)).toStrictEqual(['Done: Find the lantern'])
      expect(g.lines(LONG)).toStrictEqual(['Done: Find the lantern', 'To do: Go home'])
      const h = game()
      h.set({ met: true })
      h.lines(NEWS_CALM_MS)
      h.set({ met: false })
      expect(h.lines(LONG)).toStrictEqual([])
    })

    await it('waits for the end of a text, a question, a scene and says only what is left of it', async () => {
      for (const Busy of [ControlLockComponent, AskStateComponent]) {
        const g = game()
        const busy =
          Busy === ControlLockComponent ? new ControlLockComponent() : new AskStateComponent(['a'], ['A'], undefined)
        SessionState.set(g.scene, busy)
        g.set({ met: true })
        expect(g.lines(LONG)).toStrictEqual([])
        g.set({ lit: true })
        expect(g.lines(LONG)).toStrictEqual([])
        SessionState.unset(g.scene, Busy)
        expect(g.lines(NEWS_CALM_MS - FRAME)).toStrictEqual([])
        expect(g.lines(LONG)).toStrictEqual(['Done: Find the lantern', 'To do: Go home'])
      }
    })

    await it('says nothing between two scenes that follow each other', async () => {
      const g = game()
      SessionState.set(g.scene, new ControlLockComponent())
      g.set({ met: true })
      g.lines(100)
      SessionState.unset(g.scene, ControlLockComponent)
      expect(g.lines(2 * FRAME)).toStrictEqual([])
      SessionState.set(g.scene, new ControlLockComponent())
      expect(g.lines(LONG)).toStrictEqual([])
    })

    await it('comes again when it was covered before it could be read, and not after', async () => {
      for (const [ms, again] of [
        [NEWS_READ_MS - 200, ['To do: Find the lantern']],
        [NEWS_READ_MS + 200, []],
      ] as const) {
        const g = game()
        g.set({ met: true })
        g.lines(NEWS_CALM_MS + ms)
        SessionState.set(g.scene, new ControlLockComponent())
        expect(g.lines(FRAME)).toStrictEqual([])
        g.lines(1000)
        SessionState.unset(g.scene, ControlLockComponent)
        expect(g.lines(LONG)).toStrictEqual([...again])
      }
    })

    await it('is quiet once the game is over', async () => {
      const g = game()
      g.set({ met: true })
      SessionState.set(g.scene, new GameOverStateComponent())
      expect(g.lines(LONG)).toStrictEqual([])
    })

    await it('looks into all bags, and what is done stays done when the thing is used up', async () => {
      const g = game([SHELLS])
      g.carry('friend', 1)
      expect(g.lines(LONG)).toStrictEqual([])
      g.carry('me', 1)
      expect(g.lines(LONG)).toStrictEqual(['Done: Bring shells'])
      g.carry('me', 0)
      expect(g.lines(LONG)).toStrictEqual([])
      const store = SessionState.get(g.scene, GameSaveStateComponent)
      const howItStands = () => taskStatuses([SHELLS], store?.record).get('shells')
      g.carry('friend', 0)
      expect(howItStands()).toBe('done')
      // A door, or a save that is loaded: another scene with the same record.
      applyRuntimeMode(g.scene, false)
      applyRuntimeMode(g.scene, true)
      expect([g.lines(LONG), howItStands()]).toStrictEqual([[], 'done'])
    })

    await it('writes down what is new only, and nothing that somebody else has done already', async () => {
      const g = game([SHELLS, LANTERN], { met: true })
      const store = SessionState.get(g.scene, GameSaveStateComponent)
      store?.playerRecord('friend')
      store?.commit(({ players }) => {
        players.friend.doneTasks = ['shells']
      })
      const done = () => ['me', 'friend'].map((id) => store?.record.players[id]?.doneTasks ?? [])
      g.lines(LONG)
      expect(done()).toStrictEqual([[], ['shells']])
      g.set({ lit: true })
      g.lines(LONG)
      expect(done()).toStrictEqual([[LANTERN.id], ['shells']])
    })

    await it('ends a task that is shown only while one has what it is about', async () => {
      const bring: TaskData = {
        id: 'bring',
        title: 'Bring the shell',
        showWhen: { type: 'has-item', itemId: 'shell' },
        doneWhen: { type: 'flag-is', flag: 'lit' },
      }
      const g = game([bring])
      g.carry('me', 1)
      g.lines(NEWS_CALM_MS)
      g.carry('me', 0)
      g.lines(FRAME)
      g.set({ lit: true })
      expect(g.lines(LONG)).toStrictEqual(['Done: Bring the shell'])
      const { record } = SessionState.get(g.scene, GameSaveStateComponent) ?? {}
      expect(taskStatuses([bring], record).get('bring')).toBe('done')
    })

    await it('does not count what was used up before the player knew of the task', async () => {
      const later: TaskData = { ...SHELLS, showWhen: { type: 'flag-is', flag: 'met' } }
      const g = game([later])
      g.carry('me', 2)
      g.lines(NEWS_CALM_MS)
      g.carry('me', 0)
      g.set({ met: true })
      expect(g.lines(LONG)).toStrictEqual(['To do: Bring shells'])
    })

    await it('changes its language while it is there', async () => {
      const g = game()
      g.set({ met: true })
      g.lines(NEWS_CALM_MS)
      g.system.setLocale('de')
      expect(g.lines(FRAME)).toStrictEqual(['Zu tun: Finde die Laterne'])
    })

    await it('goes on without a flag that is gone', async () => {
      const g = game([{ id: 't', title: 'T', doneWhen: { type: 'counter', flag: 'gone', op: '≥', value: 1 } }])
      g.set({ met: true })
      expect(g.lines(LONG)).toStrictEqual([])
    })
  })
}
