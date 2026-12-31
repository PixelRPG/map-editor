/**
 * A test run saves into memory and must not write into the player's real
 * saves: a project under test shares its id with the finished game.
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@gjsify/unit'
import {
  emptySaveRecord,
  MemorySaveStore,
  type OpenSaveStore,
  type RunStart,
  type SaveFile,
  SaveLoadFailure,
  type Seat,
} from '@pixelrpg/engine'
import { TestRun, type TestRunEngine } from './test-run.ts'

const TWO: readonly Seat[] = [
  { playerId: 'local', source: { kind: 'keyboard', part: 'left' } },
  { playerId: 'player-2', source: { kind: 'keyboard', part: 'right' } },
]

function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) return sources(path)
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : []
  })
}

function fakeEngine() {
  const calls: string[] = []
  /** How each run was begun. */
  const begun: (RunStart | undefined)[] = []
  const engine = {
    saves: null as OpenSaveStore | null,
    setSaveStore(open: OpenSaveStore | null) {
      engine.saves = open
    },
    setRuntimeMode: (playing: boolean, start?: RunStart) => {
      calls.push(`${playing ? 'play' : 'stop'} ${engine.saves !== null}`)
      if (playing) begun.push(start)
      // As the engine does: whoever sat there is forgotten with the run.
      else engine.seats = []
    },
    restart: async (start?: RunStart) => {
      calls.push(`anew ${engine.saves !== null}`)
      begun.push(start)
      return true
    },
    seats: [] as readonly Seat[],
    failure: null as SaveLoadFailure | null,
    loadSave: async (_file: SaveFile, slotId?: string, start?: RunStart) => {
      begun.push(start)
      calls.push(`load ${slotId} ${(await engine.saves?.('p')?.read('auto')) !== null}`)
      return engine.failure
    },
  }
  return { engine, calls, begun }
}

export default async () => {
  await describe('test runs of the maker', async () => {
    await it('have saves in memory from the start of a run to its end', async () => {
      const { engine, calls } = fakeEngine()
      const run = new TestRun(() => engine as unknown as TestRunEngine)
      run.setPlaying(true)
      const first = engine.saves
      expect(first?.('p') instanceof MemorySaveStore).toBe(true)
      // The save page says that they go.
      expect(first?.('p')?.isForTestRun).toBe(true)
      // Restart is the same run to the person who tests: what they saved is still there.
      expect(await run.beginAnew()).toBe(true)
      expect(engine.saves).toBe(first)
      run.setPlaying(false)
      expect(engine.saves).toBe(null)
      expect(await run.beginAnew()).toBe(true)
      expect(engine.saves === first).toBe(false)
      expect(calls).toStrictEqual(['play true', 'anew true', 'stop true', 'anew true'])
    })

    await it('have them in a canvas that was built again, and need no canvas', async () => {
      let current: ReturnType<typeof fakeEngine> | null = fakeEngine()
      const run = new TestRun(() => (current?.engine as unknown as TestRunEngine) ?? null)
      run.setPlaying(true)
      current = fakeEngine()
      run.setPlaying(true)
      expect(current.engine.saves === null).toBe(false)
      current = null
      run.setPlaying(false)
      expect(await run.beginAnew()).toBe(false)
    })

    await it('begin as several with those who played the last such run, any other run as one', async () => {
      const { engine, begun } = fakeEngine()
      const run = new TestRun(() => engine as unknown as TestRunEngine)
      run.setPlaying(true, true)
      expect(begun.pop()).toStrictEqual({ company: [] })
      engine.seats = TWO
      run.setPlaying(false)
      run.setPlaying(true)
      expect(begun.pop()).toBe(undefined)
      run.setPlaying(false)
      run.setPlaying(true, true)
      expect(begun.pop()).toStrictEqual({ company: TWO })
      // The second one stopped in the middle of it.
      engine.seats = []
      run.setPlaying(false)
      expect(await run.beginAnew(true)).toBe(true)
      expect(begun.pop()).toStrictEqual({ company: [] })
      engine.seats = TWO
      expect(await run.beginAnew()).toBe(true)
      expect(begun.pop()).toBe(undefined)
      run.setPlaying(false)
      run.forgetCompany()
      run.setPlaying(true, true)
      expect(begun.pop()).toStrictEqual({ company: [] })
    })

    await it('go on from the save of one that broke off, which is there to go back to as well', async () => {
      const save = { projectId: 'p', projectName: 'P', savedAt: null, mapName: 'm', playTimeMs: 1, playerId: 'local' }
      const { engine, calls } = fakeEngine()
      const texts: boolean[] = []
      const run = new TestRun(
        () => engine as unknown as TestRunEngine,
        (text) => texts.push(text !== null),
      )
      expect(await run.goOn({ ...save, record: emptySaveRecord() })).toBe(true)
      expect(calls).toStrictEqual(['load auto true'])
      expect(texts).toStrictEqual([false, true])
      run.setPlaying(false)
      expect(texts).toStrictEqual([false, true, false])
      engine.failure = SaveLoadFailure.Failed
      expect(await run.goOn({ ...save, record: emptySaveRecord() })).toBe(false)
      expect([engine.saves, texts.at(-1)]).toStrictEqual([null, false])
    })

    await it('know who plays at this device, also while the game is being built, and without those at others', async () => {
      const { engine } = fakeEngine()
      const run = new TestRun(() => engine as unknown as TestRunEngine)
      const friend: Seat = { playerId: 'player-3', source: { kind: 'line' } }
      expect(run.whoIsHere).toBe(undefined)
      run.setPlaying(true)
      engine.seats = [TWO[0], friend]
      expect(run.whoIsHere).toBe(undefined)
      engine.seats = [...TWO, friend]
      expect(run.whoIsHere).toStrictEqual(TWO)
      // The second one sat down in the middle of a run for one.
      run.setPlaying(false)
      expect(run.whoIsHere).toStrictEqual(TWO)
      run.setPlaying(true)
      expect(run.whoIsHere).toBe(undefined)
      engine.seats = TWO
      run.setPlaying(false)
      run.forgetCompany()
      expect(run.whoIsHere).toBe(undefined)
    })

    await it('go on after a crash with those who sat here, and the next one as several begins with them', async () => {
      const save = { projectId: 'p', projectName: 'P', savedAt: null, mapName: 'm', playTimeMs: 1, playerId: 'local' }
      const { engine, begun } = fakeEngine()
      const run = new TestRun(() => engine as unknown as TestRunEngine)
      expect(await run.goOn({ ...save, record: emptySaveRecord() }, TWO)).toBe(true)
      expect(begun.pop()).toStrictEqual({ company: TWO })
      engine.seats = TWO
      run.setPlaying(false)
      run.setPlaying(true, true)
      expect(begun.pop()).toStrictEqual({ company: TWO })
      run.setPlaying(false)
      expect(await run.goOn({ ...save, record: emptySaveRecord() })).toBe(true)
      expect(begun.pop()).toBe(undefined)
    })

    await it('have no file', async () => {
      // The suites run in the folder of their package.
      const files = [...sources('src'), ...sources('../../packages/gjs/src')]
      expect(files.length > 100).toBe(true)
      const naming = (name: RegExp) => files.filter((path) => name.test(readFileSync(path, 'utf8')))
      expect(naming(/\bFileSaveStore\b/)).toStrictEqual(['src/services/file-save-store.ts'])
    })
  })
}
