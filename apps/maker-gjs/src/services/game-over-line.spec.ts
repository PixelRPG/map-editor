import { describe, expect, it } from '@gjsify/unit'
import { gzipSync } from 'node:zlib'
import { type ProjectSnapshot, serializeProjectSnapshot } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { giving, linePair, listed, MemoryStore, smallGame, sound } from './game-over-line.test-data.ts'
import { GameTaker } from './game-over-line.ts'
import { markOf, sealed, unpackGame } from './game-pack.ts'

const kinds = (said: ReadonlyArray<{ kind: string }>) => said.map(({ kind }) => kind)
/** As a host that means harm would send it. */
function sealedAs(game: ProjectSnapshot, said: unknown) {
  const text = `${JSON.stringify(said)}\n${serializeProjectSnapshot(game)}`
  return { bytes: gzipSync(text), mark: markOf(text) }
}

const problemWith = (use: () => unknown): string => {
  try {
    use()
    return ''
  } catch (error) {
    return String(error)
  }
}

export default async () => {
  await describe('a game goes to somebody who plays along', async () => {
    await it('first the game, then its sounds, whole and in many pieces', async () => {
      const files = new Map([
        ['sounds/song.ogg', sound(200_000)],
        ['sounds/bell.ogg', sound(5, 2)],
      ])
      const { state, come } = giving(files)
      const { heard, store } = come()
      await until(() => heard.files.length === 1)
      const [mark] = store.games.keys()
      expect(heard.ready).toStrictEqual([`/${mark}/game-project.json`])
      expect(heard.files).toStrictEqual([{ arrived: ['sounds/song.ogg', 'sounds/bell.ogg'], leftOut: [] }])
      expect(store.games.get(mark)?.game.project.name).toBe(state.game.project.name)
      for (const [path, bytes] of files) expect(markOf(store.files.get(`${mark}/${path}`) ?? '')).toBe(markOf(bytes))
      expect([heard.progress[0], heard.progress.at(-1), heard.failed]).toStrictEqual([0, 1, []])
    })

    await it('nothing of it crosses twice: whoever has it plays at once', async () => {
      const { come } = giving(new Map([['sounds/song.ogg', sound(1_000)]]))
      const first = come()
      await until(() => first.heard.files.length === 1)
      const again = come(first.store)
      await until(() => again.heard.ready.length === 1)
      expect(again.heard.ready).toStrictEqual(first.heard.ready)
      expect(kinds(again.said)).toStrictEqual(['game/ask', 'game/offer'])
      expect([again.heard.progress, again.heard.files]).toStrictEqual([[], []])
    })

    await it('goes on with the sounds that are still missing', async () => {
      const files = new Map([
        ['sounds/a.ogg', sound(100_000)],
        ['sounds/b.ogg', sound(1_000, 2)],
      ])
      const { come } = giving(files)
      const first = come()
      first.store.onAdded = first.cut
      await until(() => first.store.files.size === 1)
      first.store.onAdded = () => {}
      const again = come(first.store)
      await until(() => again.heard.files.length === 1)
      expect(again.heard.files).toStrictEqual([{ arrived: ['sounds/b.ogg'], leftOut: [] }])
      expect([first.heard.files, first.heard.failed]).toStrictEqual([[], []])
    })

    await it('packs it once for all who come, and anew when it has changed', async () => {
      const { state, giver, come } = giving()
      const [one, two] = [come(), come()]
      await until(() => one.heard.ready.length + two.heard.ready.length === 2)
      expect(state.packed).toBe(1)
      state.game = smallGame(new Map(), 'Meadow in autumn')
      giver.renew()
      await until(() => one.heard.ready.length + two.heard.ready.length === 4)
      expect(state.packed).toBe(2)
      expect(one.heard.ready[1]).not.toBe(one.heard.ready[0])
      expect([...one.store.games.values()].map(({ game }) => game.project.name)).toStrictEqual([
        'Meadow',
        'Meadow in autumn',
      ])
    })

    await it('a game that changes while it is on its way comes as it is now', async () => {
      const { state, giver, come } = giving()
      const big = smallGame()
      big.project.name = Array.from({ length: 40_000 }, (_, i) => markOf(String(i)).slice(0, 6)).join('')
      state.game = big
      const { heard, store } = come(undefined, undefined, (share) => {
        if (share === 0 || state.game !== big) return
        state.game = smallGame(new Map(), 'Late')
        giver.renew()
      })
      await until(() => heard.ready.length > 0)
      expect([...store.games.values()].map(({ game }) => game.project.name)).toStrictEqual(['Late'])
      expect(heard.failed).toStrictEqual([])
    })

    await it('nothing of it crosses while it is worked on, and it comes as it is after that', async () => {
      const files = new Map([
        ['sounds/a.ogg', sound(100_000)],
        ['sounds/b.ogg', sound(100_000, 2)],
      ])
      const { state, giver, come } = giving(files)
      const { heard, store, said, taker } = come()
      let before = 0
      // In the middle of its sounds.
      store.onAdded = () => {
        giver.rest()
        taker.rest()
        before = said.length
      }
      await until(() => before > 0)
      store.onAdded = () => {}
      state.game = smallGame(files, 'Half done')
      taker.ask()
      const late = come()
      // Long enough for a game that is not at rest, see the specs above.
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect(kinds([...said.slice(before), ...late.said]).filter((kind) => kind !== 'game/ask')).toStrictEqual([])
      expect([heard.files, late.heard.ready]).toStrictEqual([[], []])
      state.game = smallGame(files, 'Done')
      giver.renew()
      await until(() => heard.ready.length === 2 && late.heard.ready.length === 1)
      const names = [store, late.store].map((one) => [...one.games.values()].at(-1)?.game.project.name)
      expect([names, state.packed, heard.failed]).toStrictEqual([['Done', 'Done'], 2, []])
    })

    await it('what is still on its way when the work begins counts for nothing', async () => {
      const { state, come } = giving()
      const big = smallGame()
      big.project.name = Array.from({ length: 40_000 }, (_, i) => markOf(String(i)).slice(0, 6)).join('')
      state.game = big
      const shares: number[] = []
      const { heard, taker } = come(undefined, undefined, (share) => {
        shares.push(share)
        if (share > 0) taker.rest()
      })
      await until(() => shares.length > 1)
      // Only the guest rests here, so all of it goes on coming.
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect([shares.length, heard.ready, heard.failed]).toStrictEqual([2, [], []])
    })

    await it('a game that was being packed when the work began is not said', async () => {
      const { state, giver, come } = giving()
      state.onPack = () => giver.rest()
      const { heard, said } = come()
      await until(() => state.packed === 1)
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect([heard.ready, kinds(said)]).toStrictEqual([[], ['game/ask']])
    })

    await it('leaves out a sound that is gone at the host, or is another one by now', async () => {
      const files = new Map([
        ['sounds/a.ogg', sound(1_000)],
        ['sounds/b.ogg', sound(1_000, 2)],
        ['sounds/c.ogg', sound(1_000, 3)],
      ])
      const { state, come } = giving(files)
      state.onDisk.delete('sounds/a.ogg')
      state.onDisk.set('sounds/b.ogg', sound(1_000, 9))
      const { heard } = come()
      await until(() => heard.files.length === 1)
      expect(heard.files).toStrictEqual([{ arrived: ['sounds/c.ogg'], leftOut: ['sounds/a.ogg', 'sounds/b.ogg'] }])
    })

    await it('says that there is none, and brings the next one', async () => {
      const { state, giver, come } = giving()
      const { game } = state
      state.game = null as unknown as typeof game
      const { heard } = come()
      await until(() => heard.failed.length === 1)
      state.game = game
      // Whoever comes now gets it without another word from the app.
      const second = come()
      await until(() => second.heard.ready.length === 1)
      giver.renew()
      await until(() => heard.ready.length === 1)
      expect(heard.failed.length).toBe(1)
    })

    await it('asks no faster than the line takes it', async () => {
      let time = 0
      const { come } = giving(new Map([['sounds/song.ogg', sound(3_000_000)]]))
      const { said, heard, taker } = come(new MemoryStore(), () => time)
      const sent = () => said.reduce((all, { payload }) => all + ((payload as { data?: string })?.data?.length ?? 0), 0)
      await until(() => sent() > 1_900_000)
      // Long enough for a piece that is asked for to be here: the clock of the guest stands.
      await new Promise((resolve) => setTimeout(resolve, 400))
      const atOnce = sent()
      expect(atOnce).toBeLessThan(2 * 1024 * 1024 + 1)
      time = 1_000
      await until(() => sent() > atOnce + 400_000)
      await new Promise((resolve) => setTimeout(resolve, 400))
      expect(sent()).toBeLessThan(atOnce + 1024 * 1024)
      expect(heard.files).toStrictEqual([])
      taker.stop()
    })
  })

  await describe('what comes is checked as if somebody wanted to do harm', async () => {
    const files = new Map([['sounds/a.ogg', sound(100)]])
    const told = (said: unknown, game = smallGame(files)) => {
      const { bytes, mark } = sealedAs(game, said)
      return () => unpackGame(bytes, mark)
    }

    await it('takes a good one', () => {
      expect(problemWith(told(listed(files)))).toBe('')
    })

    await it('is the one that was announced', () => {
      const { bytes } = sealed(smallGame(), [])
      expect(problemWith(() => unpackGame(bytes, markOf('another')))).toContain('announced')
    })

    await it('stops a small one that unpacks to very much', () => {
      const bomb = gzipSync(new Uint8Array(80 * 1024 * 1024))
      expect(bomb.length).toBeLessThan(100_000)
      expect(problemWith(() => unpackGame(bomb, markOf('')))).toContain('larger')
    })

    await it('takes no file the game does not name, twice, too big, or without a mark', () => {
      const [good] = listed(files)
      const bad: unknown[][] = [
        [{ ...good, path: '../../.bashrc' }],
        [{ ...good, path: 'sounds/b.ogg' }],
        [good, good],
        [{ ...good, size: 11 * 1024 * 1024 }],
        [{ ...good, size: -1 }],
        [{ ...good, mark: 'x' }],
        [null],
      ]
      for (const said of bad) expect(problemWith(told(said))).toContain('does not belong')
    })

    await it('takes no more than all files of one game may have', () => {
      const many = new Map(Array.from({ length: 7 }, (_, i) => [`sounds/${i}.ogg`, sound(10, i)]))
      const said = listed(many).map((file) => ({ ...file, size: 10 * 1024 * 1024 }))
      expect(problemWith(told(said, smallGame(many)))).toContain('too much')
      expect(problemWith(told(said.slice(1), smallGame(many)))).toBe('')
    })

    await it('refuses a map that wants to lie outside', () => {
      const game = smallGame()
      game.maps = [{ path: '../m.json', data: { id: 'm' } }] as unknown as typeof game.maps
      expect(problemWith(told([], game))).not.toBe('')
    })

    await it('stores no sound that is something else', async () => {
      const { come } = giving(new Map([['sounds/a.ogg', new TextEncoder().encode('#!/bin/sh')]]))
      const { heard, store } = come()
      await until(() => heard.files.length === 1)
      expect([heard.files, store.files.size]).toStrictEqual([[{ arrived: [], leftOut: ['sounds/a.ogg'] }], 0])
    })

    await it('is not led astray by a host that says nonsense', async () => {
      const { bytes, mark } = sealed(smallGame(), [])
      const offer = { offer: 1, mark, size: bytes.length }
      const slice = { offer: 1, item: 0, from: 0 }
      const cases: Array<[offer: unknown, part: unknown]> = [
        [{ ...offer, mark: '../x' }, null],
        [{ ...offer, size: 65 * 1024 * 1024 }, null],
        [{ ...offer, size: 0 }, null],
        [offer, { ...slice, data: '' }],
        [offer, { ...slice, data: 'no base64!' }],
        [offer, { ...slice, data: 'A'.repeat(20_000) }],
        // More than was announced.
        [
          { ...offer, size: 2 },
          { ...slice, data: 'AAAA' },
        ],
        // As much, and something else.
        [
          { ...offer, size: 3 },
          { ...slice, data: 'AAAA' },
        ],
      ]
      for (const [first, then] of cases) {
        const { host, guest } = linePair()
        const [failed, ready]: [unknown[], string[]] = [[], []]
        const store = new MemoryStore()
        new GameTaker(guest, store, { onReady: (path) => ready.push(path), onFailed: (error) => failed.push(error) })
        host.send({ kind: 'game/offer', payload: first })
        if (then) host.send({ kind: 'game/part', payload: then })
        await until(() => failed.length === 1)
        expect([ready.length, store.games.size]).toStrictEqual([0, 0])
      }
    })

    await it('the host gives only what belongs to the game, and nothing to nonsense', async () => {
      const { state, come } = giving(new Map([['sounds/a.ogg', sound(10)]]))
      const { heard, guest, said, taker } = come()
      await until(() => heard.files.length === 1)
      taker.stop()
      const before = said.length
      state.onDisk.set('secret.txt', new TextEncoder().encode('secret'))
      for (const payload of [null, {}, { offer: 1, item: -1, from: 0 }, { offer: 9, item: 0, from: 0 }])
        guest.send({ kind: 'game/want', payload })
      guest.send({ kind: 'game/want', payload: { offer: 1, item: 2, from: 0 } })
      guest.send({ kind: 'game/want', payload: { offer: 1, item: 1, from: 10 } })
      await until(() => said.length === before + 8)
      expect(said.slice(-2).map(({ payload }) => (payload as { data: string }).data)).toStrictEqual(['', ''])
    })
  })
}
