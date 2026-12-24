/**
 * A test run saves into memory and must not write into the player's real
 * saves: a project under test shares its id with the finished game.
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@gjsify/unit'
import { MemorySaveStore, type OpenSaveStore } from '@pixelrpg/engine'
import { TestRun, type TestRunEngine } from './test-run.ts'

function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) return sources(path)
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : []
  })
}

function fakeEngine() {
  const calls: string[] = []
  const engine = {
    saves: null as OpenSaveStore | null,
    currentMapId: 'cave',
    setSaveStore(open: OpenSaveStore | null) {
      engine.saves = open
    },
    setRuntimeMode: (playing: boolean) => void calls.push(`${playing ? 'play' : 'stop'} ${engine.saves !== null}`),
    newGame: async (mapId?: string) => {
      calls.push(`new ${mapId} ${engine.saves !== null}`)
      return true
    },
  }
  return { engine, calls }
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
      expect(calls).toStrictEqual(['play true', 'new cave true', 'stop true', 'new cave true'])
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

    await it('have no file', async () => {
      // The suites run in the folder of their package.
      const files = [...sources('src'), ...sources('../../packages/gjs/src')]
      expect(files.length > 100).toBe(true)
      const naming = (name: RegExp) => files.filter((path) => name.test(readFileSync(path, 'utf8')))
      expect(naming(/\bFileSaveStore\b/)).toStrictEqual(['src/services/file-save-store.ts'])
    })
  })
}
