/** What stays of a run with others when the app goes away in the middle of it, and what does not. */

import { describe, expect, it } from '@gjsify/unit'
import { emptySaveRecord, SAVE_RECORD_VERSION, type SaveFile } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { type BrokenRun, DAY_MS, type KeptRun, RunKeeper } from './run-keeper.ts'

const save = (mapName: string): SaveFile => ({
  projectId: 'garden',
  projectName: 'Garden',
  savedAt: '2026-01-02T03:04:05.000Z',
  mapName,
  playTimeMs: 1,
  playerId: 'local',
  record: { ...emptySaveRecord(), schemaVersion: SAVE_RECORD_VERSION },
})
const FOX = { seat: 1, ticket: 'ticket-of-fox', name: 'Fox', playerId: 'player-2' }
const RUN: KeptRun = {
  gamePath: '/games/garden/game-project.json',
  projectId: 'garden',
  gameName: 'Garden',
  code: 'k7m2p9qr',
  friends: [FOX],
}

/** A disk and a bus, and the apps that use them. */
function machine() {
  const disk = new Map<string, Map<string, string>>()
  /** Which app has the name of which run. */
  const names = new Map<string, number>()
  const games = new Map([[RUN.gamePath, 'garden']])
  const clock = { now: 1_700_000_000_000 }
  let ids = 0
  let apps = 0
  const start = ({ hasBus = true } = {}) => {
    const app = ++apps
    const state = { isDead: false, writes: 0 }
    const files = {
      ids: async () => [...disk.keys()],
      read: async (id: string, name: string) => disk.get(id)?.get(name) ?? null,
      write: async (id: string, name: string, text: string) => {
        if (state.isDead) return
        state.writes++
        disk.set(id, (disk.get(id) ?? new Map()).set(name, text))
      },
      remove: async (id: string) => void (state.isDead || disk.delete(id)),
    }
    const bus = {
      claim: async (id: string) => {
        if (!hasBus || (names.get(id) ?? app) !== app) return false
        names.set(id, app)
        return true
      },
      release: async (id: string) => void (names.get(id) === app && names.delete(id)),
      isTaken: async (id: string) => !hasBus || names.has(id),
    }
    const keeper = new RunKeeper(
      files,
      bus,
      async (path) => games.get(path) ?? null,
      () => `run-${++ids}`,
      () => clock.now,
    )
    return {
      keeper,
      state,
      /** Nothing is said or tidied up, but the bus notices. */
      crash() {
        state.isDead = true
        for (const [id, one] of names) if (one === app) names.delete(id)
        void keeper.forget()
      },
      /** A run with others that has saved itself, and is on the disk. */
      async plays(run: KeptRun = RUN, mapName = 'meadow') {
        keeper.keep(() => run)
        keeper.saved(JSON.stringify(save(mapName)))
        await until(() =>
          [...disk.values()].some(
            (run) => run.has('run.json') && run.get('save.json')?.includes(`"mapName":"${mapName}"`),
          ),
        )
      },
    }
  }
  return { disk, names, games, clock, start }
}

const seen = (run: BrokenRun | null) => run && [run.gameName, run.save.mapName, run.friends.map(({ name }) => name)]

export default async () => {
  await describe('a run with others that breaks off', async () => {
    await it('is there for the next app with its last save, and who was in', async () => {
      const { clock, start } = machine()
      const first = start()
      await first.plays()
      await first.plays(RUN, 'forest')
      first.crash()
      const found = await start().keeper.find()
      expect(found && { ...found, id: '', save: found.save.mapName }).toStrictEqual({
        ...RUN,
        id: '',
        aliveAt: clock.now,
        save: 'forest',
      })
    })

    await it('leaves nothing when it ends in the ordinary way', async () => {
      const { disk, names, start } = machine()
      const app = start()
      await app.plays()
      expect([disk.size, names.size]).toStrictEqual([1, 1])
      await app.keeper.forget()
      app.keeper.saved(JSON.stringify(save('late')))
      await app.keeper.tidy()
      expect([disk.size, names.size]).toStrictEqual([0, 0])
    })

    await it('is written down again and again while it is on, and not after that', async () => {
      const { setInterval: begin, clearInterval: end } = globalThis
      const timers = new Set<unknown>()
      let tick = () => {}
      Object.assign(globalThis, {
        setInterval: (work: () => void) => {
          tick = work
          timers.add(work)
          return work
        },
        clearInterval: (timer: unknown) => timers.delete(timer),
      })
      try {
        const { disk, clock, start } = machine()
        const app = start()
        await app.plays()
        clock.now += 10_000
        tick()
        for (let i = 0; i < 20; i++) await Promise.resolve()
        expect([...disk.values()][0]?.get('run.json')?.includes(`"aliveAt":${clock.now}`)).toBe(true)
        await app.keeper.forget()
        expect(timers.size).toBe(0)
      } finally {
        Object.assign(globalThis, { setInterval: begin, clearInterval: end })
      }
    })

    await it('is no matter for anybody while it is on, nor when nobody can tell', async () => {
      const { disk, start } = machine()
      const app = start()
      await app.plays()
      const second = start()
      expect([await second.keeper.find(), disk.size]).toStrictEqual([null, 1])
      app.crash()
      const deaf = start({ hasBus: false })
      expect([await deaf.keeper.find(), disk.size]).toStrictEqual([null, 1])
      deaf.keeper.saved(JSON.stringify(save('x')))
      deaf.keeper.keep(() => RUN)
      deaf.keeper.saved(JSON.stringify(save('y')))
      // Nothing here waits for a clock, so whatever would be written is by then.
      await new Promise((resolve) => setTimeout(resolve, 20))
      await deaf.keeper.forget()
      expect([deaf.state.writes, disk.size]).toStrictEqual([0, 1])
    })

    await it('is not asked about when the game is gone, or another one is there now', async () => {
      const { disk, games, start } = machine()
      const app = start()
      await app.plays()
      app.crash()
      games.delete(RUN.gamePath)
      expect(await start().keeper.find()).toBe(null)
      games.set(RUN.gamePath, 'another')
      expect(await start().keeper.find()).toBe(null)
      // It may only be on a disk that is not there today.
      games.set(RUN.gamePath, 'garden')
      expect([seen(await start().keeper.find()), disk.size]).toStrictEqual([['Garden', 'meadow', ['Fox']], 1])
    })

    await it('is gone after a day, asked about or not, and also when the clock is set back far', async () => {
      const { disk, clock, start } = machine()
      const app = start()
      await app.plays()
      app.crash()
      const next = start()
      clock.now += DAY_MS - 1
      await next.keeper.tidy()
      expect(disk.size).toBe(1)
      clock.now += 1
      await next.keeper.tidy()
      expect(disk.size).toBe(0)
      const again = start()
      await again.plays()
      again.crash()
      clock.now -= DAY_MS
      expect([await next.keeper.find(), disk.size]).toStrictEqual([null, 0])
    })

    await it('is none when what is on the disk is broken, or it had not saved itself yet', async () => {
      for (const [name, text] of [
        ['run.json', '{"gamePath":"/games'],
        ['run.json', 'null'],
        ['run.json', JSON.stringify({ ...RUN, aliveAt: 1_700_000_000_000, friends: [{ seat: 1 }] })],
        ['run.json', JSON.stringify(RUN)],
        ['run.json', JSON.stringify({ ...RUN, aliveAt: '1700000000000' })],
        ['save.json', '{"record'],
        ['save.json', null],
      ] as const) {
        const { disk, start } = machine()
        const app = start()
        await app.plays()
        app.crash()
        const run = [...disk.values()][0]
        if (text === null) run?.delete(name)
        else run?.set(name, text)
        expect([await start().keeper.find(), disk.size]).toStrictEqual([null, 0])
      }
    })

    await it('gives way to a new one of the same game, and to no other', async () => {
      const { disk, clock, games, start } = machine()
      const other = { ...RUN, gamePath: '/games/copy/game-project.json', gameName: 'Copy' }
      games.set(other.gamePath, 'garden')
      for (const run of [other, RUN]) {
        const app = start()
        await app.plays(run, run.gameName)
        app.crash()
        clock.now += 1000
      }
      expect(seen(await start().keeper.find())?.[0]).toBe('Garden')
      const [first, second] = [...disk]
      disk.clear()
      for (const [id, run] of [second, first]) disk.set(id, run)
      expect(seen(await start().keeper.find())?.[0]).toBe('Garden')
      const app = start()
      await app.plays(RUN, 'new')
      expect([disk.size, seen(await start().keeper.find())?.[0]]).toStrictEqual([2, 'Copy'])
      await app.keeper.forget()
    })

    await it('starts with the save it has already, and never with one of the run before', async () => {
      const { disk, start } = machine()
      const { keeper } = start()
      keeper.saved(JSON.stringify(save('before')))
      keeper.saved(null)
      keeper.keep(() => RUN)
      await until(() => disk.size === 1)
      await keeper.tidy()
      expect([...disk.values()].map((run) => [...run.keys()])).toStrictEqual([['run.json']])
      await keeper.forget()
      keeper.saved(JSON.stringify(save('alone')))
      keeper.keep(() => RUN)
      await until(() => [...disk.values()].some((run) => run.has('run.json')))
      const isKept = () => [...disk.values()].map((run) => run.get('save.json')?.includes('alone'))
      expect(isKept()).toStrictEqual([true])
      await keeper.forget()
      // Of the same run, which has not saved itself again.
      keeper.keep(() => RUN)
      await until(() => [...disk.values()].some((run) => run.has('run.json')))
      expect(isKept()).toStrictEqual([true])
      await keeper.forget()
    })
  })

  await describe('a run that goes on', async () => {
    const broken = async () => {
      const rig = machine()
      const app = rig.start()
      await app.plays()
      app.crash()
      const next = rig.start()
      const run = await next.keeper.find()
      if (!run) throw new Error('there is no run')
      return { ...rig, next, run }
    }

    await it('is the same one on the disk, so nothing is lost if it breaks off again at once', async () => {
      const { disk, next, run, start } = await broken()
      expect(await next.keeper.take(run)).toBe(true)
      // Another game goes, and with it everything of a run there.
      await next.keeper.forget()
      expect(disk.size).toBe(1)
      next.keeper.keep(() => ({ ...RUN, friends: [] }))
      await until(() => [...disk.values()].some((one) => one.get('run.json')?.includes('"friends":[]')))
      expect([disk.size, await start().keeper.find()]).toStrictEqual([1, null])
      next.crash()
      expect(seen(await start().keeper.find())).toStrictEqual(['Garden', 'meadow', []])
    })

    await it('goes on in one place only', async () => {
      const { next, run, start } = await broken()
      expect([await next.keeper.take(run), await start().keeper.take(run)]).toStrictEqual([true, false])
    })

    await it('can be asked about another time when it did not go on after all', async () => {
      const { disk, next, run, start } = await broken()
      await next.keeper.take(run)
      expect(await start().keeper.find()).toBe(null)
      await next.keeper.giveBack()
      expect([seen(await start().keeper.find())?.[1], disk.size]).toStrictEqual(['meadow', 1])
      // What is played after that is another run.
      next.keeper.keep(() => RUN)
      await until(() => disk.size === 1 && ![...disk.keys()].includes(run.id))
      await next.keeper.forget()
    })
  })
}
