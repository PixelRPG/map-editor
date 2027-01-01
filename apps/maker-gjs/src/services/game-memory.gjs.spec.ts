/** What a run remembers, between the engine and its page. */

import { describe, expect, it } from '@gjsify/unit'
import type { LiveStateService } from './live-state.service.ts'

/** GJS is the only target with GLib; a node build stubs `gi://` and must never evaluate it. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const WRITES = ['setFlag', 'setBagItem', 'setGold', 'setEquipped', 'requestSave'] as const

export default async () => {
  await describe('what a run remembers', async () => {
    if (!isGjs) {
      await it.skip('needs GJS: the page and the engine')
      return
    }
    const { GameMemory } = await import('./game-memory.ts')

    /** The engine of a map that notes what is written into it; `refused`: no save of it opens. */
    const engineOf = (gold: number, refused = false) => {
      const heard: unknown[][] = []
      const writes = WRITES.map((name) => [name, (...args: unknown[]) => void heard.push([name, ...args])])
      const engine = {
        ...Object.fromEntries(writes),
        getRuntimeSnapshot: () => ({ flags: {}, thingFlags: {}, gold: { ann: gold }, paused: true }),
        setFrameProbe: (on: boolean) => (on ? '/frames.json' : null),
        loadSlot: async () => (refused ? 'damaged' : null),
      }
      return { engine, heard }
    }
    const open = () => {
      let engine: object | null = null
      let refusals = 0
      const memory = new GameMemory({ engine: () => engine as never, notLoaded: () => void refusals++ })
      const page = {} as Record<string, (...args: unknown[]) => unknown>
      let live: LiveStateService | null = null
      page.setLiveState = (service) => {
        live = service as LiveStateService
      }
      memory.serve(page as never)
      const onMap = (now: object) => {
        engine = now
      }
      return { memory, page, live: () => live, refusals: () => refusals, onMap }
    }

    await it('goes from the page into the engine of the map that is on the screen now', async () => {
      const { page, onMap } = open()
      const [first, second] = [engineOf(1), engineOf(2)]
      onMap(first.engine)
      page.flagWriter('met', true, null)
      onMap(second.engine)
      page.flagWriter('met', true, 'sign')
      page.bagWriter('ann', 'rope', 2)
      page.goldWriter('ann', 9)
      page.equipWriter('ann', 'hand', null)
      page.saveWriter('slot-1')
      expect(first.heard).toStrictEqual([['setFlag', 'met', true, undefined]])
      expect(second.heard).toStrictEqual([
        ['setFlag', 'met', true, 'sign'],
        ['setBagItem', 'ann', 'rope', 2],
        ['setGold', 'ann', 9],
        ['setEquipped', 'ann', 'hand', null],
        ['requestSave', 'slot-1'],
      ])
      expect([page.probeSwitch(true), page.probeSwitch(false)]).toStrictEqual(['/frames.json', null])
    })

    await it('does nothing without an engine', async () => {
      const { memory, page } = open()
      page.goldWriter('ann', 9)
      expect(page.probeSwitch(true)).toBe(null)
      memory.live.start()
      expect(memory.live.snapshot).toBe(null)
    })

    await it('is read for the page during a run, without what is not remembered', async () => {
      const { memory, live, onMap } = open()
      onMap(engineOf(5).engine)
      expect(live() === memory.live).toBe(true)
      memory.live.start()
      expect(memory.live.snapshot?.gold).toStrictEqual({ ann: 5 })
      expect('paused' in (memory.live.snapshot ?? {})).toBe(false)
    })

    await it('says so when a save does not open, and only then', async () => {
      const { page, onMap, refusals } = open()
      onMap(engineOf(1).engine)
      page.saveLoader('slot-1')
      await Promise.resolve()
      await Promise.resolve()
      expect(refusals()).toBe(0)
      onMap(engineOf(1, true).engine)
      page.saveLoader('slot-1')
      await Promise.resolve()
      await Promise.resolve()
      expect(refusals()).toBe(1)
    })
  })
}
